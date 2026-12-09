-- Huellas también para Sistema Admin (owner) y Administración (admin).
-- * La casa es opcional para estas cuentas.
-- * Solo Sistema Admin registra huellas de cuentas administrativas; cada admin puede registrar la suya.
-- * Al abrir se usa la misma elegibilidad del Control digital: las cuentas administrativas activas no dependen
--   de adeudos ni de «habilitar para residentes»; Modo Evento y la pausa del lector aplican a todos.

alter table public.solicitudes_huella alter column casa_id drop not null;

create or replace function public.huella_admin_registrar(p_residente uuid, p_dedo text)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare v_uid uuid:=auth.uid(); yo public.profiles%rowtype; r public.profiles%rowtype; v_id uuid;
begin
 select * into yo from public.profiles where id=v_uid and rol in ('admin','owner') and activo is true and estado_registro='aprobado';
 if yo.id is null then raise exception 'No autorizado.' using errcode='42501'; end if;
 if p_dedo not in ('indice_izquierdo','pulgar_derecho') then raise exception 'Dedo no válido.'; end if;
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
end $fn$;
revoke all on function public.huella_admin_registrar(uuid,text) from public,anon,authenticated;
grant execute on function public.huella_admin_registrar(uuid,text) to authenticated;

-- Quién puede capturar/borrar: el titular residente; Sistema Admin cualquiera; Administración las de residentes y la propia.
create or replace function access_private.huella_puede_operar(p_uid uuid, s public.solicitudes_huella)
returns boolean language sql stable security definer set search_path='' as $fn$
 select exists(select 1 from public.profiles p where p.id=p_uid and p.activo is true and p.estado_registro='aprobado'
   and (p.rol='owner'
     or (p.rol='admin' and (p.id=s.residente_id or exists(select 1 from public.profiles t where t.id=s.residente_id and t.rol='residente')))
     or (p.rol='residente' and p.id=s.residente_id and p.casa_id=s.casa_id
         and exists(select 1 from public.casas c where c.id=p.casa_id and c.activo is true))));
$fn$;
revoke all on function access_private.huella_puede_operar(uuid,public.solicitudes_huella) from public,anon,authenticated;

create or replace function public.huella_acceso(p_token text, p_slot integer)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare d access_private.device%rowtype; s public.solicitudes_huella%rowtype; e jsonb; v_cmd uuid; v_motivo text; v_admin boolean;
 v_exp timestamptz:=now()+interval '12 seconds';
begin
 if not access_private.huella_token_ok(p_token) then raise exception 'Credencial de equipo inválida.'; end if;
 if p_slot is null or p_slot<1 or p_slot>200 then return jsonb_build_object('ok',false,'mensaje','Posición inválida.'); end if;
 select * into d from access_private.device where singleton for update;
 select * into s from public.solicitudes_huella where slot=p_slot and estado='registrada';
 if s.id is null then
  insert into access_private.huella_eventos(slot,resultado,motivo) values(p_slot,'desconocida','La posición no tiene una huella registrada en la plataforma.');
  return jsonb_build_object('ok',true,'abrir',false,'borrar',true,'motivo','Huella no registrada en la plataforma.');
 end if;
 e:=access_private.eligibility(s.residente_id);
 v_admin:=coalesce((e->>'admin')::boolean,false);
 v_motivo:=case
  when not coalesce((select habilitado from access_private.huella_config where singleton),false) then 'Aperturas con huella pausadas por la administración.'
  when coalesce((access_private.event_schedule()->>'active')::boolean,false) then 'Modo Evento activo.'
  when not d.enabled then 'Control digital pausado.'
  when not coalesce((e->>'allowed')::boolean,false) then coalesce(e->>'reason','Acceso no permitido.')
  when not v_admin and not d.residents_enabled then 'Equipo en pruebas de administración.'
  when d.last_requested>now()-interval '3 seconds' then 'Espera unos segundos.'
  when (select count(*) from access_private.huella_eventos where resultado='abierto' and creado_at>now()-interval '1 hour')>=60 then 'Límite de aperturas por hora alcanzado.'
 end;
 if v_motivo is not null then
  insert into access_private.huella_eventos(slot,solicitud_id,residente_id,casa_id,resultado,motivo) values(p_slot,s.id,s.residente_id,s.casa_id,'denegado',v_motivo);
  return jsonb_build_object('ok',true,'abrir',false,'motivo',v_motivo);
 end if;
 insert into access_private.commands(actor_id,target,state,expires_at,dispatched_at) values(s.residente_id,'porton','dispatched',v_exp,now()) returning id into v_cmd;
 update access_private.device set last_requested=now() where singleton;
 update public.solicitudes_huella set ultimo_uso_at=now() where id=s.id;
 insert into access_private.huella_eventos(slot,solicitud_id,residente_id,casa_id,resultado,command_id) values(p_slot,s.id,s.residente_id,s.casa_id,'abierto',v_cmd);
 return jsonb_build_object('ok',true,'abrir',true,
  'command',jsonb_build_object('id',v_cmd,'target','porton','expires',floor(extract(epoch from v_exp))::bigint));
end $fn$;
revoke all on function public.huella_acceso(text,integer) from public,anon,authenticated;
grant execute on function public.huella_acceso(text,integer) to anon,authenticated;

-- Panel: incluir el rol para mostrar «Sistema Admin» / «Administración» cuando no hay casa.
create or replace function public.huella_lector_estado()
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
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
    select e.creado_at,e.resultado,e.motivo,e.slot,p.nombre,p.rol,c2.numero casa
    from access_private.huella_eventos e left join public.profiles p on p.id=e.residente_id
    left join public.casas c2 on c2.id=e.casa_id order by e.creado_at desc limit 25) x),'[]'::jsonb));
end $fn$;
revoke all on function public.huella_lector_estado() from public,anon,authenticated;
grant execute on function public.huella_lector_estado() to authenticated;
