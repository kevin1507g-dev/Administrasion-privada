-- Publicación de firmware OTA desde la plataforma (solo Sistema Admin).
-- El ESP32 ya consulta esp32-ota-check cada 10 minutos; aquí solo se agrega
-- la forma segura de subir el .bin y registrar la versión.

-- ¿La sesión actual es Sistema Admin activo y aprobado?
create or replace function public.esp32_ota_es_owner()
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.rol='owner'
   and p.activo is true and coalesce(p.estado_registro,'aprobado')='aprobado');
$$;
revoke all on function public.esp32_ota_es_owner() from public, anon;
grant execute on function public.esp32_ota_es_owner() to authenticated;

-- ¿El binario NO está registrado como versión? (definer: la tabla tiene RLS sin políticas)
create or replace function public.esp32_ota_objeto_libre(p_name text)
returns boolean language sql stable security definer set search_path='' as $$
 select not exists(select 1 from public.esp32_ota_releases r where r.object_path=p_name);
$$;
revoke all on function public.esp32_ota_objeto_libre(text) from public, anon;
grant execute on function public.esp32_ota_objeto_libre(text) to authenticated;

-- Storage: Sistema Admin puede subir binarios nuevos con nombre controlado
-- (nunca sobrescribir) y borrar los que no estén registrados como versión.
drop policy if exists "esp32 ota owner upload" on storage.objects;
create policy "esp32 ota owner upload" on storage.objects for insert to authenticated
 with check (bucket_id='esp32-ota' and name ~ '^panel/v[0-9]{1,6}-[0-9a-f]{12}[.]bin$'
   and (select public.esp32_ota_es_owner()));

drop policy if exists "esp32 ota owner read" on storage.objects;
create policy "esp32 ota owner read" on storage.objects for select to authenticated
 using (bucket_id='esp32-ota' and name like 'panel/%' and (select public.esp32_ota_es_owner()));

drop policy if exists "esp32 ota owner delete" on storage.objects;
create policy "esp32 ota owner delete" on storage.objects for delete to authenticated
 using (bucket_id='esp32-ota' and name like 'panel/%' and (select public.esp32_ota_es_owner())
   and (select public.esp32_ota_objeto_libre(storage.objects.name)));

-- Listado completo para el panel (Sistema Admin).
create or replace function public.esp32_ota_listar()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not public.esp32_ota_es_owner() then
  raise exception 'Solo Sistema Admin puede administrar las actualizaciones OTA.' using errcode='42501'; end if;
 return jsonb_build_object(
  'server_time',now(),
  'device',(select jsonb_build_object('device_id',d.device_id,'active',d.active,
      'version_code',d.last_version_code,'last_seen_at',d.last_seen_at)
    from public.esp32_ota_devices d where d.device_id='porton-principal'),
  'releases',coalesce((select jsonb_agg(jsonb_build_object('version_code',r.version_code,'version',r.version,
      'enabled',r.enabled,'size_bytes',r.size_bytes,'sha256',r.sha256,'created_at',r.created_at)
      order by r.version_code desc) from public.esp32_ota_releases r),'[]'::jsonb));
end $$;

-- Registra y publica un binario ya subido a panel/.
create or replace function public.esp32_ota_publicar(p_version text, p_version_code integer,
  p_object_path text, p_sha256 text, p_size_bytes integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_obj_size bigint; v_max int; v_actual int;
begin
 if not public.esp32_ota_es_owner() then
  raise exception 'Solo Sistema Admin puede publicar firmware.' using errcode='42501'; end if;
 p_version:=btrim(coalesce(p_version,''));
 p_sha256:=lower(btrim(coalesce(p_sha256,'')));
 if p_version !~ '^[0-9A-Za-z][0-9A-Za-z._-]{0,63}$' then raise exception 'Nombre de versión no válido.'; end if;
 if p_sha256 !~ '^[0-9a-f]{64}$' then raise exception 'SHA-256 no válido.'; end if;
 if p_version_code is null or p_version_code<2 or p_version_code>999999 then
  raise exception 'Número de versión no válido.'; end if;
 if p_object_path is distinct from ('panel/v'||p_version_code||'-'||left(p_sha256,12)||'.bin') then
  raise exception 'La ruta del archivo no coincide con la versión.'; end if;

 perform pg_advisory_xact_lock(hashtext('esp32_ota_publicar'));
 select coalesce(max(version_code),0) into v_max from public.esp32_ota_releases;
 select coalesce(last_version_code,0) into v_actual from public.esp32_ota_devices where device_id='porton-principal';
 if p_version_code<=greatest(v_max,coalesce(v_actual,0)) then
  raise exception 'El número de versión debe ser mayor que %. Cambia FW_CODE en el firmware y vuelve a exportar.',
   greatest(v_max,coalesce(v_actual,0)); end if;

 select (o.metadata->>'size')::bigint into v_obj_size from storage.objects o
  where o.bucket_id='esp32-ota' and o.name=p_object_path;
 if v_obj_size is null then raise exception 'No se encontró el archivo subido.'; end if;
 if v_obj_size<>p_size_bytes or v_obj_size<4096 or v_obj_size>4194304 then
  raise exception 'El tamaño del archivo no coincide (máx. 4 MB).'; end if;

 -- Solo una versión publicada a la vez.
 update public.esp32_ota_releases set enabled=false where enabled;
 insert into public.esp32_ota_releases(version_code,version,object_path,sha256,size_bytes,enabled)
 values(p_version_code,p_version,p_object_path,p_sha256,v_obj_size::int,true);
 return jsonb_build_object('ok',true,'version_code',p_version_code,'version',p_version);
end $$;

-- Pausar / reanudar una versión (al reanudar se pausan las demás).
create or replace function public.esp32_ota_activar(p_version_code integer, p_enabled boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not public.esp32_ota_es_owner() then
  raise exception 'Solo Sistema Admin puede administrar las actualizaciones OTA.' using errcode='42501'; end if;
 if not exists(select 1 from public.esp32_ota_releases where version_code=p_version_code) then
  raise exception 'Versión no encontrada.'; end if;
 if p_enabled then update public.esp32_ota_releases set enabled=false where enabled and version_code<>p_version_code; end if;
 update public.esp32_ota_releases set enabled=coalesce(p_enabled,false) where version_code=p_version_code;
 return jsonb_build_object('ok',true,'version_code',p_version_code,'enabled',coalesce(p_enabled,false));
end $$;

revoke all on function public.esp32_ota_listar() from public, anon;
revoke all on function public.esp32_ota_publicar(text,integer,text,text,integer) from public, anon;
revoke all on function public.esp32_ota_activar(integer,boolean) from public, anon;
grant execute on function public.esp32_ota_listar() to authenticated;
grant execute on function public.esp32_ota_publicar(text,integer,text,text,integer) to authenticated;
grant execute on function public.esp32_ota_activar(integer,boolean) to authenticated;
