-- Registro mínimo de uso de la voz natural del asistente (sin texto) para limitar abusos.
create table if not exists access_private.ia_voz_uso(
 id bigint generated always as identity primary key,
 usuario_id uuid not null references auth.users(id) on delete cascade,
 caracteres int not null default 0,
 creado_at timestamptz not null default now()
);
create index if not exists ia_voz_uso_usuario_fecha on access_private.ia_voz_uso(usuario_id,creado_at desc);
alter table access_private.ia_voz_uso enable row level security;
revoke all on access_private.ia_voz_uso from public, anon, authenticated;
grant select, insert on access_private.ia_voz_uso to service_role;
grant usage on schema access_private to service_role;

-- Llamada solo desde la Edge Function (service_role): registra el uso si no se pasó el límite por hora.
create or replace function public.ia_voz_registrar(p_usuario uuid, p_caracteres int, p_limite int default 80)
returns boolean language plpgsql security definer set search_path to '' as $$
begin
 if p_usuario is null then return false; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('ia-voz:'||p_usuario::text));
 if (select count(*) from access_private.ia_voz_uso where usuario_id=p_usuario and creado_at>now()-interval '1 hour')>=greatest(p_limite,1) then
  return false;
 end if;
 insert into access_private.ia_voz_uso(usuario_id,caracteres) values(p_usuario,greatest(coalesce(p_caracteres,0),0));
 delete from access_private.ia_voz_uso where creado_at<now()-interval '7 days';
 return true;
end $$;
revoke all on function public.ia_voz_registrar(uuid,int,int) from public, anon, authenticated;
grant execute on function public.ia_voz_registrar(uuid,int,int) to service_role;
