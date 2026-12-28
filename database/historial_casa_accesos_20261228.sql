-- Historial por casa: accesos ligados a la casa para siempre.
-- 1) Cada apertura (access_private.commands) guarda la casa al momento del acceso: la de la cuenta,
--    la de la persona con huella o la de la entrega. Así no se pierde si la persona cambia de casa
--    o se elimina su cuenta.
-- 2) El historial de accesos no se puede borrar.
-- 3) historial_casa_accesos(casa, límite): últimos accesos de una casa. Personal: cualquier casa;
--    residente: solo la suya.

alter table access_private.commands add column if not exists casa_id uuid;
create index if not exists commands_casa_created_idx on access_private.commands(casa_id, created_at desc);

create or replace function access_private.commands_casa_de(p_actor uuid, p_persona uuid, p_entrega uuid)
 returns uuid language sql stable security definer set search_path='' as $function$
 select coalesce(
  (select casa_id from public.entregas_contacto where id=p_entrega),
  (select casa_id from public.huella_personas where id=p_persona),
  (select casa_id from public.profiles where id=p_actor));
$function$;

create or replace function access_private.commands_poner_casa()
 returns trigger language plpgsql security definer set search_path='' as $function$
begin
 if new.casa_id is null then new.casa_id:=access_private.commands_casa_de(new.actor_id,new.persona_id,new.delivery_id); end if;
 return new;
end $function$;
drop trigger if exists aa_commands_poner_casa on access_private.commands;
create trigger aa_commands_poner_casa before insert on access_private.commands
 for each row execute function access_private.commands_poner_casa();

update access_private.commands c set casa_id=access_private.commands_casa_de(c.actor_id,c.persona_id,c.delivery_id)
 where c.casa_id is null;

-- El historial de accesos no se borra.
create or replace function access_private.commands_no_borrar()
 returns trigger language plpgsql set search_path='' as $function$
begin
 raise exception 'El historial de accesos no se puede borrar.' using errcode='42501';
end $function$;
drop trigger if exists zz_commands_no_borrar on access_private.commands;
create trigger zz_commands_no_borrar before delete on access_private.commands
 for each row execute function access_private.commands_no_borrar();

create or replace function public.historial_casa_accesos(p_casa uuid, p_limite int default 7)
 returns jsonb language plpgsql stable security definer set search_path='' as $function$
declare v public.profiles%rowtype;
begin
 select * into v from public.profiles where id=auth.uid();
 if v.id is null or v.activo is not true or coalesce(v.estado_registro,'aprobado')<>'aprobado' then
  raise exception 'Inicia sesión con una cuenta aprobada.' using errcode='42501';
 end if;
 if v.rol not in ('owner','admin') and (v.rol<>'residente' or v.casa_id is distinct from p_casa) then
  raise exception 'Solo puedes ver el historial de tu casa.' using errcode='42501';
 end if;
 return coalesce((
  select jsonb_agg(x order by x->>'fecha' desc) from (
   select jsonb_build_object(
    'fecha',c.created_at,
    'puerta',c.target,
    'estado',c.state,
    'medio',case when c.delivery_id is not null then 'paqueteria' when c.persona_id is not null then 'huella' else 'app' end,
    'actor_id',c.actor_id,
    'quien',coalesce(p.nombre,h.nombre,c.actor_nombre,'—')) x
   from access_private.commands c
   left join public.profiles p on p.id=c.actor_id
   left join public.huella_personas h on h.id=c.persona_id
   where c.casa_id=p_casa
   order by c.created_at desc
   limit greatest(1,least(coalesce(p_limite,7),200))) s),'[]'::jsonb);
end $function$;
revoke all on function public.historial_casa_accesos(uuid,int) from public, anon;
grant execute on function public.historial_casa_accesos(uuid,int) to authenticated;

-- Accesos de cuentas ya eliminadas: la casa venía en el nombre guardado ("… · casa N (cuenta eliminada)").
update access_private.commands c set casa_id=k.id
 from public.casas k
 where c.casa_id is null and c.actor_nombre is not null
   and k.numero::text=substring(c.actor_nombre from '· casa ([^ ]+)');

-- Por si acaso, al borrar un perfil sus accesos sin casa la reciben.
create or replace function access_private.commands_casa_antes_de_borrar_perfil()
 returns trigger language plpgsql security definer set search_path='' as $function$
begin
 update access_private.commands set casa_id=old.casa_id where actor_id=old.id and casa_id is null and old.casa_id is not null;
 return old;
end $function$;
drop trigger if exists zy_commands_casa_borrar_perfil on public.profiles;
create trigger zy_commands_casa_borrar_perfil before delete on public.profiles
 for each row execute function access_private.commands_casa_antes_de_borrar_perfil();
