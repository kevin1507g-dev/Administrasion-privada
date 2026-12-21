-- Teléfonos pendientes por casa + llamadas automáticas de aviso antes de la fecha de corte.
-- Fecha de corte = vencimiento + 10 días (misma regla que public.sincronizar_controles_por_mora).
-- Los números nunca salen hacia el navegador: sólo los recibe la Edge Function con service_role.

-- 1) Estado de teléfonos por casa (Sistema Admin y Administrador).
create or replace function public.telefonos_estado_casas()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_rol text;
begin
 select p.rol into v_rol from public.profiles p
  where p.id=auth.uid() and p.activo is true and p.estado_registro='aprobado';
 if v_rol is null or v_rol not in ('owner','admin') then
  raise exception 'Solo Sistema Admin o Administrador pueden ver este estado.';
 end if;
 return coalesce((
  select jsonb_agg(jsonb_build_object(
    'casa',c.numero,
    'residentes',coalesce((select jsonb_agg(p.nombre order by p.nombre) from public.profiles p
       where p.casa_id=c.id and p.rol='residente' and p.activo is true and p.estado_registro='aprobado'),'[]'::jsonb),
    'contactos',coalesce((select jsonb_agg(jsonb_build_object(
       'slot',t.slot,'tipo',t.tipo,'ultimos4',t.numero_ultimos4,
       'verificado',t.verificado_at is not null,'consentimiento',t.consentimiento_at is not null)
       order by case t.slot when 'principal' then 1 else 2 end)
       from access_private.interfon_telefonos t where t.destino='casa' and t.casa_id=c.id),'[]'::jsonb),
    'estado',case
      when exists(select 1 from access_private.interfon_telefonos t where t.destino='casa' and t.casa_id=c.id
                  and t.verificado_at is not null and t.consentimiento_at is not null) then 'listo'
      when exists(select 1 from access_private.interfon_telefonos t where t.destino='casa' and t.casa_id=c.id) then 'sin_verificar'
      else 'sin_telefono' end
  ) order by c.numero::integer)
  from public.casas c where c.activo is true and c.numero ~ '^(4[0-9]|5[0-9]|6[0-6])$'
 ),'[]'::jsonb);
end $$;
revoke all on function public.telefonos_estado_casas() from public,anon;
grant execute on function public.telefonos_estado_casas() to authenticated;

-- Recordatorio push a las casas que faltan (una notificación por residente).
create or replace function public.telefonos_recordar_registro()
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_rol text; n int;
begin
 select p.rol into v_rol from public.profiles p
  where p.id=auth.uid() and p.activo is true and p.estado_registro='aprobado';
 if v_rol is null or v_rol not in ('owner','admin') then
  raise exception 'Solo Sistema Admin o Administrador pueden enviar este recordatorio.';
 end if;
 insert into public.notificaciones_push(user_id,titulo,mensaje,tipo,referencia,destino)
 select p.id,'📞 Registra tu teléfono',
  'Tu casa aún no tiene un teléfono verificado. Regístralo en "Mis teléfonos del interfón" para recibir llamadas del portero y avisos de tu fecha de corte.',
  'registrar_telefono','telefono:'||p.id::text||':'||to_char(now(),'YYYYMMDDHH24MI'),'interfonTelefonos'
 from public.profiles p join public.casas c on c.id=p.casa_id
 where p.rol='residente' and p.activo is true and p.estado_registro='aprobado'
   and c.activo is true and c.numero ~ '^(4[0-9]|5[0-9]|6[0-6])$'
   and not exists(select 1 from access_private.interfon_telefonos t where t.destino='casa' and t.casa_id=c.id
                  and t.verificado_at is not null and t.consentimiento_at is not null);
 get diagnostics n=row_count;
 return jsonb_build_object('ok',true,'enviadas',n);
end $$;
revoke all on function public.telefonos_recordar_registro() from public,anon;
grant execute on function public.telefonos_recordar_registro() to authenticated;

-- 2) Llamadas de aviso de corte.
create table if not exists public.corte_llamadas_config(
 id int primary key default 1 check(id=1),
 habilitado boolean not null default true,
 dias_antes int[] not null default '{3,1}',
 actualizado_por uuid, actualizado_at timestamptz not null default now()
);
insert into public.corte_llamadas_config(id) values(1) on conflict do nothing;
alter table public.corte_llamadas_config enable row level security;
drop policy if exists corte_cfg_staff on public.corte_llamadas_config;
create policy corte_cfg_staff on public.corte_llamadas_config for select to authenticated
 using ((select public.current_user_role()) in ('owner','admin'));

create table if not exists access_private.corte_llamadas(
 id uuid primary key default gen_random_uuid(),
 casa_id uuid not null references public.casas(id) on delete cascade,
 fecha_corte date not null,
 dias_antes int not null,
 saldo numeric(12,2) not null,
 estado text not null default 'pendiente' check(estado in('pendiente','enviada','error','sin_telefono')),
 telefono_ultimos4 text,
 twilio_sid text, error text,
 creado_at timestamptz not null default now(), actualizado_at timestamptz not null default now(),
 unique(casa_id,fecha_corte,dias_antes)
);
revoke all on access_private.corte_llamadas from public,anon,authenticated;

-- Casas con adeudo cuya fecha de corte llega en N días (sin prórroga activa y aún sin suspender).
create or replace function access_private.corte_candidatas(p_hoy date)
returns table(casa_id uuid, casa text, fecha_corte date, dias_antes int, saldo numeric)
language sql stable security definer set search_path='' as $$
 with saldos as(
  select q.casa_id,q.vencimiento+10 as corte,
   greatest(coalesce(q.monto,0)-coalesce((select sum(pg.monto) from public.pagos pg where pg.cuota_id=q.id),0),0) as saldo
  from public.cuotas q
  where q.archivada is not true and q.vencimiento is not null and q.casa_id is not null
 ), cfg as(select unnest(dias_antes) d from public.corte_llamadas_config where id=1)
 select c.id,c.numero,p_hoy+cfg.d,cfg.d,
  (select sum(s2.saldo) from saldos s2 where s2.casa_id=c.id and s2.saldo>0.009)
 from public.casas c cross join cfg
 where c.activo is true and c.numero ~ '^(4[0-9]|5[0-9]|6[0-6])$'
   and exists(select 1 from saldos s where s.casa_id=c.id and s.saldo>0.009 and s.corte=p_hoy+cfg.d)
   and not exists(select 1 from saldos s where s.casa_id=c.id and s.saldo>0.009 and s.corte<=p_hoy)
   and not exists(select 1 from public.prorrogas_mora_controles g
                  where g.casa_id=c.id and g.revocado_en is null and g.vigente_hasta>now())
$$;
revoke all on function access_private.corte_candidatas(date) from public,anon,authenticated;

create or replace function access_private.corte_mensaje(p_casa text,p_saldo numeric,p_corte date,p_dias int)
returns text language sql immutable set search_path='' as $$
 select 'Hola, le llama la administración de Privada Valle de los Beteles con un aviso para la casa '||p_casa||'. '||
  'Tiene un saldo pendiente de '||trunc(p_saldo)::bigint||' pesos'||
  case when round((p_saldo-trunc(p_saldo))*100)>0 then ' con '||round((p_saldo-trunc(p_saldo))*100)::int||' centavos' else '' end||'. '||
  case when p_dias=1 then 'Mañana' else 'En '||p_dias||' días' end||', el '||
  extract(day from p_corte)::int||' de '||
  (array['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'])[extract(month from p_corte)::int]||
  ', es su fecha de corte. Si no se registra su pago, el acceso digital y los controles del portón de su casa se suspenderán automáticamente. '||
  'Puede pagar y enviar su comprobante desde la plataforma. Si ya pagó, ignore este mensaje. Gracias.'
$$;

-- Llamado SOLO por la Edge Function (service_role) con el secreto de automatización.
create or replace function public.corte_llamadas_preparar(p_secret text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_key text; v_hoy date:=(now() at time zone 'America/Mexico_City')::date; r record;
 v_id uuid; v_tel uuid[]; v_num text; v_u4 text; v_out jsonb:='[]'::jsonb;
begin
 select decrypted_secret into v_key from vault.decrypted_secrets where name='corte_llamadas_secret';
 if nullif(v_key,'') is null or p_secret is distinct from v_key then raise exception 'No autorizado.'; end if;
 if not coalesce((select habilitado from public.corte_llamadas_config where id=1),false) then
  return jsonb_build_object('ok',true,'habilitado',false,'llamadas','[]'::jsonb);
 end if;
 -- Una sola llamada por casa al día (el aviso más cercano al corte).
 for r in select distinct on (x.casa_id) * from access_private.corte_candidatas(v_hoy) x
          order by x.casa_id,x.dias_antes limit 40 loop
  insert into access_private.corte_llamadas(casa_id,fecha_corte,dias_antes,saldo)
   values(r.casa_id,r.fecha_corte,r.dias_antes,r.saldo)
   on conflict do nothing returning id into v_id;
  continue when v_id is null;
  select array_agg(t.id order by case t.slot when 'principal' then 1 else 2 end),
         (array_agg(t.numero_ultimos4 order by case t.slot when 'principal' then 1 else 2 end))[1]
   into v_tel,v_u4
   from access_private.interfon_telefonos t
   where t.destino='casa' and t.casa_id=r.casa_id and t.verificado_at is not null and t.consentimiento_at is not null;
  v_num:=access_private.interfon_portero_numero(v_tel,1);
  if v_num is null and coalesce(array_length(v_tel,1),0)>1 then v_num:=access_private.interfon_portero_numero(v_tel,2); end if;
  if v_num is null then
   update access_private.corte_llamadas set estado='sin_telefono',actualizado_at=now() where id=v_id;
  else
   update access_private.corte_llamadas set telefono_ultimos4=right(v_num,4) where id=v_id;
   v_out:=v_out||jsonb_build_object('id',v_id,'numero',v_num,
     'mensaje',access_private.corte_mensaje(r.casa,r.saldo,r.fecha_corte,r.dias_antes));
  end if;
  v_id:=null;
 end loop;
 return jsonb_build_object('ok',true,'habilitado',true,'llamadas',v_out);
end $$;
revoke all on function public.corte_llamadas_preparar(text) from public,anon,authenticated;
grant execute on function public.corte_llamadas_preparar(text) to service_role;

create or replace function public.corte_llamadas_resultado(p_secret text,p_id uuid,p_sid text,p_error text)
returns void language plpgsql security definer set search_path='' as $$
declare v_key text;
begin
 select decrypted_secret into v_key from vault.decrypted_secrets where name='corte_llamadas_secret';
 if nullif(v_key,'') is null or p_secret is distinct from v_key then raise exception 'No autorizado.'; end if;
 update access_private.corte_llamadas set
  estado=case when p_error is null then 'enviada' else 'error' end,
  twilio_sid=left(p_sid,64),error=left(p_error,300),actualizado_at=now()
 where id=p_id;
end $$;
revoke all on function public.corte_llamadas_resultado(text,uuid,text,text) from public,anon,authenticated;
grant execute on function public.corte_llamadas_resultado(text,uuid,text,text) to service_role;

-- Prueba: Sistema Admin recibe en su teléfono verificado un aviso de ejemplo.
-- Sólo service_role (la Edge Function valida antes el JWT del usuario).
create or replace function public.corte_llamadas_prueba(p_usuario uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_tel uuid[]; v_num text;
begin
 if not exists(select 1 from public.profiles where id=p_usuario and rol='owner' and activo is true and estado_registro='aprobado') then
  raise exception 'Solo Sistema Admin puede hacer la prueba.';
 end if;
 select array_agg(t.id) into v_tel from access_private.interfon_telefonos t
  where t.destino='sistema_admin' and t.verificado_at is not null and t.consentimiento_at is not null;
 v_num:=access_private.interfon_portero_numero(v_tel,1);
 if v_num is null then raise exception 'Registra y verifica primero el teléfono de Sistema Admin.'; end if;
 return jsonb_build_object('numero',v_num,'mensaje','Esta es una prueba. '||
  access_private.corte_mensaje('63',60,(now() at time zone 'America/Mexico_City')::date+3,3));
end $$;
revoke all on function public.corte_llamadas_prueba(uuid) from public,anon,authenticated;
grant execute on function public.corte_llamadas_prueba(uuid) to service_role;

-- Panel: próximas llamadas, historial y configuración (sin números completos).
create or replace function public.corte_llamadas_panel()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_hoy date:=(now() at time zone 'America/Mexico_City')::date;
begin
 if coalesce((select public.current_user_role()),'') not in ('owner','admin') then raise exception 'Sin permiso.'; end if;
 return jsonb_build_object(
  'config',(select to_jsonb(c)-'actualizado_por' from public.corte_llamadas_config c where id=1),
  -- Casas con corte en los próximos 10 días (aún sin suspender).
  'proximas',coalesce((
   with saldos as(
    select q.casa_id,q.vencimiento+10 as corte,
     greatest(coalesce(q.monto,0)-coalesce((select sum(pg.monto) from public.pagos pg where pg.cuota_id=q.id),0),0) as saldo
    from public.cuotas q where q.archivada is not true and q.vencimiento is not null and q.casa_id is not null
   ), x as(
    select c.id,c.numero,min(s.corte) filter (where s.corte>v_hoy) corte,
     bool_or(s.corte<=v_hoy) vencida, sum(s.saldo) saldo
    from public.casas c join saldos s on s.casa_id=c.id and s.saldo>0.009
    where c.activo is true and c.numero ~ '^(4[0-9]|5[0-9]|6[0-6])$'
    group by c.id,c.numero)
   select jsonb_agg(jsonb_build_object('casa',x.numero,'fecha_corte',x.corte,'dias',x.corte-v_hoy,'saldo',x.saldo,
     'prorroga',exists(select 1 from public.prorrogas_mora_controles g where g.casa_id=x.id and g.revocado_en is null and g.vigente_hasta>now()),
     'con_telefono',exists(select 1 from access_private.interfon_telefonos t where t.destino='casa' and t.casa_id=x.id
        and t.verificado_at is not null and t.consentimiento_at is not null)) order by x.corte,x.numero::int)
   from x where not x.vencida and x.corte<=v_hoy+10),'[]'::jsonb),
  'historial',coalesce((select jsonb_agg(jsonb_build_object('casa',c.numero,'fecha_corte',l.fecha_corte,'dias_antes',l.dias_antes,
     'saldo',l.saldo,'estado',l.estado,'ultimos4',l.telefono_ultimos4,'error',l.error,'creado_at',l.creado_at) order by l.creado_at desc)
   from (select * from access_private.corte_llamadas order by creado_at desc limit 100) l join public.casas c on c.id=l.casa_id),'[]'::jsonb));
end $$;
revoke all on function public.corte_llamadas_panel() from public,anon;
grant execute on function public.corte_llamadas_panel() to authenticated;

create or replace function public.corte_llamadas_configurar(p_habilitado boolean,p_dias int[])
returns void language plpgsql security definer set search_path='' as $$
begin
 if coalesce((select public.current_user_role()),'')<>'owner' then raise exception 'Solo Sistema Admin puede cambiar esta configuración.'; end if;
 if p_dias is null or cardinality(p_dias) not between 1 and 4 or exists(select 1 from unnest(p_dias) d where d not between 1 and 9) then
  raise exception 'Elige de 1 a 4 avisos entre 1 y 9 días antes del corte.';
 end if;
 update public.corte_llamadas_config set habilitado=coalesce(p_habilitado,false),
  dias_antes=(select array_agg(distinct d order by d desc) from unnest(p_dias) d),
  actualizado_por=auth.uid(),actualizado_at=now() where id=1;
end $$;
revoke all on function public.corte_llamadas_configurar(boolean,int[]) from public,anon;
grant execute on function public.corte_llamadas_configurar(boolean,int[]) to authenticated;

-- Secreto de automatización y cron diario 11:07 hora de CDMX (17:07 UTC).
do $$ begin
 if not exists(select 1 from vault.secrets where name='corte_llamadas_secret') then
  perform vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'corte_llamadas_secret','Cron → corte-llamar-residente');
 end if;
end $$;
select cron.unschedule('corte-llamadas-aviso') where exists(select 1 from cron.job where jobname='corte-llamadas-aviso');
select cron.schedule('corte-llamadas-aviso','7 17 * * *',$c$
 select net.http_post(
  url:='https://nndlfkuelwpwklldvtfo.supabase.co/functions/v1/corte-llamar-residente',
  headers:=jsonb_build_object('Content-Type','application/json','x-automation-secret',
    (select decrypted_secret from vault.decrypted_secrets where name='corte_llamadas_secret')),
  body:='{"modo":"cron"}'::jsonb, timeout_milliseconds:=60000)
$c$);
