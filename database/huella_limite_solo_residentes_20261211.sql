-- El límite de 10 capturas por hora aplica solo a residentes (y ya no cuenta los borrados).
-- Administración y Sistema Admin registran a muchas personas seguidas y ya no se bloquean.
create or replace function public.huella_capturar(p_solicitud uuid)
 returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_uid uuid:=auth.uid(); s public.solicitudes_huella%rowtype; d access_private.device%rowtype;
 v_slot smallint; v_id uuid; v_admin boolean;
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
  raise exception 'El lector está ocupado con otra orden. Espera un minuto.'; end if;
 -- Administración y Sistema Admin registran a muchas personas seguidas: sin límite por hora.
 -- Los residentes: máximo 10 capturas por hora (los borrados no cuentan).
 v_admin:=exists(select 1 from public.profiles where id=v_uid and rol in ('admin','owner'));
 if not v_admin and (select count(*) from access_private.huella_ordenes
     where creado_por=v_uid and accion='registrar' and creado_at>now()-interval '1 hour')>=10 then
  raise exception 'Demasiados intentos. Espera una hora.'; end if;
 select g::smallint into v_slot from generate_series(1,200) g
  where not exists(select 1 from public.solicitudes_huella x where x.estado='registrada' and x.slot=g)
  order by g limit 1;
 if v_slot is null then raise exception 'El lector ya no tiene espacio para más huellas.'; end if;
 update public.solicitudes_huella set estado='pendiente_captura',slot=null,updated_at=now() where id=s.id;
 insert into access_private.huella_ordenes(accion,solicitud_id,slot,creado_por) values('registrar',s.id,v_slot,v_uid) returning id into v_id;
 return jsonb_build_object('ok',true,'orden',v_id);
end $function$;
