-- Portón de 2 hojas: 4.º relevador del ESP32 (GPIO18, firmware V8).
-- * Administración y Sistema Admin eligen abrir 1 hoja (GPIO26) o 2 hojas (GPIO18).
-- * Los residentes siguen abriendo 1 hoja.
-- * El Camión de basura abre las 2 hojas al iniciar su ventana.

alter table access_private.commands drop constraint if exists commands_target_check;
alter table access_private.commands add constraint commands_target_check
  check (target in ('peatonal','porton','porton_2hojas'));

-- Validación común de destinos.
create or replace function access_private.request(p_target text)
 returns uuid language plpgsql security definer set search_path='' as $function$
declare e jsonb; d access_private.device%rowtype; result uuid;
begin
 if auth.uid() is null then raise exception 'Inicia sesión.'; end if;
 if p_target not in ('peatonal','porton','porton_2hojas') or p_target is null then raise exception 'Acceso no válido.'; end if;
 select * into d from access_private.device where singleton for update;
 if coalesce((access_private.event_schedule()->>'active')::boolean,false) then
  raise exception 'Modo Evento activo: el Control Digital está bloqueado hasta que finalice.';
 end if;
 e:=access_private.eligibility(auth.uid());
 if not (e->>'allowed')::boolean then raise exception '%',e->>'reason'; end if;
 if p_target='porton_2hojas' and not coalesce((e->>'admin')::boolean,false) then
  raise exception 'Abrir las 2 hojas es solo para Administración.' using errcode='42501';
 end if;
 if d.singleton is null or not d.enabled or d.last_seen is null or d.last_seen<=now()-interval '15 seconds' then raise exception 'ESP32 desconectado o pausado.'; end if;
 if not (e->>'admin')::boolean and not d.residents_enabled then raise exception 'Equipo en pruebas de administración.'; end if;
 if d.last_requested>now()-interval '3 seconds' then raise exception 'Espera unos segundos antes de otra orden.'; end if;
 if exists(select 1 from access_private.commands where actor_id=auth.uid() and created_at>now()-interval '5 seconds') then raise exception 'Espera cinco segundos entre órdenes.'; end if;
 update access_private.commands set state='expired' where state='pending' and expires_at<=now();
 if exists(select 1 from access_private.commands where state='pending') then raise exception 'Hay una orden pendiente. Espera su resultado.'; end if;
 insert into access_private.commands(actor_id,target) values(auth.uid(),p_target) returning id into result;
 update access_private.device set last_requested=now() where singleton;
 return result;
end $function$;

create or replace function public.digital_access_request(p_target text)
 returns uuid language plpgsql security definer set search_path='' as $function$
begin
 if p_target='peatonal' then
  if not coalesce((select peatonal_habilitado from access_private.control_config where singleton),false) then
   raise exception 'Puerta peatonal: próximamente.';
  end if;
 elsif p_target is distinct from 'porton' and p_target is distinct from 'porton_2hojas' then
  raise exception 'Acceso no válido.';
 end if;
 return access_private.request(p_target);
end $function$;

-- Al despachar: una orden de 2 hojas solo sale si su autor sigue siendo Administración.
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
    or (c.target='porton_2hojas' and not coalesce((e->>'admin')::boolean,false))
    or (c.target='peatonal' and not coalesce((select peatonal_habilitado from access_private.control_config where singleton),false)) then
   update access_private.commands set state='cancelled' where id=c.id;
   return jsonb_build_object('ok',true,'command',null);
 end if;
 update access_private.commands set state='dispatched',dispatched_at=now() where id=c.id;
 -- At-most-once delivery: no retries of a dispatched command.
 return jsonb_build_object('ok',true,'command',jsonb_build_object('id',c.id,'target',c.target,'expires',floor(extract(epoch from c.expires_at))::bigint));
end $function$;

-- El horario del Modo Evento indica cuántas hojas abrir en el pulso inicial:
-- 2 cuando hay ventana de Camión de basura; 1 en cualquier otro caso.
create or replace function access_private.event_schedule()
 returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_enabled boolean; v_device_enabled boolean; v_pause timestamptz;
 v_test timestamptz; v_until timestamptz; v_garbage timestamptz; v_parcel timestamptz;
begin
 select enabled,paused_until,test_until into v_enabled,v_pause,v_test
 from access_private.event_mode where singleton;
 select enabled into v_device_enabled from access_private.device where singleton;
 if not coalesce(v_device_enabled,false) or (v_pause is not null and v_pause>now()) then
  return jsonb_build_object('active',false,'until',null,'source','none','hojas',1);
 end if;
 if v_test is not null and v_test>now() and v_test<=now()+interval '12 seconds' then
  return jsonb_build_object('active',true,
   'until',floor(extract(epoch from v_test))::bigint,'source','test','hojas',1);
 end if;
 if not coalesce(v_enabled,false) then
  return jsonb_build_object('active',false,'until',null,'source','none','hojas',1);
 end if;
 select max((r.fecha+r.hora_fin) at time zone 'America/Mexico_City') into v_until
 from public.reservaciones r
 where r.estado='aprobada' and r.area='Portón'
   and r.fecha is not null and r.hora_inicio is not null and r.hora_fin is not null
   and r.hora_fin>r.hora_inicio and r.hora_fin-r.hora_inicio<=interval '8 hours'
   and now()>=((r.fecha+r.hora_inicio) at time zone 'America/Mexico_City')
   and now()<((r.fecha+r.hora_fin) at time zone 'America/Mexico_City');
 select ends_at into v_garbage from public.garbage_window
 where id=true and stopped_at is null and ends_at>now();
 -- Ventana independiente para paquetería: nunca supera tres minutos.
 select least(ends_at,started_at+interval '15 minutes') into v_parcel
 from public.parcel_window
 where id=true and stopped_at is null and started_at is not null
   and least(ends_at,started_at+interval '15 minutes')>now();
 if v_until is not null or v_garbage is not null or v_parcel is not null then
  return jsonb_build_object('active',true,
   'until',floor(extract(epoch from greatest(coalesce(v_until,'-infinity'::timestamptz),coalesce(v_garbage,'-infinity'::timestamptz),coalesce(v_parcel,'-infinity'::timestamptz))))::bigint,
   'source',case when v_until is not null then 'reservation' when v_garbage is not null then 'garbage' else 'parcel' end,
   'hojas',case when v_garbage is not null then 2 else 1 end);
 end if;
 return jsonb_build_object('active',false,'until',null,'source','none','hojas',1);
end $function$;
