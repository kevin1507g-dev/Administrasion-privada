-- Camión de basura: también queda deshabilitado para residentes durante el mantenimiento del Control digital.
create or replace function public.garbage_window_status()
 returns jsonb language plpgsql security definer set search_path='' as $function$
declare p public.profiles%rowtype; w public.garbage_window%rowtype; permitted boolean; ready boolean; reason text; temporary_locked boolean;
 mantenimiento boolean;
begin
 select * into p from public.profiles where id=auth.uid();
 -- El bloqueo de controles de la casa también impide recolección a residentes.
 temporary_locked:=p.rol='residente' and coalesce((access_private.eligibility(auth.uid())->>'temporary_locked')::boolean,false);
 -- En mantenimiento solo Administración y Sistema Admin pueden usar la ventana.
 mantenimiento:=p.rol='residente' and coalesce((select c.mantenimiento from access_private.control_config c where c.singleton),false);
 permitted:=p.id is not null and p.activo is true
  and coalesce(p.estado_registro,'aprobado')='aprobado'
  and p.rol in ('admin','owner','residente')
  and (p.rol IN ('admin','owner') or (p.casa_id is not null and exists(select 1 from public.casas c where c.id=p.casa_id and c.activo)))
  and not coalesce(temporary_locked,false)
  and not coalesce(mantenimiento,false);
 select * into w from public.garbage_window where id=true;
 select coalesce(e.enabled,false) and coalesce(d.enabled,false) and d.last_seen>now()-interval '15 seconds' and (e.paused_until is null or e.paused_until<=now()) into ready from access_private.event_mode e cross join access_private.device d where e.singleton and d.singleton;
 reason:=case when coalesce(temporary_locked,false) then 'Bloqueo temporal de controles de tu casa. Contacta a administración.'
  when coalesce(mantenimiento,false) then '🛠️ Control digital en mantenimiento. Camión de basura deshabilitado.'
  when not permitted then 'Cuenta sin autorización.' when not coalesce(ready,false) then 'Modo Evento físico no habilitado o ESP32 sin conexión. Contacta a administración.' else 'Sin ventana activa.' end;
 return jsonb_build_object('allowed',permitted,
 'active',coalesce(w.ends_at>now() and w.stopped_at is null,false),'hardware_ready',coalesce(ready,false),
 'until',case when w.ends_at>now() and w.stopped_at is null then w.ends_at else null end,
 'reason',reason,'mantenimiento',coalesce(mantenimiento,false),
 'duration_seconds',(select garbage_minutes*60 from public.access_window_durations where singleton=true));
end $function$;
