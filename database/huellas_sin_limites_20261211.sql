-- Lector de huellas SIN límites (pedido de Sistema Admin):
-- * Sin límite de capturas por hora (ni residentes).
-- * Sin límite de aperturas por hora ni espera de 3 s entre huellas.
-- * Sin tope de 15 personas sin cuenta por casa.
-- * Posiciones: toda la capacidad del R503 Pro (hasta 1499) en lugar de 200.
-- Se conservan las reglas de acceso (adeudo, control suspendido, mantenimiento, Modo Evento,
-- pausa del lector) y que el lector atienda una orden a la vez (es un solo aparato).

alter table public.solicitudes_huella drop constraint if exists solicitudes_huella_slot_check;
alter table public.solicitudes_huella add constraint solicitudes_huella_slot_check check (slot between 1 and 1499);
alter table access_private.huella_ordenes drop constraint if exists huella_ordenes_slot_check;
alter table access_private.huella_ordenes add constraint huella_ordenes_slot_check check (slot between 1 and 1499);

create or replace function public.huella_capturar(p_solicitud uuid)
 returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_uid uuid:=auth.uid(); s public.solicitudes_huella%rowtype; d access_private.device%rowtype;
 v_slot smallint; v_id uuid; v_max int;
begin
 if v_uid is null then raise exception 'Inicia sesión.' using errcode='42501'; end if;
 select * into s from public.solicitudes_huella where id=p_solicitud for update;
 if s.id is null or not access_private.huella_puede_operar(v_uid,s) then raise exception 'No autorizado para esta huella.' using errcode='42501'; end if;
 if s.estado not in ('pendiente_captura','error') then raise exception 'Esta huella ya está registrada o cancelada.'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('huella-ordenes'));
 perform access_private.huella_vencer_ordenes();
 select * into d from access_private.device where singleton;
 if d.singleton is null or d.last_seen is null or d.last_seen<=now()-interval '15 seconds' then
  raise exception 'El lector (ESP32) está desconectado. Intenta más tarde.'; end if;
 if exists(select 1 from access_private.huella_ordenes where estado in ('pendiente','en_curso')) then
  raise exception 'El lector está ocupado con otra orden. Espera unos segundos.'; end if;
 -- Toda la memoria que reporta el lector (R503 Pro: 1500 → posiciones 1 a 1499).
 v_max:=least(greatest(coalesce((select capacidad from access_private.huella_config where singleton)-1,200),1),1499);
 select g::smallint into v_slot from generate_series(1,v_max) g
  where not exists(select 1 from public.solicitudes_huella x where x.estado='registrada' and x.slot=g)
  order by g limit 1;
 if v_slot is null then raise exception 'El lector ya no tiene espacio para más huellas.'; end if;
 update public.solicitudes_huella set estado='pendiente_captura',slot=null,updated_at=now() where id=s.id;
 insert into access_private.huella_ordenes(accion,solicitud_id,slot,creado_por) values('registrar',s.id,v_slot,v_uid) returning id into v_id;
 return jsonb_build_object('ok',true,'orden',v_id);
end $function$;

create or replace function public.huella_acceso(p_token text, p_slot integer)
 returns jsonb language plpgsql security definer set search_path='' as $function$
declare d access_private.device%rowtype; s public.solicitudes_huella%rowtype; e jsonb; v_cmd uuid; v_motivo text; v_admin boolean;
 v_exp timestamptz:=now()+interval '12 seconds'; v_target text; per public.huella_personas%rowtype;
begin
 if not access_private.huella_token_ok(p_token) then raise exception 'Credencial de equipo inválida.'; end if;
 if p_slot is null or p_slot<1 or p_slot>1499 then return jsonb_build_object('ok',false,'mensaje','Posición inválida.'); end if;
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
 -- Sin límites de frecuencia: solo las reglas de acceso.
 v_motivo:=case
  when not coalesce((select habilitado from access_private.huella_config where singleton),false) then 'Aperturas con huella pausadas por la administración.'
  when v_target='porton_2hojas' and not v_admin then 'Abrir las 2 hojas es solo para Administración.'
  when v_target='peatonal' and not coalesce((select peatonal_habilitado from access_private.control_config where singleton),false) then 'Puerta peatonal: próximamente.'
  when coalesce((access_private.event_schedule()->>'active')::boolean,false) then 'Modo Evento activo.'
  when not d.enabled then 'Control digital pausado.'
  when not coalesce((e->>'allowed')::boolean,false) then coalesce(e->>'reason','Acceso no permitido.')
  when not v_admin and not d.residents_enabled then 'Equipo en pruebas de administración.'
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

create or replace function public.huella_persona_guardar(p_casa uuid, p_nombre text, p_nota text default null, p_id uuid default null)
 returns jsonb language plpgsql security definer set search_path='' as $function$
declare yo public.profiles%rowtype:=access_private.huella_admin_actual(); v_id uuid; v_nombre text:=btrim(coalesce(p_nombre,''));
 v_nota text:=nullif(btrim(coalesce(p_nota,'')),'');
begin
 if length(v_nombre)<2 or length(v_nombre)>80 then raise exception 'Escribe el nombre (2 a 80 caracteres).'; end if;
 if length(coalesce(v_nota,''))>120 then raise exception 'La nota es demasiado larga (máx. 120).'; end if;
 if not exists(select 1 from public.casas where id=p_casa and activo) then raise exception 'Selecciona una casa activa.'; end if;
 if p_id is null then
  insert into public.huella_personas(casa_id,nombre,nota,creado_por) values(p_casa,v_nombre,v_nota,yo.id) returning id into v_id;
 else
  update public.huella_personas set nombre=v_nombre,nota=v_nota,casa_id=p_casa,updated_at=now()
   where id=p_id and activo returning id into v_id;
  if v_id is null then raise exception 'Persona no encontrada.'; end if;
  update public.solicitudes_huella set casa_id=p_casa,updated_at=now() where persona_id=v_id;
 end if;
 return jsonb_build_object('ok',true,'id',v_id);
end $function$;
