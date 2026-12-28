-- Foto de perfil.
-- Cada quien sube o cambia la suya. La ven la propia persona, Administración y Sistema Admin.
-- Sistema Admin puede quitar cualquier foto. El bucket es privado: se lee con enlaces firmados.

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('avatares','avatares',false,1048576,array['image/jpeg','image/png','image/webp'])
on conflict(id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;

alter table public.profiles add column if not exists foto_path text;
alter table public.profiles drop constraint if exists profiles_foto_path_check;
alter table public.profiles add constraint profiles_foto_path_check
 check (foto_path is null or foto_path ~ ('^'||id::text||'/[0-9a-f-]{36}[.](jpg|png|webp)$'));

-- Archivo: <uid>/<uuid>.jpg|png|webp, solo en su propia carpeta.
drop policy if exists "avatar subir propio" on storage.objects;
create policy "avatar subir propio" on storage.objects for insert to authenticated
 with check (bucket_id='avatares' and (select public.is_approved_user())
  and name ~ ('^'||(select auth.uid())::text||'/[0-9a-f-]{36}[.](jpg|png|webp)$'));

drop policy if exists "avatar ver" on storage.objects;
create policy "avatar ver" on storage.objects for select to authenticated
 using (bucket_id='avatares' and (select public.is_approved_user())
  and ((storage.foldername(name))[1]=(select auth.uid())::text
   or (select public.current_user_role()) in ('admin','owner')));

drop policy if exists "avatar borrar" on storage.objects;
create policy "avatar borrar" on storage.objects for delete to authenticated
 using (bucket_id='avatares'
  and ((storage.foldername(name))[1]=(select auth.uid())::text
   or (select public.current_user_role())='owner'));

-- Guardar la foto propia (después de subir el archivo).
create or replace function public.perfil_foto_guardar(p_path text)
 returns text language plpgsql volatile security definer set search_path='' as $function$
declare v_prev text;
begin
 if auth.uid() is null or not public.is_approved_user() then raise exception 'Inicia sesión con una cuenta aprobada.'; end if;
 if p_path is null or p_path !~ ('^'||auth.uid()::text||'/[0-9a-f-]{36}[.](jpg|png|webp)$') then raise exception 'Foto no válida.'; end if;
 if not exists(select 1 from storage.objects where bucket_id='avatares' and name=p_path) then raise exception 'Primero sube la foto.'; end if;
 select foto_path into v_prev from public.profiles where id=auth.uid();
 perform set_config('app.foto_perfil','1',true);
 update public.profiles set foto_path=p_path where id=auth.uid();
 perform set_config('app.foto_perfil','',true);
 return v_prev; -- la app borra el archivo anterior
end $function$;

-- Quitar la foto: la propia, o la de cualquiera si es Sistema Admin.
create or replace function public.perfil_foto_quitar(p_usuario uuid default null)
 returns text language plpgsql volatile security definer set search_path='' as $function$
declare v_id uuid:=coalesce(p_usuario,auth.uid()); v_prev text;
begin
 if auth.uid() is null then raise exception 'Inicia sesión.'; end if;
 if v_id<>auth.uid() and not exists(select 1 from public.profiles where id=auth.uid() and rol='owner' and activo is true) then
  raise exception 'Solo Sistema Admin puede quitar la foto de otra persona.' using errcode='42501';
 end if;
 select foto_path into v_prev from public.profiles where id=v_id;
 perform set_config('app.foto_perfil','1',true);
 update public.profiles set foto_path=null where id=v_id;
 perform set_config('app.foto_perfil','',true);
 return v_prev;
end $function$;

revoke all on function public.perfil_foto_guardar(text), public.perfil_foto_quitar(uuid) from public, anon;
grant execute on function public.perfil_foto_guardar(text), public.perfil_foto_quitar(uuid) to authenticated;

-- foto_path solo cambia por estas funciones (el permiso de UPDATE de la tabla no alcanza).
create or replace function access_private.proteger_foto_path()
 returns trigger language plpgsql set search_path='' as $function$
begin
 if new.foto_path is distinct from old.foto_path and coalesce(current_setting('app.foto_perfil',true),'')<>'1' then
  raise exception 'La foto de perfil se cambia desde «Mi foto».' using errcode='42501';
 end if;
 return new;
end $function$;
drop trigger if exists zz_proteger_foto_path on public.profiles;
create trigger zz_proteger_foto_path before update of foto_path on public.profiles
 for each row execute function access_private.proteger_foto_path();
