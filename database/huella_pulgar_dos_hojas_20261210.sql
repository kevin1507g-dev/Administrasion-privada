-- Huella para abrir las 2 hojas del portón: PULGAR DERECHO, solo para cuentas de
-- Administración y Sistema Admin (requiere el 4.º relevador, firmware V8).

alter table public.solicitudes_huella drop constraint if exists solicitudes_huella_dedo_check;
alter table public.solicitudes_huella add constraint solicitudes_huella_dedo_check
  check (dedo in ('indice_derecho','indice_izquierdo','pulgar_derecho'));

-- Nadie fuera de Administración / Sistema Admin puede tener una solicitud de pulgar derecho
-- (ni residentes con su política de inserción, ni personas sin cuenta).
create or replace function access_private.huella_pulgar_solo_admin()
 returns trigger language plpgsql security definer set search_path='' as $function$
begin
 if new.dedo='pulgar_derecho' and not exists(
   select 1 from public.profiles p where p.id=new.residente_id and p.rol in ('admin','owner')) then
  raise exception 'El pulgar derecho (2 hojas) es solo para Administración y Sistema Admin.' using errcode='42501';
 end if;
 return new;
end $function$;
revoke all on function access_private.huella_pulgar_solo_admin() from public, anon, authenticated;
drop trigger if exists huella_pulgar_solo_admin on public.solicitudes_huella;
create trigger huella_pulgar_solo_admin before insert or update of dedo, residente_id, persona_id
  on public.solicitudes_huella for each row execute function access_private.huella_pulgar_solo_admin();

create or replace function public.huella_admin_registrar(p_residente uuid, p_dedo text)
 returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_uid uuid:=auth.uid(); yo public.profiles%rowtype; r public.profiles%rowtype; v_id uuid;
begin
 select * into yo from public.profiles where id=v_uid and rol in ('admin','owner') and activo is true and estado_registro='aprobado';
 if yo.id is null then raise exception 'No autorizado.' using errcode='42501'; end if;
 if p_dedo not in ('indice_derecho','indice_izquierdo','pulgar_derecho') then raise exception 'Dedo no válido.'; end if;
 select * into r from public.profiles where id=p_residente and activo is true and estado_registro='aprobado'
  and (rol in ('admin','owner') or (rol='residente' and casa_id is not null));
 if r.id is null then raise exception 'Selecciona una cuenta aprobada (residente con casa, Administración o Sistema Admin).'; end if;
 if p_dedo='pulgar_derecho' and r.rol not in ('admin','owner') then
  raise exception 'El pulgar derecho (2 hojas) es solo para Administración y Sistema Admin.' using errcode='42501'; end if;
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

-- Apertura: el pulgar derecho de una cuenta administrativa abre las 2 hojas.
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
 v_target:=case s.dedo when 'indice_izquierdo' then 'peatonal' when 'pulgar_derecho' then 'porton_2hojas' else 'porton' end;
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
  when v_target='porton_2hojas' and not v_admin then 'Abrir las 2 hojas es solo para Administración.'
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
  values(p_slot,s.id,s.residente_id,s.persona_id,s.casa_id,'abierto',
   case v_target when 'peatonal' then 'Puerta peatonal' when 'porton_2hojas' then 'Portón (2 hojas)' else 'Portón' end,v_cmd);
 return jsonb_build_object('ok',true,'abrir',true,
  'command',jsonb_build_object('id',v_cmd,'target',v_target,'expires',floor(extract(epoch from v_exp))::bigint));
end $function$;
