-- Coral personal: escaneo de la estructura de la plataforma, sin columnas ni tablas sensibles.
-- Las tablas nuevas aparecen solas; solo service_role puede ejecutarla.
create function public.coral_esquema() returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_object_agg(t.tabla,t.columnas),'{}'::jsonb) from (
  select c.table_name::text as tabla,jsonb_agg(c.column_name::text order by c.ordinal_position) as columnas
  from information_schema.columns c
  join information_schema.tables x on x.table_schema=c.table_schema and x.table_name=c.table_name and x.table_type='BASE TABLE'
  where c.table_schema='public'
   and c.table_name !~ '^(coral_|ia_(mensajes|conversaciones|operaciones|preferencias)|bety_|push_|login_|resident_signup|esp32_ota|interfon_webrtc|portero_identidad|portero_fotos|proveedores_consultas|contacto_residente_mensajes)'
   and c.column_name !~* '(hash|token|secret|clave|contrase|password|codigo|auth_key|p256|endpoint|fingerprint|rate_key|ruta|path|public_key|numero_cuenta|terminacion|texto_ocr|detectado|_uuid$|sha256|ine_|rostro)'
  group by c.table_name) t
$$;
revoke all on function public.coral_esquema() from public,anon,authenticated;
grant execute on function public.coral_esquema() to service_role;
