-- Control digital: índice derecho → portón, índice izquierdo → puerta peatonal
-- (próximamente), modo mantenimiento del panel y relevador peatonal del ESP32 (V7).

-- 1) Dedos: el pulgar derecho se sustituye por el índice derecho.
alter table public.solicitudes_huella drop constraint if exists solicitudes_huella_dedo_check;
update public.solicitudes_huella set dedo='indice_derecho' where dedo='pulgar_derecho';
alter table public.solicitudes_huella add constraint solicitudes_huella_dedo_check
  check (dedo in ('indice_derecho','indice_izquierdo'));

-- El asistente IA también valida el dedo solicitado.
do $$
declare v text:=pg_get_functiondef('public.ia_operar(uuid,text,text,boolean)'::regprocedure);
begin
  if v like '%''pulgar_derecho''%' then
    execute replace(v,'''pulgar_derecho''','''indice_derecho''');
  end if;
end $$;

-- 2) Configuración del panel (singleton).
create table if not exists access_private.control_config(
  singleton boolean primary key default true check (singleton),
  mantenimiento boolean not null default false,
  mantenimiento_motivo text,
  mantenimiento_desde timestamptz,
  peatonal_habilitado boolean not null default false,
  actualizado_por uuid references public.profiles(id) on delete set null,
  actualizado_at timestamptz not null default now()
);
insert into access_private.control_config(singleton) values(true) on conflict do nothing;
alter table access_private.control_config enable row level security;
revoke all on access_private.control_config from public, anon, authenticated;

-- 3) Elegibilidad: en mantenimiento solo Administración y Sistema Admin operan.
create or replace function access_private.eligibility(p_user uuid)
 returns jsonb language plpgsql security definer set search_path='' as $function$
declare
  p public.profiles%rowtype;
  today date := (now() at time zone 'America/Mexico_City')::date;
  cfg access_private.control_config%rowtype;
begin
  select * into p from public.profiles where id=p_user;
  if p.id is null or p.activo is not true or coalesce(p.estado_registro,'aprobado')<>'aprobado' then
    return jsonb_build_object('allowed',false,'reason','Tu cuenta no está activa y aprobada.','admin',false);
  end if;
  if p.rol IN ('admin','owner') then
    return jsonb_build_object('allowed',true,'admin',true);
  end if;
  if p.rol<>'residente' or p.casa_id is null or
     not exists (select 1 from public.casas where id=p.casa_id and activo) then
    return jsonb_build_object('allowed',false,'reason','Necesitas una casa activa asignada.','admin',false);
  end if;

  select * into cfg from access_private.control_config where singleton;
  if coalesce(cfg.mantenimiento,false) then
    return jsonb_build_object('allowed',false,'admin',false,'mantenimiento',true,
      'reason','🛠️ Control digital en mantenimiento'||coalesce(': '||nullif(btrim(cfg.mantenimiento_motivo),''),'')
        ||'. Volverá a funcionar cuando Administración termine.');
  end if;

  -- Un control marcado como suspendido bloquea ambos botones digitales
  -- para todos los residentes asignados a la misma casa.
  if exists (
    select 1
    from public.controles_residenciales cr
    where cr.estado='suspendido'
      and (
        cr.casa_id=p.casa_id
        or (
          cr.casa_id is null and cr.residente_id is not null
          and exists (
            select 1 from public.profiles p2
            where p2.id=cr.residente_id and p2.casa_id=p.casa_id
          )
        )
        or (
          cr.casa_id is null and cr.residente_id is null
          and exists (
            select 1 from public.casas ca
            where ca.id=p.casa_id and ca.numero=cr.unidad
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

  -- La prórroga de Sistema Admin pausa solamente la suspensión por deuda;
  -- nunca anula controles suspendidos manualmente ni bloqueos especiales.
  if not exists (
    select 1 from public.prorrogas_mora_controles g
    where g.casa_id=p.casa_id and g.revocado_en is null and g.vigente_hasta>now()
  ) and exists (
    select 1 from public.cuotas q
    where coalesce(q.casa_id,(select pr.casa_id from public.profiles pr where pr.id=q.residente_id))=p.casa_id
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

-- 4) Estado: incluye mantenimiento y puerta peatonal.
create or replace function access_private.status(p_command uuid)
 returns jsonb language plpgsql security definer set search_path='' as $function$
declare e jsonb; d access_private.device%rowtype; c access_private.commands%rowtype; online boolean; reason text; v_event jsonb; v_event_active boolean;
 cfg access_private.control_config%rowtype;
begin
 if auth.uid() is null then raise exception 'Inicia sesión.'; end if;
 e:=access_private.eligibility(auth.uid());
 select * into d from access_private.device where singleton;
 select * into cfg from access_private.control_config where singleton;
 online:=coalesce(d.enabled and d.last_seen>now()-interval '15 seconds',false);
 v_event:=access_private.event_schedule();
 v_event_active:=coalesce((v_event->>'active')::boolean,false);
 reason:=case when v_event_active then 'Modo Evento activo: el Control Digital está bloqueado hasta que finalice.'
   when not (e->>'allowed')::boolean then e->>'reason'
   when d.singleton is null then 'Pendiente de vincular el ESP32.'
   when not d.enabled then 'Control digital pausado por la administración.'
   when not (e->>'admin')::boolean and not d.residents_enabled then 'Pruebas del equipo en curso. Aún no está habilitado para residentes.'
   when not online then 'ESP32 sin conexión reciente. No se enviarán órdenes.'
   when coalesce(cfg.mantenimiento,false) then '🛠️ Mantenimiento activo: solo Administración y Sistema Admin pueden operar.'
   else 'Equipo conectado. Cada botón envía un pulso de un segundo.' end;
 if p_command is not null then
   select * into c from access_private.commands where id=p_command and (actor_id=auth.uid() or (e->>'admin')::boolean);
 end if;
 return jsonb_build_object('registered',d.singleton is not null,'online',online,'enabled',coalesce(d.enabled,false),
   'residents_enabled',coalesce(d.residents_enabled,false),'admin',(e->>'admin')::boolean,
   'allowed',(e->>'allowed')::boolean and online and not v_event_active and ((e->>'admin')::boolean or coalesce(d.residents_enabled,false)),
   'temporary_locked',coalesce((e->>'temporary_locked')::boolean,false),
   'mantenimiento',coalesce(cfg.mantenimiento,false),'mantenimiento_motivo',cfg.mantenimiento_motivo,
   'mantenimiento_desde',cfg.mantenimiento_desde,
   'peatonal_habilitado',coalesce(cfg.peatonal_habilitado,false),
   'event_active',v_event_active,'event_until',v_event->'until',
   'reason',reason,'grace_days',10,'command_state',case when c.state='pending' and c.expires_at<=now() then 'expired' when c.state='dispatched' and c.expires_at+interval '15 seconds'<=now() then 'unconfirmed' else c.state end);
end $function$;

-- 5) Botón peatonal: solo cuando Sistema Admin lo habilita (relevador V7 instalado).
create or replace function public.digital_access_request(p_target text)
 returns uuid language plpgsql security definer set search_path='' as $function$
begin
 if p_target='peatonal' then
  if not coalesce((select peatonal_habilitado from access_private.control_config where singleton),false) then
   raise exception 'Puerta peatonal: próximamente.';
  end if;
 elsif p_target is distinct from 'porton' then
  raise exception 'Acceso no válido.';
 end if;
 return access_private.request(p_target);
end $function$;

-- 6) Al despachar: nunca envía un pulso peatonal si está deshabilitado.
create or replace function access_private.exchange(p_token text, p_boot boolean, p_ack uuid)
 returns jsonb language plpgsql security definer set search_path='' as $function$
declare d access_private.device%rowtype; c access_private.commands%rowtype; e jsonb;
begin
 if p_token is null or length(p_token)<>64 then raise exception 'Credencial de equipo inválida.'; end if;
 select * into d from access_private.device where singleton for update;
 if d.singleton is null or d.token_hash<>extensions.digest(p_token,'sha256') then raise exception 'Credencial de equipo inválida.'; end if;
 update access_private.device set last_seen=now() where singleton;
 if p_ack is not null then
   update access_private.commands set state='pulse_confirmed',confirmed_at=now() where id=p_ack and state='dispatched';
 end if;
 if p_boot is true then
   update access_private.commands set state='cancelled' where state='pending';
   return jsonb_build_object('ok',true,'command',null);
 end if;
 update access_private.commands set state='expired' where state='pending' and expires_at<=now();
 -- Rechaza las órdenes en cola durante el Modo Evento sin detener el heartbeat ni el evento.
 if coalesce((access_private.event_schedule()->>'active')::boolean,false) then
   update access_private.commands set state='cancelled' where state='pending';
   return jsonb_build_object('ok',true,'command',null);
 end if;
 if not d.enabled then return jsonb_build_object('ok',true,'command',null); end if;
 select * into c from access_private.commands where state='pending' and expires_at>now() order by created_at limit 1 for update;
 if c.id is null then return jsonb_build_object('ok',true,'command',null); end if;
 -- Recheck house/account permissions at dispatch, not just when clicked.
 e:=access_private.eligibility(c.actor_id);
 if not (e->>'allowed')::boolean or (not (e->>'admin')::boolean and not d.residents_enabled)
    or (c.target='peatonal' and not coalesce((select peatonal_habilitado from access_private.control_config where singleton),false)) then
   update access_private.commands set state='cancelled' where id=c.id;
   return jsonb_build_object('ok',true,'command',null);
 end if;
 update access_private.commands set state='dispatched',dispatched_at=now() where id=c.id;
 -- At-most-once delivery: no retries of a dispatched command.
 return jsonb_build_object('ok',true,'command',jsonb_build_object('id',c.id,'target',c.target,'expires',floor(extract(epoch from c.expires_at))::bigint));
end $function$;

-- 7) Huella: el dedo decide qué se abre.
create or replace function public.huella_acceso(p_token text, p_slot integer)
 returns jsonb language plpgsql security definer set search_path='' as $function$
declare d access_private.device%rowtype; s public.solicitudes_huella%rowtype; e jsonb; v_cmd uuid; v_motivo text; v_admin boolean;
 v_exp timestamptz:=now()+interval '12 seconds'; v_target text;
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
 e:=access_private.eligibility(s.residente_id);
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
  insert into access_private.huella_eventos(slot,solicitud_id,residente_id,casa_id,resultado,motivo) values(p_slot,s.id,s.residente_id,s.casa_id,'denegado',v_motivo);
  return jsonb_build_object('ok',true,'abrir',false,'motivo',v_motivo,'target',v_target);
 end if;
 insert into access_private.commands(actor_id,target,state,expires_at,dispatched_at) values(s.residente_id,v_target,'dispatched',v_exp,now()) returning id into v_cmd;
 update access_private.device set last_requested=now() where singleton;
 update public.solicitudes_huella set ultimo_uso_at=now() where id=s.id;
 insert into access_private.huella_eventos(slot,solicitud_id,residente_id,casa_id,resultado,motivo,command_id)
  values(p_slot,s.id,s.residente_id,s.casa_id,'abierto',case v_target when 'peatonal' then 'Puerta peatonal' else 'Portón' end,v_cmd);
 return jsonb_build_object('ok',true,'abrir',true,
  'command',jsonb_build_object('id',v_cmd,'target',v_target,'expires',floor(extract(epoch from v_exp))::bigint));
end $function$;

-- 8) Registro por administración con los nuevos dedos.
create or replace function public.huella_admin_registrar(p_residente uuid, p_dedo text)
 returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_uid uuid:=auth.uid(); yo public.profiles%rowtype; r public.profiles%rowtype; v_id uuid;
begin
 select * into yo from public.profiles where id=v_uid and rol in ('admin','owner') and activo is true and estado_registro='aprobado';
 if yo.id is null then raise exception 'No autorizado.' using errcode='42501'; end if;
 if p_dedo not in ('indice_derecho','indice_izquierdo') then raise exception 'Dedo no válido.'; end if;
 select * into r from public.profiles where id=p_residente and activo is true and estado_registro='aprobado'
  and (rol in ('admin','owner') or (rol='residente' and casa_id is not null));
 if r.id is null then raise exception 'Selecciona una cuenta aprobada (residente con casa, Administración o Sistema Admin).'; end if;
 if r.rol in ('admin','owner') and yo.rol<>'owner' and r.id<>yo.id then
  raise exception 'Solo Sistema Admin puede registrar huellas de otras cuentas administrativas.' using errcode='42501'; end if;
 if exists(select 1 from public.solicitudes_huella where residente_id=r.id and dedo=p_dedo and estado='registrada') then
  raise exception 'Ese dedo ya está registrado. Bórralo primero si quieres volver a capturarlo.'; end if;
 select id into v_id from public.solicitudes_huella where residente_id=r.id and dedo=p_dedo and estado in ('pendiente_captura','error')
  order by created_at desc limit 1;
 if v_id is null then
  insert into public.solicitudes_huella(residente_id,casa_id,dedo) values(r.id,r.casa_id,p_dedo) returning id into v_id;
 end if;
 return public.huella_capturar(v_id) || jsonb_build_object('solicitud',v_id);
end $function$;

-- 9) Configuración: mantenimiento (Administración o Sistema Admin) y peatonal (solo Sistema Admin).
create or replace function public.control_digital_configurar(p_accion text, p_motivo text default null)
 returns jsonb language plpgsql security definer set search_path='' as $function$
declare yo public.profiles%rowtype;
begin
 select * into yo from public.profiles where id=auth.uid() and rol in ('admin','owner') and activo is true
   and coalesce(estado_registro,'aprobado')='aprobado';
 if yo.id is null then raise exception 'Solo Administración o Sistema Admin.' using errcode='42501'; end if;
 if p_accion in ('peatonal_on','peatonal_off') and yo.rol<>'owner' then
  raise exception 'Solo Sistema Admin puede habilitar la puerta peatonal.' using errcode='42501'; end if;
 if length(coalesce(p_motivo,''))>160 then raise exception 'El motivo es demasiado largo (máx. 160).'; end if;
 insert into access_private.control_config(singleton) values(true) on conflict do nothing;
 if p_accion='mantenimiento_on' then
  update access_private.control_config set mantenimiento=true,mantenimiento_motivo=nullif(btrim(p_motivo),''),
    mantenimiento_desde=now(),actualizado_por=yo.id,actualizado_at=now() where singleton;
  -- Ninguna orden de residente en cola sale durante el mantenimiento.
  update access_private.commands c set state='cancelled' where c.state='pending'
    and not exists(select 1 from public.profiles p where p.id=c.actor_id and p.rol in ('admin','owner'));
 elsif p_accion='mantenimiento_off' then
  update access_private.control_config set mantenimiento=false,mantenimiento_motivo=null,mantenimiento_desde=null,
    actualizado_por=yo.id,actualizado_at=now() where singleton;
 elsif p_accion='peatonal_on' then
  update access_private.control_config set peatonal_habilitado=true,actualizado_por=yo.id,actualizado_at=now() where singleton;
 elsif p_accion='peatonal_off' then
  update access_private.control_config set peatonal_habilitado=false,actualizado_por=yo.id,actualizado_at=now() where singleton;
  update access_private.commands set state='cancelled' where state='pending' and target='peatonal';
 else
  raise exception 'Acción no válida.';
 end if;
 return (select jsonb_build_object('ok',true,'mantenimiento',mantenimiento,'mantenimiento_motivo',mantenimiento_motivo,
   'peatonal_habilitado',peatonal_habilitado) from access_private.control_config where singleton);
end $function$;

revoke all on function public.control_digital_configurar(text,text) from public, anon;
grant execute on function public.control_digital_configurar(text,text) to authenticated;
