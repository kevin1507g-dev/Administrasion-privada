-- Datos de prueba: Sistema Admin, un administrador, un residente y tres casas.
insert into vault.secrets(name,secret) values ('interfon_tel_cipher_v1','clave-de-prueba-local-0123456789');
insert into access_private.interfon_captura_config(singleton,captura_habilitada,captura_sistema_admin,aviso_llamadas_version) values (true,false,true,'v1');
insert into access_private.admin_apertura_config(singleton,habilitado) values (true,true);
insert into public.casas(id,numero) values ('00000000-0000-0000-0000-0000000000c2','52'),('00000000-0000-0000-0000-0000000000c3','53'),('00000000-0000-0000-0000-0000000000c4','54');
insert into auth.users(id) values ('00000000-0000-0000-0000-0000000000a1'),('00000000-0000-0000-0000-0000000000a2'),('00000000-0000-0000-0000-0000000000a3');
insert into public.profiles(id,nombre,rol,casa_id) values
 ('00000000-0000-0000-0000-0000000000a1','Dueño Prueba','owner',null),
 ('00000000-0000-0000-0000-0000000000a2','Admin Prueba','admin',null),
 ('00000000-0000-0000-0000-0000000000a3','Residente Prueba','residente','00000000-0000-0000-0000-0000000000c2');

create function t_ok(p_cond boolean,p_msg text) returns void language plpgsql as $$
begin
 if p_cond is true then raise notice 'ok  %',p_msg; else raise notice 'FALLA: %',p_msg; end if;
end $$;
-- Corre una expresión como un usuario (auth.uid()) y devuelve el error, o null si no hubo error.
create function t_error(p_uid uuid,p_sql text) returns text language plpgsql as $$
begin
 perform set_config('request.jwt.claim.sub',coalesce(p_uid::text,''),true);
 execute p_sql;
 return null;
exception when others then return sqlerrm;
end $$;
create function t_json(p_uid uuid,p_sql text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
 perform set_config('request.jwt.claim.sub',coalesce(p_uid::text,''),true);
 execute p_sql into r;
 return r;
end $$;
-- Guarda directamente un número cifrado (para simular registros que hoy no se pueden crear por la app).
create function t_guardar(p_destino text,p_casa text,p_slot text,p_numero text,p_origen text) returns uuid language plpgsql as $$
declare v_key text; v_id uuid;
begin
 select decrypted_secret into v_key from vault.decrypted_secrets where name='interfon_tel_cipher_v1';
 insert into access_private.interfon_telefonos(destino,casa_id,slot,numero_cifrado,numero_ultimos4,tipo,registrado_por,consentimiento_at,verificado_at,origen_registro)
 values(p_destino,(select id from public.casas where numero=p_casa),p_slot,extensions.pgp_sym_encrypt(p_numero,v_key,'cipher-algo=aes256,compress-algo=0'),right(p_numero,4),'movil',
   '00000000-0000-0000-0000-0000000000a3',now(),now(),p_origen)
 on conflict (casa_id,slot) where destino='casa' do update set numero_cifrado=excluded.numero_cifrado,numero_ultimos4=excluded.numero_ultimos4,origen_registro=excluded.origen_registro
 returning id into v_id;
 return v_id;
end $$;
create function t_consentir(p_tel uuid) returns void language sql as $$
 insert into access_private.interfon_consentimientos_llamadas(telefono_id,huella,aviso_version,registrado_por)
 select id,extensions.digest(numero_cifrado,'sha256'),'v1','00000000-0000-0000-0000-0000000000a1' from access_private.interfon_telefonos where id=p_tel $$;
create function t_sid(n int) returns text language sql as $$ select 'CA'||lpad(to_hex(n),32,'0') $$;
