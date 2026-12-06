-- Portero Virtual: el residente abre el portón desde la llamada (Paquetería / Modo Evento).
-- Menú: 1 = abrir (pide confirmar con 9) · 2 = rechazar.
-- Se aplican las mismas reglas que parcel_window_manage('start') más las restricciones de la casa
-- (control suspendido, adeudo de 10 días sin prórroga) y el modo «Fuera de servicio» del QR.
-- No simula auth.uid(): la ventana se registra sin usuario y con origen 'interfon' + casa.

alter table access_private.interfon_portero_llamadas
 add column if not exists apertura_solicitada_at timestamptz;
alter table access_private.interfon_portero_llamadas drop constraint if exists interfon_portero_llamadas_estado_check;
alter table access_private.interfon_portero_llamadas add constraint interfon_portero_llamadas_estado_check
 check (estado in ('llamando_principal','llamando_respaldo','entregado','confirmado','rechazado',
  'abierto','apertura_fallida','sin_respuesta','error','fuera_servicio'));

alter table public.parcel_window_audit add column if not exists origen text;
alter table public.parcel_window_audit add column if not exists casa_id uuid references public.casas(id);
alter table public.parcel_window_audit drop constraint if exists parcel_window_audit_origen_check;
alter table public.parcel_window_audit add constraint parcel_window_audit_origen_check
 check (origen is null or origen in ('interfon'));

-- Restricciones de acceso de la casa (mismas que access_private.eligibility para residentes).
create or replace function access_private.interfon_casa_bloqueo(p_casa uuid)
returns text language plpgsql stable security definer set search_path='' as $fn$
declare today date := (now() at time zone 'America/Mexico_City')::date; v_numero text;
begin
 select numero into v_numero from public.casas where id=p_casa and activo;
 if v_numero is null then return 'casa_no_disponible'; end if;
 if exists (
  select 1 from public.controles_residenciales cr
  where cr.estado='suspendido' and (
   cr.casa_id=p_casa
   or (cr.casa_id is null and cr.residente_id is not null and exists (
     select 1 from public.profiles p2 where p2.id=cr.residente_id and p2.casa_id=p_casa))
   or (cr.casa_id is null and cr.residente_id is null and cr.unidad=v_numero))
 ) then return 'control_suspendido'; end if;
 if not exists (
  select 1 from public.prorrogas_mora_controles g
  where g.casa_id=p_casa and g.revocado_en is null and g.vigente_hasta>now()
 ) and exists (
  select 1 from public.cuotas q
  where coalesce(q.casa_id,(select pr.casa_id from public.profiles pr where pr.id=q.residente_id))=p_casa
   and coalesce(q.archivada,false)=false
   and q.vencimiento<=today-10
   and q.monto-coalesce((select sum(pg.monto) from public.pagos pg where pg.cuota_id=q.id),0)>0.009
 ) then return 'adeudo'; end if;
 return null;
end $fn$;
revoke all on function access_private.interfon_casa_bloqueo(uuid) from public,anon,authenticated;

-- Tecla del menú principal: 1 = pedir apertura (requiere confirmar con 9), 2 = rechazar.
create or replace function public.interfon_portero_llamada_tecla(p_id uuid, p_sid text, p_digito text)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare v access_private.interfon_portero_llamadas%rowtype;
begin
 if p_sid is null or p_sid !~ '^CA[0-9a-fA-F]{32}$' then return jsonb_build_object('respuesta','invalida'); end if;
 select * into v from access_private.interfon_portero_llamadas where id=p_id for update;
 if v.id is null then return jsonb_build_object('respuesta','invalida'); end if;
 if v.call_sid is not null and v.call_sid<>p_sid then return jsonb_build_object('respuesta','invalida'); end if;
 if v.estado in ('rechazado','abierto','apertura_fallida') then return jsonb_build_object('respuesta',v.estado); end if;
 if v.estado not like 'llamando%' then return jsonb_build_object('respuesta','invalida'); end if;
 if p_digito='1' then
  update access_private.interfon_portero_llamadas set apertura_solicitada_at=now(),
   call_sid=coalesce(call_sid,p_sid),actualizado_at=now() where id=v.id;
  return jsonb_build_object('respuesta','confirmar_apertura','minutos',
   coalesce((select parcel_minutes from public.access_window_durations where singleton=true),3));
 elsif p_digito='2' then
  update access_private.interfon_portero_llamadas set estado='rechazado',call_sid=coalesce(call_sid,p_sid),
   apertura_solicitada_at=null,mensaje=null,actualizado_at=now() where id=v.id;
  update access_private.interfon_llamadas_historial set estado='rechazada' where id=v.historial_id;
  return jsonb_build_object('respuesta','rechazado');
 end if;
 return jsonb_build_object('respuesta','otra');
end $fn$;
revoke all on function public.interfon_portero_llamada_tecla(uuid,text,text) from public,anon,authenticated;
grant execute on function public.interfon_portero_llamada_tecla(uuid,text,text) to service_role;

-- Confirmación (9) de la apertura pedida con la tecla 1 en los últimos 60 s, en la misma llamada.
create or replace function public.interfon_portero_llamada_abrir(p_id uuid, p_sid text, p_digito text)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare v access_private.interfon_portero_llamadas%rowtype; w public.parcel_window%rowtype;
 v_motivo text; v_ready boolean; v_min int;
begin
 if p_sid is null or p_sid !~ '^CA[0-9a-fA-F]{32}$' then return jsonb_build_object('respuesta','invalida'); end if;
 perform pg_advisory_xact_lock(7770123456::bigint);
 select * into v from access_private.interfon_portero_llamadas where id=p_id for update;
 if v.id is null or v.call_sid is distinct from p_sid then return jsonb_build_object('respuesta','invalida'); end if;
 if v.estado in ('rechazado','abierto','apertura_fallida') then return jsonb_build_object('respuesta',v.estado); end if;
 if v.estado not like 'llamando%' or v.apertura_solicitada_at is null
  or v.apertura_solicitada_at<now()-interval '60 seconds' then
  update access_private.interfon_portero_llamadas set apertura_solicitada_at=null where id=v.id;
  return jsonb_build_object('respuesta','cancelada');
 end if;
 if p_digito is distinct from '9' then
  update access_private.interfon_portero_llamadas set apertura_solicitada_at=null,actualizado_at=now() where id=v.id;
  return jsonb_build_object('respuesta','cancelada');
 end if;

 v_min:=coalesce((select parcel_minutes from public.access_window_durations where singleton=true),3);
 v_motivo:=case when not access_private.portero_servicio_activo() then 'fuera_servicio'
  else access_private.interfon_casa_bloqueo(v.casa_id) end;
 if v_motivo is null then
  select coalesce(e.enabled,false) and coalesce(d.enabled,false) and d.last_seen>now()-interval '15 seconds'
   and (e.paused_until is null or e.paused_until<=now()) into v_ready
  from access_private.event_mode e cross join access_private.device d where e.singleton and d.singleton;
  select * into w from public.parcel_window where id=true for update;
  v_motivo:=case
   when not coalesce(v_ready,false) then 'equipo_no_disponible'
   when w.id is null then 'equipo_no_disponible'
   when w.ends_at>now() and w.stopped_at is null then 'ya_abierto'
   when w.started_at>now()-interval '30 seconds' then 'espera'
   when exists(select 1 from public.garbage_window g where g.id=true and g.ends_at>now() and g.stopped_at is null) then 'basura'
   when exists(select 1 from access_private.event_mode e where e.singleton and e.test_until>now()) then 'mantenimiento'
   when exists(select 1 from public.reservaciones r where r.estado='aprobada' and r.area='Portón'
     and r.hora_fin>r.hora_inicio and r.hora_fin-r.hora_inicio<=interval '8 hours'
     and now()<((r.fecha+r.hora_fin) at time zone 'America/Mexico_City')
     and now()+make_interval(mins=>v_min)>((r.fecha+r.hora_inicio) at time zone 'America/Mexico_City')) then 'reservacion'
   else null end;
 end if;
 if v_motivo='ya_abierto' then
  -- El portón ya está en ventana de Paquetería: el visitante puede pasar sin abrir otra.
  update access_private.interfon_portero_llamadas set estado='abierto',apertura_solicitada_at=null,mensaje=null,actualizado_at=now() where id=v.id;
  update access_private.interfon_llamadas_historial set estado='contestada' where id=v.historial_id;
  return jsonb_build_object('respuesta','abierto','minutos',greatest(1,ceil(extract(epoch from (w.ends_at-now()))/60))::int);
 end if;
 if v_motivo is not null then
  update access_private.interfon_portero_llamadas set estado='apertura_fallida',apertura_solicitada_at=null,mensaje=null,actualizado_at=now() where id=v.id;
  update access_private.interfon_llamadas_historial set estado='contestada' where id=v.historial_id;
  return jsonb_build_object('respuesta','no_abrio','motivo',v_motivo);
 end if;

 update public.parcel_window set started_at=now(),ends_at=now()+make_interval(mins=>v_min),
  started_by=null,stopped_at=null,stopped_by=null where id=true;
 insert into public.parcel_window_audit(actor_id,action,ends_at,origen,casa_id)
 select null,'start',ends_at,'interfon',v.casa_id from public.parcel_window where id=true;
 update access_private.interfon_portero_llamadas set estado='abierto',apertura_solicitada_at=null,mensaje=null,actualizado_at=now() where id=v.id;
 update access_private.interfon_llamadas_historial set estado='contestada' where id=v.historial_id;
 return jsonb_build_object('respuesta','abierto','minutos',v_min);
end $fn$;
revoke all on function public.interfon_portero_llamada_abrir(uuid,text,text) from public,anon,authenticated;
grant execute on function public.interfon_portero_llamada_abrir(uuid,text,text) to service_role;

-- Fin de llamada: conservar abierto/rechazado/fallida y solo guardar la duración.
create or replace function public.interfon_portero_llamada_resultado(p_id uuid, p_sid text, p_status text, p_duracion int)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare v access_private.interfon_portero_llamadas%rowtype; v_numero text; v_final text;
begin
 select * into v from access_private.interfon_portero_llamadas where id=p_id for update;
 if v.id is not null and v.estado in ('confirmado','rechazado','abierto','apertura_fallida') and p_sid is not null and p_sid=v.call_sid then
  update access_private.interfon_portero_llamadas set duracion_segundos=greatest(coalesce(p_duracion,0),0),actualizado_at=now() where id=v.id;
  update access_private.interfon_llamadas_historial set duracion_segundos=greatest(coalesce(p_duracion,0),0) where id=v.historial_id;
  return jsonb_build_object('accion','fin','estado',v.estado);
 end if;
 if v.id is null or v.estado not like 'llamando%' then return jsonb_build_object('accion','fin'); end if;
 if (p_sid is null and v.call_sid is not null) or (p_sid is not null and v.call_sid is not null and p_sid<>v.call_sid) then
  return jsonb_build_object('accion','ignorar'); end if;
 if p_status='completed' then
  update access_private.interfon_portero_llamadas set estado='entregado',mensaje=null,apertura_solicitada_at=null,
   duracion_segundos=greatest(coalesce(p_duracion,0),0),actualizado_at=now() where id=v.id;
  update access_private.interfon_llamadas_historial set estado='contestada',duracion_segundos=greatest(coalesce(p_duracion,0),0)
   where id=v.historial_id;
  return jsonb_build_object('accion','fin','estado','entregado');
 end if;
 if p_status not in ('busy','no-answer','failed','canceled') then return jsonb_build_object('accion','ignorar'); end if;
 if v.intento<coalesce(array_length(v.telefonos,1),0) and access_private.portero_servicio_activo() then
  v_numero:=access_private.interfon_portero_numero(v.telefonos,v.intento+1);
  if v_numero is not null then
   update access_private.interfon_portero_llamadas set intento=v.intento+1,call_sid=null,apertura_solicitada_at=null,
    estado='llamando_respaldo',actualizado_at=now() where id=v.id;
   return jsonb_build_object('accion','llamar','numero',v_numero,'intento',v.intento+1,
    'espera',v.espera,'mensaje',v.mensaje);
  end if;
 end if;
 v_final:=case when not access_private.portero_servicio_activo() then 'fuera_servicio'
  when p_status='failed' and v.intento=coalesce(array_length(v.telefonos,1),0) and v.call_sid is null then 'error'
  else 'sin_respuesta' end;
 update access_private.interfon_portero_llamadas set estado=v_final,mensaje=null,apertura_solicitada_at=null,actualizado_at=now() where id=v.id;
 update access_private.interfon_llamadas_historial set estado=case when v_final='error' then 'error' else 'sin_respuesta' end
  where id=v.historial_id;
 return jsonb_build_object('accion','fin','estado',v_final);
end $fn$;
revoke all on function public.interfon_portero_llamada_resultado(uuid,text,text,int) from public,anon,authenticated;
grant execute on function public.interfon_portero_llamada_resultado(uuid,text,text,int) to service_role;

-- Historial de Paquetería: identificar aperturas desde la llamada del Portero Virtual.
create or replace function public.parcel_window_history(p_limit integer default 50)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare actor public.profiles%rowtype; result jsonb;
begin
 select * into actor from public.profiles where id=auth.uid();
 if actor.id is null or actor.rol <> 'owner' or actor.activo is not true
   or coalesce(actor.estado_registro,'aprobado') <> 'aprobado' then
  raise exception 'Solo Sistema Admin puede consultar el historial de Paquetería.' using errcode='42501';
 end if;
 select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
   'id',a.id,'action',a.action,'performed_at',a.event_at,
   'actor',coalesce(nullif(p.nombre,''),case when a.origen='interfon' then 'Teléfono de la casa (Portero Virtual)' end,'Cuenta no disponible'),
   'role',coalesce(p.rol,case when a.origen='interfon' then 'interfon' end,''),
   'house',coalesce(c.numero,ac.numero,p.unidad,'—'),
   'ends_at',a.ends_at) order by a.event_at desc,a.id desc),'[]'::jsonb) into result
 from (select id,actor_id,action,event_at,ends_at,origen,casa_id from public.parcel_window_audit
   order by event_at desc,id desc limit greatest(1,least(coalesce(p_limit,50),100))) a
 left join public.profiles p on p.id=a.actor_id
 left join public.casas c on c.id=p.casa_id
 left join public.casas ac on ac.id=a.casa_id;
 return result;
end $fn$;
