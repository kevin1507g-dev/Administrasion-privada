insert into public.casas(numero,activo) values ('45',true),('59',true),('60',false);
insert into auth.users values
 ('00000000-0000-0000-0000-0000000000b1','huerfana@prueba.mx','{"nombre":"Persona Sin Perfil","unidad":"059","rol":"residente"}',null),
 ('00000000-0000-0000-0000-0000000000b2','rechazada@prueba.mx','{"nombre":"Rechazada","unidad":"45"}',null),
 ('00000000-0000-0000-0000-0000000000b3','sinmeta@prueba.mx','{}',null),
 ('00000000-0000-0000-0000-0000000000b4','otra@prueba.mx','{"nombre":"Otra","unidad":"45"}',null),
 ('00000000-0000-0000-0000-0000000000b5','borrada@prueba.mx','{"nombre":"Borrada","unidad":"45"}',now());
insert into public.profiles(id,nombre,rol,unidad,activo,estado_registro) values ('00000000-0000-0000-0000-0000000000b2','Rechazada','residente','45',false,'rechazado');
create schema t;
create function t.como(p_uid text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub',coalesce(p_uid,''),false);
 if p_uid is null then execute 'set role anon'; else execute 'set role authenticated'; end if; end $$;
create function t.ok(c boolean,n text) returns void language plpgsql as $$
begin if c is true then raise notice 'ok  %',n; else raise notice 'FALLA %',n; end if; end $$;
create function t.error(p_sql text,p_texto text,n text) returns void language plpgsql as $$
begin begin execute p_sql; raise notice 'FALLA % (no dio error)',n;
 exception when others then if position(p_texto in sqlerrm)>0 then raise notice 'ok  %',n; else raise notice 'FALLA % (error: %)',n,sqlerrm; end if; end; end $$;
grant usage on schema t to anon, authenticated; grant execute on all functions in schema t to anon, authenticated;
