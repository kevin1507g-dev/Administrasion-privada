-- Los residentes ya no solicitan ni capturan huellas: el registro lo hace Administración / Sistema Admin
-- en persona (huella_admin_registrar). El residente solo consulta sus huellas y puede borrar la suya.

-- 1) Sin INSERT directo en solicitudes_huella (las altas van por RPC security definer).
drop policy if exists huella_insert_solo_residente_su_casa on public.solicitudes_huella;
revoke insert on public.solicitudes_huella from authenticated, anon;

-- 2) Eliminar solicitudes pendientes: solo Sistema Admin.
drop policy if exists huella_delete_pendiente_titular_o_admin on public.solicitudes_huella;
create policy huella_delete_pendiente_owner on public.solicitudes_huella for delete to authenticated
 using (estado='pendiente_captura' and (select public.current_user_role())='owner');

-- 3) Capturar en el lector: solo Administración / Sistema Admin.
create or replace function public.huella_capturar(p_solicitud uuid)
 returns jsonb language plpgsql security definer set search_path to '' as $function$
declare v_uid uuid:=auth.uid(); s public.solicitudes_huella%rowtype; d access_private.device%rowtype;
 v_slot smallint; v_id uuid; v_max int;
begin
 if v_uid is null then raise exception 'Inicia sesión.' using errcode='42501'; end if;
 if not exists(select 1 from public.profiles p where p.id=v_uid and p.rol in ('admin','owner')
   and p.activo is true and p.estado_registro='aprobado') then
  raise exception 'El registro de huellas lo hace la administración en persona.' using errcode='42501'; end if;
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
 v_max:=least(greatest(coalesce((select capacidad from access_private.huella_config where singleton)-1,200),1),1499);
 select g::smallint into v_slot from generate_series(1,v_max) g
  where not exists(select 1 from public.solicitudes_huella x where x.estado='registrada' and x.slot=g)
  order by g limit 1;
 if v_slot is null then raise exception 'El lector ya no tiene espacio para más huellas.'; end if;
 update public.solicitudes_huella set estado='pendiente_captura',slot=null,updated_at=now() where id=s.id;
 insert into access_private.huella_ordenes(accion,solicitud_id,slot,creado_por) values('registrar',s.id,v_slot,v_uid) returning id into v_id;
 return jsonb_build_object('ok',true,'orden',v_id);
end $function$;
