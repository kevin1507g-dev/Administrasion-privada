-- Borrar residentes o administradores sin perder el historial.
-- Antes, borrar un perfil fallaba si tenía aperturas del portón, comprobantes, incidentes, pases de visita,
-- etc., porque esas tablas lo referenciaban sin regla de borrado («commands_actor_id_fkey» en la app).
-- Ahora:
--  * Los registros históricos se conservan y su referencia queda vacía (ON DELETE SET NULL).
--  * Los datos solo de esa persona que forman parte de la llave (p. ej. mensajes leídos) se borran con ella.
--  * En las aperturas del portón se guarda el nombre y la casa de quien abrió antes de borrar la cuenta.
--  * Los pases de visita vigentes de esa persona se revocan, para que no sigan abriendo.

alter table access_private.commands add column if not exists actor_nombre text;
alter table access_private.commands drop constraint if exists commands_actor_check;
alter table access_private.commands add constraint commands_actor_check check (num_nonnulls(actor_id,persona_id,actor_nombre)>=1);

create or replace function access_private.antes_de_borrar_perfil()
 returns trigger language plpgsql security definer set search_path='' as $function$
begin
 update access_private.commands
  set actor_nombre=left(coalesce(nullif(trim(old.nombre),''),'Cuenta eliminada')||coalesce(' · casa '||nullif(trim(old.unidad),''),'')||' (cuenta eliminada)',200)
  where actor_id=old.id and actor_nombre is null;
 update public.visitor_passes set revoked_at=now()
  where sponsor_id=old.id and revoked_at is null;
 return old;
end $function$;
revoke all on function access_private.antes_de_borrar_perfil() from public, anon, authenticated;

drop trigger if exists zz_antes_de_borrar_perfil on public.profiles;
create trigger zz_antes_de_borrar_perfil before delete on public.profiles
 for each row execute function access_private.antes_de_borrar_perfil();

do $$
declare f record;
begin
 for f in
  select c.conname, c.conrelid::regclass as t,
   (select string_agg(quote_ident(a.attname),',' order by k.ord) from unnest(c.conkey) with ordinality k(n,ord) join pg_attribute a on a.attrelid=c.conrelid and a.attnum=k.n) as cols,
   (select bool_or(a.attnotnull) from unnest(c.conkey) k(n) join pg_attribute a on a.attrelid=c.conrelid and a.attnum=k.n) as nn,
   exists(select 1 from pg_constraint pk where pk.conrelid=c.conrelid and pk.contype='p' and pk.conkey && c.conkey) as enpk
  from pg_constraint c
  where c.contype='f' and c.confrelid='public.profiles'::regclass and c.confdeltype in ('a','r')
 loop
  if f.enpk then
   execute format('alter table %s drop constraint %I, add constraint %I foreign key (%s) references public.profiles(id) on delete cascade',f.t,f.conname,f.conname,f.cols);
  else
   if f.nn then execute format('alter table %s alter column %s drop not null',f.t,f.cols); end if;
   execute format('alter table %s drop constraint %I, add constraint %I foreign key (%s) references public.profiles(id) on delete set null',f.t,f.conname,f.conname,f.cols);
  end if;
 end loop;
end $$;
