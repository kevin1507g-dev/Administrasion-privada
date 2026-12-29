-- Usuarios de prueba y ayudantes para los escenarios.
insert into auth.users values ('00000000-0000-0000-0000-0000000000a1'),('00000000-0000-0000-0000-0000000000a2'),('00000000-0000-0000-0000-0000000000a3'),
 ('00000000-0000-0000-0000-0000000000a4'),('00000000-0000-0000-0000-0000000000a5');
insert into public.profiles values
 ('00000000-0000-0000-0000-0000000000a1','Dueño Prueba','owner',true,'aprobado'),
 ('00000000-0000-0000-0000-0000000000a2','Admin Prueba','admin',true,'aprobado'),
 ('00000000-0000-0000-0000-0000000000a3','Residente Prueba','residente',true,'aprobado'),
 ('00000000-0000-0000-0000-0000000000a4','Admin Inactivo','admin',false,'aprobado'),
 ('00000000-0000-0000-0000-0000000000a5','Admin Pendiente','admin',true,'pendiente');
create schema t;
-- Ejecuta como un usuario de la app (rol authenticated con su id) o como anon (id null).
create function t.como(p_uid text) returns void language plpgsql as $$
begin
 perform set_config('request.jwt.claim.sub',coalesce(p_uid,''),false);
 if p_uid is null then execute 'set role anon'; else execute 'set role authenticated'; end if;
end $$;
create function t.ok(c boolean,n text) returns void language plpgsql as $$
begin if c is true then raise notice 'ok  %',n; else raise notice 'FALLA %',n; end if; end $$;
-- Espera un error que contenga p_texto.
create function t.error(p_sql text,p_texto text,n text) returns void language plpgsql as $$
begin
 begin execute p_sql; raise notice 'FALLA % (no dio error)',n;
 exception when others then
  if position(p_texto in sqlerrm)>0 then raise notice 'ok  %',n; else raise notice 'FALLA % (error: %)',n,sqlerrm; end if;
 end;
end $$;
grant usage on schema t to anon, authenticated;
grant execute on all functions in schema t to anon, authenticated;
