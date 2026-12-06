-- Portero Virtual: aviso por llamada telefónica (Twilio) al residente de la casa seleccionada.
-- Piloto: solo casas que Sistema Admin habilite explícitamente (interfon_llamadas_config.habilitado).
-- Secuencia: teléfono principal -> teléfono de respaldo. Solo aviso por voz: NO abre el portón,
-- NO crea autorizaciones ni comandos al ESP32. El número nunca se entrega al navegador.

create table if not exists access_private.interfon_portero_llamadas (
 id uuid primary key default gen_random_uuid(),
 casa_id uuid not null references public.casas(id),
 historial_id uuid references access_private.interfon_llamadas_historial(id) on delete set null,
 telefonos uuid[] not null,
 intento smallint not null default 1 check (intento between 1 and 2),
 call_sid text check (call_sid is null or call_sid ~ '^CA[0-9a-fA-F]{32}$'),
 estado text not null default 'llamando_principal' check (estado in
  ('llamando_principal','llamando_respaldo','entregado','sin_respuesta','error','fuera_servicio')),
 mensaje text check (mensaje is null or length(mensaje)<=900),
 espera smallint not null default 30 check (espera between 15 and 60),
 ip_hash text,
 duracion_segundos integer,
 creado_at timestamptz not null default now(),
 actualizado_at timestamptz not null default now()
);
create index if not exists interfon_portero_llamadas_casa_idx on access_private.interfon_portero_llamadas(casa_id,creado_at desc);
create index if not exists interfon_portero_llamadas_ip_idx on access_private.interfon_portero_llamadas(ip_hash,creado_at desc);
create index if not exists interfon_portero_llamadas_creado_idx on access_private.interfon_portero_llamadas(creado_at desc);
alter table access_private.interfon_portero_llamadas enable row level security;
revoke all on access_private.interfon_portero_llamadas from public,anon,authenticated;
comment on table access_private.interfon_portero_llamadas is
 'Avisos telefónicos solicitados desde el QR del Portero Virtual. El texto del aviso se borra al terminar; el hash de IP a las 24 h. No abre accesos.';

-- Descifra el teléfono i (1 o 2) de la lista guardada. Uso interno.
create or replace function access_private.interfon_portero_numero(p_telefonos uuid[], p_intento int)
returns text language plpgsql security definer set search_path='' as $fn$
declare v_key text; v_cifrado bytea; v_numero text;
begin
 if p_telefonos is null or p_intento<1 or p_intento>coalesce(array_length(p_telefonos,1),0) then return null; end if;
 select t.numero_cifrado into v_cifrado from access_private.interfon_telefonos t
 where t.id=p_telefonos[p_intento] and t.destino='casa'
  and t.verificado_at is not null and t.consentimiento_at is not null;
 if v_cifrado is null then return null; end if;
 select decrypted_secret into v_key from vault.decrypted_secrets where name='interfon_tel_cipher_v1';
 if nullif(v_key,'') is null then return null; end if;
 v_numero:=extensions.pgp_sym_decrypt(v_cifrado,v_key);
 if v_numero !~ '^[+]52[0-9]{10}$' then return null; end if;
 return v_numero;
end $fn$;
revoke all on function access_private.interfon_portero_numero(uuid[],int) from public,anon,authenticated;

-- Inicia el aviso: valida servicio, casa habilitada, límites y devuelve el primer número (solo al servidor).
create or replace function public.interfon_portero_llamada_iniciar(p_casa text, p_mensaje text, p_ip_hash text)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare v_casa uuid; v_cfg access_private.interfon_llamadas_config%rowtype; v_tels uuid[];
 v_id uuid; v_hist uuid; v_numero text;
begin
 if p_casa is null or p_casa !~ '^(4[0-9]|5[0-9]|6[0-6])$' then return jsonb_build_object('ok',false,'motivo','casa_invalida'); end if;
 if p_mensaje is null or length(p_mensaje) not between 20 and 900 then return jsonb_build_object('ok',false,'motivo','mensaje_invalido'); end if;
 if p_ip_hash is null or p_ip_hash !~ '^[0-9a-f]{64}$' then return jsonb_build_object('ok',false,'motivo','origen_invalido'); end if;
 if not access_private.portero_servicio_activo() then return jsonb_build_object('ok',false,'motivo','fuera_servicio'); end if;
 select id into v_casa from public.casas where numero=p_casa and activo is true limit 1;
 if v_casa is null then return jsonb_build_object('ok',false,'motivo','casa_no_disponible'); end if;
 select * into v_cfg from access_private.interfon_llamadas_config where casa_id=v_casa;
 if v_cfg.casa_id is null or v_cfg.habilitado is not true then return jsonb_build_object('ok',false,'motivo','casa_sin_llamadas'); end if;
 select array_agg(t.id order by case t.slot when 'principal' then 0 else 1 end) into v_tels
 from access_private.interfon_telefonos t
 where t.casa_id=v_casa and t.destino='casa' and t.slot in ('principal','respaldo')
  and t.verificado_at is not null and t.consentimiento_at is not null;
 if v_tels is null then return jsonb_build_object('ok',false,'motivo','casa_sin_telefono'); end if;

 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('interfon-portero-llamadas'));
 -- Limpieza de datos temporales.
 update access_private.interfon_portero_llamadas set mensaje=null,
  estado=case when estado like 'llamando%' then 'error' else estado end, actualizado_at=now()
  where mensaje is not null and creado_at<now()-interval '15 minutes';
 update access_private.interfon_portero_llamadas set ip_hash=null where ip_hash is not null and creado_at<now()-interval '24 hours';
 -- Límites: 1 aviso activo/reciente por casa (2 min), 3 por origen cada 15 min, 40 al día (costo).
 if exists(select 1 from access_private.interfon_portero_llamadas where casa_id=v_casa
   and (estado like 'llamando%' or creado_at>now()-interval '2 minutes')) then
  return jsonb_build_object('ok',false,'motivo','casa_ocupada'); end if;
 if (select count(*) from access_private.interfon_portero_llamadas where ip_hash=p_ip_hash and creado_at>now()-interval '15 minutes')>=3 then
  return jsonb_build_object('ok',false,'motivo','limite_origen'); end if;
 if (select count(*) from access_private.interfon_portero_llamadas where creado_at>now()-interval '24 hours')>=40 then
  return jsonb_build_object('ok',false,'motivo','limite_diario'); end if;

 v_numero:=access_private.interfon_portero_numero(v_tels,1);
 if v_numero is null then return jsonb_build_object('ok',false,'motivo','casa_sin_telefono'); end if;
 insert into access_private.interfon_llamadas_historial(casa_id,estado) values(v_casa,'pendiente') returning id into v_hist;
 insert into access_private.interfon_portero_llamadas(casa_id,historial_id,telefonos,mensaje,espera,ip_hash)
 values(v_casa,v_hist,v_tels,p_mensaje,v_cfg.tiempo_espera,p_ip_hash) returning id into v_id;
 return jsonb_build_object('ok',true,'id',v_id,'numero',v_numero,'intento',1,
  'total',array_length(v_tels,1),'espera',v_cfg.tiempo_espera,'mensaje',p_mensaje);
end $fn$;
revoke all on function public.interfon_portero_llamada_iniciar(text,text,text) from public,anon,authenticated;
grant execute on function public.interfon_portero_llamada_iniciar(text,text,text) to service_role;

-- Guarda el CallSid devuelto por Twilio para el intento en curso.
create or replace function public.interfon_portero_llamada_sid(p_id uuid, p_intento int, p_sid text)
returns boolean language plpgsql security definer set search_path='' as $fn$
begin
 if p_sid !~ '^CA[0-9a-fA-F]{32}$' then return false; end if;
 update access_private.interfon_portero_llamadas set call_sid=p_sid, actualizado_at=now()
 where id=p_id and intento=p_intento and estado like 'llamando%' and call_sid is null;
 return found;
end $fn$;
revoke all on function public.interfon_portero_llamada_sid(uuid,int,text) from public,anon,authenticated;
grant execute on function public.interfon_portero_llamada_sid(uuid,int,text) to service_role;

-- Procesa el resultado de un intento (callback firmado de Twilio o error al crear la llamada).
-- Devuelve accion='llamar' con el siguiente número, o accion='fin'.
create or replace function public.interfon_portero_llamada_resultado(p_id uuid, p_sid text, p_status text, p_duracion int)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare v access_private.interfon_portero_llamadas%rowtype; v_numero text; v_final text;
begin
 select * into v from access_private.interfon_portero_llamadas where id=p_id for update;
 if v.id is null or v.estado not like 'llamando%' then return jsonb_build_object('accion','fin'); end if;
 -- El callback debe corresponder a la llamada en curso. Si Twilio responde antes de que se
 -- guarde el CallSid, se acepta (call_sid aún nulo); sin CallSid solo para errores de creación.
 if (p_sid is null and v.call_sid is not null) or (p_sid is not null and v.call_sid is not null and p_sid<>v.call_sid) then
  return jsonb_build_object('accion','ignorar'); end if;
 if p_status='completed' then
  update access_private.interfon_portero_llamadas set estado='entregado',mensaje=null,
   duracion_segundos=greatest(coalesce(p_duracion,0),0),actualizado_at=now() where id=v.id;
  update access_private.interfon_llamadas_historial set estado='contestada',duracion_segundos=greatest(coalesce(p_duracion,0),0)
   where id=v.historial_id;
  return jsonb_build_object('accion','fin','estado','entregado');
 end if;
 if p_status not in ('busy','no-answer','failed','canceled') then return jsonb_build_object('accion','ignorar'); end if;
 if v.intento<coalesce(array_length(v.telefonos,1),0) and access_private.portero_servicio_activo() then
  v_numero:=access_private.interfon_portero_numero(v.telefonos,v.intento+1);
  if v_numero is not null then
   update access_private.interfon_portero_llamadas set intento=v.intento+1,call_sid=null,
    estado='llamando_respaldo',actualizado_at=now() where id=v.id;
   return jsonb_build_object('accion','llamar','numero',v_numero,'intento',v.intento+1,
    'espera',v.espera,'mensaje',v.mensaje);
  end if;
 end if;
 v_final:=case when not access_private.portero_servicio_activo() then 'fuera_servicio'
  when p_status='failed' and v.intento=coalesce(array_length(v.telefonos,1),0) and v.call_sid is null then 'error'
  else 'sin_respuesta' end;
 update access_private.interfon_portero_llamadas set estado=v_final,mensaje=null,actualizado_at=now() where id=v.id;
 update access_private.interfon_llamadas_historial set estado=case when v_final='error' then 'error' else 'sin_respuesta' end
  where id=v.historial_id;
 return jsonb_build_object('accion','fin','estado',v_final);
end $fn$;
revoke all on function public.interfon_portero_llamada_resultado(uuid,text,text,int) from public,anon,authenticated;
grant execute on function public.interfon_portero_llamada_resultado(uuid,text,text,int) to service_role;

-- Estado visible para el visitante (sin números ni datos de la casa).
create or replace function public.interfon_portero_llamada_estado(p_id uuid)
returns jsonb language sql stable security definer set search_path='' as $fn$
 select coalesce((select jsonb_build_object('ok',true,'estado',estado,'intento',intento)
  from access_private.interfon_portero_llamadas where id=p_id and creado_at>now()-interval '1 hour'),
  jsonb_build_object('ok',false));
$fn$;
revoke all on function public.interfon_portero_llamada_estado(uuid) from public,anon,authenticated;
grant execute on function public.interfon_portero_llamada_estado(uuid) to service_role;

-- Sistema Admin activa o desactiva las llamadas del Portero Virtual por casa.
create or replace function public.interfon_owner_llamadas_habilitar(p_casa text, p_habilitado boolean)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare v_casa uuid;
begin
 if auth.uid() is null or not exists(select 1 from public.profiles where id=auth.uid() and rol='owner'
  and activo is true and estado_registro='aprobado') then raise exception 'No autorizado.' using errcode='42501'; end if;
 if p_casa is null or p_casa !~ '^(4[0-9]|5[0-9]|6[0-6])$' or p_habilitado is null then raise exception 'Datos inválidos.' using errcode='22023'; end if;
 select id into v_casa from public.casas where numero=p_casa and activo is true;
 if v_casa is null then raise exception 'Casa no disponible.'; end if;
 insert into access_private.interfon_llamadas_config(casa_id,habilitado) values(v_casa,p_habilitado)
 on conflict (casa_id) do update set habilitado=excluded.habilitado, actualizado_at=now();
 return jsonb_build_object('ok',true,'casa',p_casa,'habilitado',p_habilitado);
end $fn$;
revoke all on function public.interfon_owner_llamadas_habilitar(text,boolean) from public,anon,authenticated;
grant execute on function public.interfon_owner_llamadas_habilitar(text,boolean) to authenticated;
