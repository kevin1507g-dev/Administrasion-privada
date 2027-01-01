-- Cuentas sin perfil: volver a solicitar acceso desde el inicio de sesión.
-- Cuando Sistema Admin elimina a un residente, se borra su perfil pero su correo y contraseña siguen en Auth.
-- Esa persona podía iniciar sesión y veía "Tu usuario existe, pero no tiene un perfil en la tabla profiles",
-- y tampoco podía registrarse de nuevo porque su correo ya estaba ocupado.
-- Ahora, con su correo y contraseña (sesión iniciada), puede volver a mandar una solicitud de residente:
--  * solo si NO tiene perfil (no cambia perfiles existentes, ni pendientes ni rechazados);
--  * queda pendiente y sin acceso hasta que la administración la apruebe (se avisa igual que un registro nuevo);
--  * la casa se valida como en el registro (40 a 66 y activa); el nombre sale de los datos de su registro.

create or replace function public.residente_solicitar_acceso_de_nuevo(p_unidad text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_uid uuid:=auth.uid(); u auth.users%rowtype; v_unidad text; v_casa uuid; v_nombre text;
begin
 if v_uid is null then raise exception 'Inicia sesión para solicitar acceso.' using errcode='42501'; end if;
 if exists(select 1 from public.profiles where id=v_uid) then
  return jsonb_build_object('ok',false,'motivo','ya_tiene_perfil');
 end if;
 select * into u from auth.users where id=v_uid and deleted_at is null;
 if u.id is null then raise exception 'La cuenta no existe.' using errcode='42501'; end if;
 v_unidad:=regexp_replace(btrim(coalesce(nullif(btrim(p_unidad),''),u.raw_user_meta_data->>'unidad','')),'^0+','');
 if v_unidad !~ '^(4[0-9]|5[0-9]|6[0-6])$' then raise exception 'Solo se aceptan casas de la 40 a la 66.' using errcode='22023'; end if;
 select c.id into v_casa from public.casas c where c.numero=v_unidad and c.activo is true limit 1;
 if v_casa is null then raise exception 'La casa solicitada no existe o está desactivada.' using errcode='22023'; end if;
 v_nombre:=left(coalesce(nullif(btrim(u.raw_user_meta_data->>'nombre'),''),'Residente'),100);
 insert into public.profiles (id,nombre,unidad,casa_id,rol,activo,email,estado_registro)
 values (v_uid,v_nombre,v_unidad,v_casa,'residente',false,u.email,'pendiente')
 on conflict (id) do nothing;
 return jsonb_build_object('ok',true,'casa',v_unidad);
end $$;
revoke all on function public.residente_solicitar_acceso_de_nuevo(text) from public,anon;
grant execute on function public.residente_solicitar_acceso_de_nuevo(text) to authenticated;
