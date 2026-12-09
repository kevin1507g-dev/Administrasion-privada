-- Huellas de personas SIN cuenta en la plataforma, vinculadas a una casa elegida por Administración.
-- Sus aperturas siguen las reglas de la casa: casa activa, mantenimiento, control suspendido y adeudo.

-- 1) Personas
create table if not exists public.huella_personas(
  id uuid primary key default gen_random_uuid(),
  casa_id uuid not null references public.casas(id) on delete cascade,
  nombre text not null check (length(btrim(nombre)) between 2 and 80),
  nota text check (nota is null or length(nota)<=120),
  activo boolean not null default true,
  creado_por uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists huella_personas_casa_idx on public.huella_personas(casa_id) where activo;
alter table public.huella_personas enable row level security;
revoke all on public.huella_personas from public, anon, authenticated;
grant select on public.huella_personas to authenticated;
drop policy if exists huella_personas_select_admin on public.huella_personas;
create policy huella_personas_select_admin on public.huella_personas for select to authenticated
  using (public.current_user_role() = any (array['admin','owner']));

-- 2) Una solicitud de huella pertenece a una cuenta O a una persona sin cuenta.
alter table public.solicitudes_huella alter column residente_id drop not null;
alter table public.solicitudes_huella add column if not exists persona_id uuid references public.huella_personas(id) on delete cascade;
alter table public.solicitudes_huella drop constraint if exists solicitudes_huella_titular_check;
alter table public.solicitudes_huella add constraint solicitudes_huella_titular_check
  check (num_nonnulls(residente_id,persona_id)=1 and (persona_id is null or casa_id is not null));
create index if not exists solicitudes_huella_persona_idx on public.solicitudes_huella(persona_id) where persona_id is not null;

-- 3) Las aperturas de personas sin cuenta no tienen actor en profiles.
alter table access_private.commands alter column actor_id drop not null;
alter table access_private.commands add column if not exists persona_id uuid references public.huella_personas(id) on delete set null;
alter table access_private.commands drop constraint if exists commands_actor_check;
alter table access_private.commands add constraint commands_actor_check check (num_nonnulls(actor_id,persona_id)>=1);
alter table access_private.huella_eventos add column if not exists persona_id uuid references public.huella_personas(id) on delete set null;

-- 4) Reglas de acceso por casa (las mismas que aplican a los residentes de esa casa).
create or replace function access_private.eligibility_casa(p_casa uuid)
 returns jsonb language plpgsql stable security definer set search_path='' as $function$
declare
  today date := (now() at time zone 'America/Mexico_City')::date;
  cfg access_private.control_config%rowtype;
begin
  if p_casa is null or not exists (select 1 from public.casas where id=p_casa and activo) then
    return jsonb_build_object('allowed',false,'reason','Necesitas una casa activa asignada.','admin',false);
  end if;

  select * into cfg from access_private.control_config where singleton;
  if coalesce(cfg.mantenimiento,false) then
    return jsonb_build_object('allowed',false,'admin',false,'mantenimiento',true,
      'reason','🛠️ Control digital en mantenimiento'||coalesce(': '||nullif(btrim(cfg.mantenimiento_motivo),''),'')
        ||'. Volverá a funcionar cuando Administración termine.');
  end if;

  -- Un control marcado como suspendido bloquea ambos accesos de toda la casa.
  if exists (
    select 1
    from public.controles_residenciales cr
    where cr.estado='suspendido'
      and (
        cr.casa_id=p_casa
        or (
          cr.casa_id is null and cr.residente_id is not null
          and exists (
            select 1 from public.profiles p2
            where p2.id=cr.residente_id and p2.casa_id=p_casa
          )
        )
        or (
          cr.casa_id is null and cr.residente_id is null
          and exists (
            select 1 from public.casas ca
            where ca.id=p_casa and ca.numero=cr.unidad
          )
        )
      )
  ) then
    return jsonb_build_object(
      'allowed',false,
      'reason','Control digital suspendido temporalmente por la administración para esta casa. Se deshabilitaron portón y acceso peatonal.',
      'temporary_locked',true,
      'admin',false
    );
  end if;

  -- La prórroga de Sistema Admin pausa solamente la suspensión por deuda.
  if not exists (
    select 1 from public.prorrogas_mora_controles g
    where g.casa_id=p_casa and g.revocado_en is null and g.vigente_hasta>now()
  ) and exists (
    select 1 from public.cuotas q
    where coalesce(q.casa_id,(select pr.casa_id from public.profiles pr where pr.id=q.residente_id))=p_casa
      and coalesce(q.archivada,false)=false -- Las cuotas archivadas no generan suspensión
      and q.vencimiento<=today-10
      and q.monto-coalesce(
        (select sum(pg.monto) from public.pagos pg where pg.cuota_id=q.id),0
      )>0.009
  ) then
    return jsonb_build_object(
      'allowed',false,
      'reason','Acceso digital suspendido: tu casa tiene saldo pendiente con 10 días o más de atraso.',
      'admin',false
    );
  end if;
  return jsonb_build_object('allowed',true,'admin',false);
end
$function$;
revoke all on function access_private.eligibility_casa(uuid) from public, anon, authenticated;

-- Las cuentas de residente usan exactamente las mismas reglas de casa.
create or replace function access_private.eligibility(p_user uuid)
 returns jsonb language plpgsql security definer set search_path='' as $function$
declare p public.profiles%rowtype;
begin
  select * into p from public.profiles where id=p_user;
  if p.id is null or p.activo is not true or coalesce(p.estado_registro,'aprobado')<>'aprobado' then
    return jsonb_build_object('allowed',false,'reason','Tu cuenta no está activa y aprobada.','admin',false);
  end if;
  if p.rol IN ('admin','owner') then
    return jsonb_build_object('allowed',true,'admin',true);
  end if;
  if p.rol<>'residente' or p.casa_id is null then
    return jsonb_build_object('allowed',false,'reason','Necesitas una casa activa asignada.','admin',false);
  end if;
  return access_private.eligibility_casa(p.casa_id);
end
$function$;

-- 5) Quién puede capturar/borrar: Administración también opera huellas de personas sin cuenta.
create or replace function access_private.huella_puede_operar(p_uid uuid, s public.solicitudes_huella)
 returns boolean language sql stable security definer set search_path='' as $function$
 select exists(select 1 from public.profiles p where p.id=p_uid and p.activo is true and p.estado_registro='aprobado'
   and (p.rol='owner'
     or (p.rol='admin' and (s.persona_id is not null or p.id=s.residente_id
         or exists(select 1 from public.profiles t where t.id=s.residente_id and t.rol='residente')))
     or (p.rol='residente' and s.residente_id is not null and p.id=s.residente_id and p.casa_id=s.casa_id
         and exists(select 1 from public.casas c where c.id=p.casa_id and c.activo is true))));
$function$;

-- 6) Apertura con huella: cuenta o persona sin cuenta.
create or replace function public.huella_acceso(p_token text, p_slot integer)
 returns jsonb language plpgsql security definer set search_path='' as $function$
declare d access_private.device%rowtype; s public.solicitudes_huella%rowtype; e jsonb; v_cmd uuid; v_motivo text; v_admin boolean;
 v_exp timestamptz:=now()+interval '12 seconds'; v_target text; per public.huella_personas%rowtype;
begin
 if not access_private.huella_token_ok(p_token) then raise exception 'Credencial de equipo inválida.'; end if;
 if p_slot is null or p_slot<1 or p_slot>200 then return jsonb_build_object('ok',false,'mensaje','Posición inválida.'); end if;
 select * into d from access_private.device where singleton for update;
 select * into s from public.solicitudes_huella where slot=p_slot and estado='registrada';
 if s.id is null then
  insert into access_private.huella_eventos(slot,resultado,motivo) values(p_slot,'desconocida','La posición no tiene una huella registrada en la plataforma.');
  return jsonb_build_object('ok',true,'abrir',false,'borrar',true,'motivo','Huella no registrada en la plataforma.');
 end if;
 v_target:=case when s.dedo='indice_izquierdo' then 'peatonal' else 'porton' end;
 if s.persona_id is not null then
  select * into per from public.huella_personas where id=s.persona_id;
  e:=case when per.id is null or not per.activo then jsonb_build_object('allowed',false,'admin',false,'reason','Persona dada de baja.')
     else access_private.eligibility_casa(per.casa_id) end;
 else
  e:=access_private.eligibility(s.residente_id);
 end if;
 v_admin:=coalesce((e->>'admin')::boolean,false);
 v_motivo:=case
  when not coalesce((select habilitado from access_private.huella_config where singleton),false) then 'Aperturas con huella pausadas por la administración.'
  when v_target='peatonal' and not coalesce((select peatonal_habilitado from access_private.control_config where singleton),false) then 'Puerta peatonal: próximamente.'
  when coalesce((access_private.event_schedule()->>'active')::boolean,false) then 'Modo Evento activo.'
  when not d.enabled then 'Control digital pausado.'
  when not coalesce((e->>'allowed')::boolean,false) then coalesce(e->>'reason','Acceso no permitido.')
  when not v_admin and not d.residents_enabled then 'Equipo en pruebas de administración.'
  when d.last_requested>now()-interval '3 seconds' then 'Espera unos segundos.'
  when (select count(*) from access_private.huella_eventos where resultado='abierto' and creado_at>now()-interval '1 hour')>=60 then 'Límite de aperturas por hora alcanzado.'
 end;
 if v_motivo is not null then
  insert into access_private.huella_eventos(slot,solicitud_id,residente_id,persona_id,casa_id,resultado,motivo)
   values(p_slot,s.id,s.residente_id,s.persona_id,s.casa_id,'denegado',v_motivo);
  return jsonb_build_object('ok',true,'abrir',false,'motivo',v_motivo,'target',v_target);
 end if;
 insert into access_private.commands(actor_id,persona_id,target,state,expires_at,dispatched_at)
  values(s.residente_id,s.persona_id,v_target,'dispatched',v_exp,now()) returning id into v_cmd;
 update access_private.device set last_requested=now() where singleton;
 update public.solicitudes_huella set ultimo_uso_at=now() where id=s.id;
 insert into access_private.huella_eventos(slot,solicitud_id,residente_id,persona_id,casa_id,resultado,motivo,command_id)
  values(p_slot,s.id,s.residente_id,s.persona_id,s.casa_id,'abierto',case v_target when 'peatonal' then 'Puerta peatonal' else 'Portón' end,v_cmd);
 return jsonb_build_object('ok',true,'abrir',true,
  'command',jsonb_build_object('id',v_cmd,'target',v_target,'expires',floor(extract(epoch from v_exp))::bigint));
end $function$;

-- 7) Panel del lector: los usos de personas sin cuenta muestran su nombre.
create or replace function public.huella_lector_estado()
 returns jsonb language plpgsql stable security definer set search_path='' as $function$
declare c access_private.huella_config%rowtype; d access_private.device%rowtype;
begin
 if not exists(select 1 from public.profiles where id=auth.uid() and rol in ('admin','owner') and activo is true and estado_registro='aprobado') then
  raise exception 'No autorizado.' using errcode='42501'; end if;
 select * into c from access_private.huella_config where singleton;
 select * into d from access_private.device where singleton;
 return jsonb_build_object('ok',true,'habilitado',coalesce(c.habilitado,false),
  'esp32_conectado',d.last_seen is not null and d.last_seen>now()-interval '15 seconds',
  'sensor_ok',c.sensor_ok,'sensor_reporte_at',c.sensor_reporte_at,'capacidad',c.capacidad,'plantillas',c.plantillas,
  'registradas',(select count(*) from public.solicitudes_huella where estado='registrada'),
  'eventos',coalesce((select jsonb_agg(x order by x.creado_at desc) from (
    select e.creado_at,e.resultado,e.motivo,e.slot,coalesce(p.nombre,hp.nombre) nombre,
      case when hp.id is not null then 'persona' else p.rol end rol,c2.numero casa
    from access_private.huella_eventos e left join public.profiles p on p.id=e.residente_id
    left join public.huella_personas hp on hp.id=e.persona_id
    left join public.casas c2 on c2.id=e.casa_id order by e.creado_at desc limit 25) x),'[]'::jsonb));
end $function$;

-- 8) Administración de personas sin cuenta (Administración y Sistema Admin).
create or replace function access_private.huella_admin_actual()
 returns public.profiles language plpgsql stable security definer set search_path='' as $function$
declare yo public.profiles%rowtype;
begin
 select * into yo from public.profiles where id=auth.uid() and rol in ('admin','owner') and activo is true
   and coalesce(estado_registro,'aprobado')='aprobado';
 if yo.id is null then raise exception 'Solo Administración o Sistema Admin.' using errcode='42501'; end if;
 return yo;
end $function$;
revoke all on function access_private.huella_admin_actual() from public, anon, authenticated;

create or replace function public.huella_persona_guardar(p_casa uuid, p_nombre text, p_nota text default null, p_id uuid default null)
 returns jsonb language plpgsql security definer set search_path='' as $function$
declare yo public.profiles%rowtype:=access_private.huella_admin_actual(); v_id uuid; v_nombre text:=btrim(coalesce(p_nombre,''));
 v_nota text:=nullif(btrim(coalesce(p_nota,'')),'');
begin
 if length(v_nombre)<2 or length(v_nombre)>80 then raise exception 'Escribe el nombre (2 a 80 caracteres).'; end if;
 if length(coalesce(v_nota,''))>120 then raise exception 'La nota es demasiado larga (máx. 120).'; end if;
 if not exists(select 1 from public.casas where id=p_casa and activo) then raise exception 'Selecciona una casa activa.'; end if;
 if p_id is null then
  if (select count(*) from public.huella_personas where casa_id=p_casa and activo)>=15 then
   raise exception 'Esta casa ya tiene 15 personas sin cuenta. Da de baja alguna primero.'; end if;
  insert into public.huella_personas(casa_id,nombre,nota,creado_por) values(p_casa,v_nombre,v_nota,yo.id) returning id into v_id;
 else
  update public.huella_personas set nombre=v_nombre,nota=v_nota,casa_id=p_casa,updated_at=now()
   where id=p_id and activo returning id into v_id;
  if v_id is null then raise exception 'Persona no encontrada.'; end if;
  -- Si cambia de casa, sus huellas siguen a la persona.
  update public.solicitudes_huella set casa_id=p_casa,updated_at=now() where persona_id=v_id;
 end if;
 return jsonb_build_object('ok',true,'id',v_id);
end $function$;

create or replace function public.huella_persona_baja(p_id uuid)
 returns jsonb language plpgsql security definer set search_path='' as $function$
declare yo public.profiles%rowtype:=access_private.huella_admin_actual(); s record; n int:=0;
begin
 update public.huella_personas set activo=false,updated_at=now() where id=p_id and activo;
 if not found then raise exception 'Persona no encontrada.'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('huella-ordenes'));
 for s in select id,slot,estado from public.solicitudes_huella where persona_id=p_id and estado in ('registrada','pendiente_captura','error') for update loop
  update public.solicitudes_huella set estado='cancelada',updated_at=now() where id=s.id;
  if s.estado='registrada' and s.slot is not null then
   insert into access_private.huella_ordenes(accion,solicitud_id,slot,creado_por) values('borrar',s.id,s.slot,yo.id);
   n:=n+1;
  end if;
 end loop;
 -- Aunque el lector no reciba la orden, la huella ya no abre y se borra sola en su siguiente uso.
 return jsonb_build_object('ok',true,'huellas_borradas',n);
end $function$;

create or replace function public.huella_persona_registrar(p_persona uuid, p_dedo text)
 returns jsonb language plpgsql security definer set search_path='' as $function$
declare yo public.profiles%rowtype:=access_private.huella_admin_actual(); per public.huella_personas%rowtype; v_id uuid;
begin
 if p_dedo not in ('indice_derecho','indice_izquierdo') then raise exception 'Dedo no válido.'; end if;
 select * into per from public.huella_personas where id=p_persona and activo;
 if per.id is null then raise exception 'Persona no encontrada.'; end if;
 if not exists(select 1 from public.casas where id=per.casa_id and activo) then raise exception 'La casa de esta persona no está activa.'; end if;
 if exists(select 1 from public.solicitudes_huella where persona_id=per.id and dedo=p_dedo and estado='registrada') then
  raise exception 'Ese dedo ya está registrado. Bórralo primero si quieres volver a capturarlo.'; end if;
 select id into v_id from public.solicitudes_huella where persona_id=per.id and dedo=p_dedo and estado in ('pendiente_captura','error')
  order by created_at desc limit 1;
 if v_id is null then
  insert into public.solicitudes_huella(persona_id,casa_id,dedo) values(per.id,per.casa_id,p_dedo) returning id into v_id;
 end if;
 return public.huella_capturar(v_id) || jsonb_build_object('solicitud',v_id);
end $function$;

create or replace function public.huella_personas_listar()
 returns jsonb language plpgsql stable security definer set search_path='' as $function$
declare yo public.profiles%rowtype:=access_private.huella_admin_actual();
begin
 return coalesce((select jsonb_agg(jsonb_build_object(
   'id',hp.id,'nombre',hp.nombre,'nota',hp.nota,'casa_id',hp.casa_id,'casa',c.numero,'created_at',hp.created_at,
   'huellas',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'dedo',s.dedo,'estado',s.estado,'ultimo_uso_at',s.ultimo_uso_at)
       order by s.created_at desc)
     from public.solicitudes_huella s where s.persona_id=hp.id and s.estado in ('registrada','pendiente_captura','error')),'[]'::jsonb))
   order by c.numero, hp.nombre)
  from public.huella_personas hp join public.casas c on c.id=hp.casa_id where hp.activo),'[]'::jsonb);
end $function$;

revoke all on function public.huella_persona_guardar(uuid,text,text,uuid) from public, anon;
revoke all on function public.huella_persona_baja(uuid) from public, anon;
revoke all on function public.huella_persona_registrar(uuid,text) from public, anon;
revoke all on function public.huella_personas_listar() from public, anon;
grant execute on function public.huella_persona_guardar(uuid,text,text,uuid) to authenticated;
grant execute on function public.huella_persona_baja(uuid) to authenticated;
grant execute on function public.huella_persona_registrar(uuid,text) to authenticated;
grant execute on function public.huella_personas_listar() to authenticated;
