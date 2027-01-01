-- Stub mínimo de Supabase para probar database/solicitar_acceso_de_nuevo_20270101.sql en un PostgreSQL local.
do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
end $$;
create schema auth;
grant usage on schema auth to anon, authenticated;
grant usage on schema public to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb, deleted_at timestamptz);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create table public.casas (id uuid default gen_random_uuid() primary key, numero text not null unique, activo boolean default true not null);
create table public.profiles (id uuid primary key references auth.users(id) on delete cascade, nombre text not null,
  rol text not null check (rol = any (array['owner','admin','residente','guardia'])), unidad text, activo boolean default true not null,
  estado_registro text default 'aprobado' not null, casa_id uuid references public.casas(id), email text);
