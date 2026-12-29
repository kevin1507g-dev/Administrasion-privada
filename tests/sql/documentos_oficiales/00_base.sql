-- Stub mínimo de Supabase (roles, auth.uid, profiles) para probar database/documentos_oficiales_20261229.sql
-- en un PostgreSQL local. Incluye los privilegios por omisión de Supabase (anon y authenticated reciben
-- EXECUTE en funciones nuevas de public), para comprobar que la migración los quita donde debe.
do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
end $$;
create schema auth; create schema access_private;
grant usage on schema auth to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create table public.profiles (id uuid primary key references auth.users(id) on delete cascade, nombre text not null,
  rol text not null check (rol = any (array['owner','admin','residente','guardia'])), activo boolean default true not null,
  estado_registro text default 'aprobado' not null);
