-- Historial de accesos del ESP32: identificar aperturas con huella.
-- Antes, las huellas de familiares sin cuenta (huella_personas) salían como
-- "Usuario no disponible · Cuenta" sin casa, y las huellas de residentes con
-- cuenta parecían aperturas desde la app. Ahora cada orden indica su método
-- (huella, app o repartidor), el lugar de la huella y el familiar con su casa.
create or replace function access_private.esp32_dashboard()
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
begin
  -- Solo los administradores pueden consultar el historial.
  if (select auth.uid()) is null or not exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and p.rol in ('admin','owner')
      and p.activo is distinct from false
  ) then
    raise exception 'Acceso exclusivo para administradores' using errcode = '42501';
  end if;

  return pg_catalog.jsonb_build_object(
    'server_time', pg_catalog.now(),

    'controller', (
      select pg_catalog.jsonb_build_object(
        'enabled', d.enabled,
        'residents_enabled', d.residents_enabled,
        'last_seen', d.last_seen,
        'updated_at', d.updated_at)
      from access_private.device d
      where d.singleton = true
    ),

    'ota_device', (
      select pg_catalog.jsonb_build_object(
        'device_id', d.device_id,
        'active', d.active,
        'version_code', d.last_version_code,
        'last_seen_at', d.last_seen_at)
      from public.esp32_ota_devices d
      where d.device_id = 'porton-principal'
    ),

    'releases', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'version_code', r.version_code,
        'version', r.version,
        'enabled', r.enabled,
        'created_at', r.created_at) order by r.version_code desc)
      from (
        select version_code, version, enabled, created_at
        from public.esp32_ota_releases
        order by version_code desc
        limit 5
      ) r
    ), '[]'::jsonb),

    -- Historial con nombre, casa, método de apertura y orden enviada.
    'commands', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(c) order by c.created_at desc)
      from (
        select
          cmd.target,
          cmd.state,
          cmd.created_at,
          cmd.dispatched_at,
          cmd.confirmed_at,
          coalesce(
            nullif(pg_catalog.btrim(p.nombre), ''),
            nullif(pg_catalog.btrim(hp.nombre), ''),
            'Usuario no disponible') as actor_name,
          coalesce(
            p.rol,
            case when hp.id is not null then 'familiar' end,
            case when cmd.delivery_id is not null then 'repartidor' end,
            'desconocido') as actor_role,
          nullif(pg_catalog.btrim(hp.nota), '') as actor_nota,
          coalesce(
            nullif(pg_catalog.btrim(h.numero), ''),
            nullif(pg_catalog.btrim(hh.numero), ''),
            nullif(pg_catalog.btrim(eh.numero), ''),
            nullif(pg_catalog.btrim(p.unidad), '')) as actor_house,
          case
            when he.id is not null then 'huella'
            when cmd.delivery_id is not null then 'repartidor'
            else 'app'
          end as metodo,
          he.slot as huella_slot
        from access_private.commands cmd
        left join public.profiles p on p.id = cmd.actor_id
        left join public.casas h on h.id = p.casa_id
        left join public.huella_personas hp on hp.id = cmd.persona_id
        left join public.casas hh on hh.id = hp.casa_id
        left join lateral (
          select e.id, e.slot, e.casa_id
          from access_private.huella_eventos e
          where e.command_id = cmd.id
          order by e.id desc
          limit 1
        ) he on true
        left join public.casas eh on eh.id = he.casa_id
        order by cmd.created_at desc
        limit 25
      ) c
    ), '[]'::jsonb)
  );
end;
$function$;

-- create or replace conserva los permisos existentes: public.esp32_admin_dashboard()
-- (security invoker) la llama, y la función valida rol admin/owner al inicio.
