-- Versiones que hoy corren en producción (copiadas tal cual), con los mismos permisos.

create or replace function public.interfon_guardar_telefono(p_slot text, p_numero text, p_tipo text, p_consentimiento boolean)
 returns jsonb language plpgsql security definer set search_path='' as $fn$
declare
 v public.profiles%rowtype;
 v_numero text;
 v_key text;
 v_cifrado bytea;
begin
 if auth.uid() is null then raise exception 'Debes iniciar sesión.'; end if;
 select * into v from public.profiles where id=auth.uid()
  and activo is true and estado_registro='aprobado';
 if v.id is null or v.rol not in ('residente','owner') then
   raise exception 'No autorizado para registrar este teléfono.';
 end if;
 if v.rol='residente' then
   if not coalesce((select captura_habilitada
     from access_private.interfon_captura_config where singleton=true),false) then
     raise exception 'El registro de residentes seguirá deshabilitado hasta completar el aviso integral y la verificación telefónica.';
   end if;
   -- Esta fase no habilita inscripciones de residentes, aun si alguien cambia
   -- la configuración sin una nueva revisión funcional.
   raise exception 'El alta de residentes todavía no está disponible.';
 elsif v.rol='owner' then
   if p_slot<>'sistema_admin' then
      raise exception 'Solo puedes registrar tu número de Sistema Admin.';
   end if;
   if not coalesce((select captura_sistema_admin
     from access_private.interfon_captura_config where singleton=true),false) then
      raise exception 'El registro de Sistema Admin está temporalmente deshabilitado.';
   end if;
 end if;

 if p_consentimiento is not true then
   raise exception 'Debes confirmar que el número es tuyo o tienes autorización para usarlo.';
 end if;
 if p_tipo not in ('movil','fijo') then
   raise exception 'Selecciona celular o teléfono fijo.';
 end if;
 v_numero:=regexp_replace(coalesce(p_numero,''),'[[:space:]()-]','','g');
 if v_numero !~ '^\+52[0-9]{10}$' then
   raise exception 'Escribe un número válido de México: +52 y 10 dígitos.';
 end if;

 select decrypted_secret into v_key from vault.decrypted_secrets
 where name='interfon_tel_cipher_v1';
 if nullif(v_key,'') is null then
    raise exception 'Cifrado no disponible: no se guardó el número.';
 end if;
 v_cifrado:=extensions.pgp_sym_encrypt(v_numero,v_key,'cipher-algo=aes256,compress-algo=0');
 insert into access_private.interfon_telefonos
   (destino,casa_id,slot,numero_cifrado,numero_ultimos4,tipo,registrado_por,consentimiento_at)
 values('sistema_admin',null,'sistema_admin',v_cifrado,
   right(v_numero,4),p_tipo,v.id,now())
 on conflict(destino,slot) where destino='sistema_admin' do update
 set numero_cifrado=excluded.numero_cifrado,
     numero_ultimos4=excluded.numero_ultimos4,
     tipo=excluded.tipo,
     registrado_por=excluded.registrado_por,
     consentimiento_at=now(),
     verificado_at=null,
     actualizado_at=now();

 return jsonb_build_object('ok',true,'slot','sistema_admin',
   'ultimos4',right(v_numero,4),'verificado',false,'llamadas_habilitadas',false);
end
$fn$;
revoke all on function public.interfon_guardar_telefono(text,text,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.interfon_guardar_telefono(text,text,text,boolean) to service_role;
grant execute on function public.interfon_guardar_telefono(text,text,text,boolean) to authenticated;

create or replace function public.interfon_owner_guardar_casa(p_casa text, p_slot text, p_numero text, p_tipo text, p_autorizacion boolean)
 returns jsonb language plpgsql security definer set search_path='' as $fn$
declare
 v_owner public.profiles%rowtype;
 v_casa_id uuid;
 v_numero text;
 v_key text;
 v_cifrado bytea;
begin
 if auth.uid() is null then raise exception 'Inicia sesión.'; end if;
 select * into v_owner from public.profiles
 where id=auth.uid() and rol='owner' and activo is true and estado_registro='aprobado';
 if v_owner.id is null then raise exception 'Solo Sistema Admin puede registrar teléfonos de residentes.' using errcode='42501'; end if;
 if p_autorizacion is not true then raise exception 'Confirma que el residente autorizó el registro de su número.'; end if;
 if p_slot not in ('principal','respaldo') then raise exception 'Selecciona teléfono principal o respaldo.'; end if;
 if p_tipo not in ('movil','fijo') then raise exception 'Selecciona celular o teléfono fijo.'; end if;
 if p_casa is null or p_casa !~ '^(4[0-9]|5[0-9]|6[0-6])$' then raise exception 'Selecciona una casa de la 40 a la 66.'; end if;
 select c.id into v_casa_id from public.casas c where c.numero=p_casa and c.activo is true limit 1;
 if v_casa_id is null then raise exception 'La casa seleccionada no está registrada o activa.'; end if;

 v_numero:=regexp_replace(coalesce(p_numero,''),'[[:space:]()-]','','g');
 if v_numero !~ '^\+52[0-9]{10}$' then raise exception 'Número de México inválido: +52 y diez dígitos.'; end if;

 select decrypted_secret into v_key from vault.decrypted_secrets where name='interfon_tel_cipher_v1';
 if nullif(v_key,'') is null then raise exception 'No está disponible el cifrado privado.'; end if;
 v_cifrado:=extensions.pgp_sym_encrypt(v_numero,v_key,'cipher-algo=aes256,compress-algo=0');

 insert into access_private.interfon_telefonos
  (destino,casa_id,slot,numero_cifrado,numero_ultimos4,tipo,registrado_por,consentimiento_at,verificado_at,origen_registro)
 values('casa',v_casa_id,p_slot,v_cifrado,right(v_numero,4),p_tipo,v_owner.id,now(),now(),'sistema_admin')
 on conflict(casa_id,slot) where destino='casa' do update
 set numero_cifrado=excluded.numero_cifrado,
     numero_ultimos4=excluded.numero_ultimos4,
     tipo=excluded.tipo,
     registrado_por=excluded.registrado_por,
     consentimiento_at=now(),
     verificado_at=now(),
     origen_registro='sistema_admin',
     actualizado_at=now();

 return jsonb_build_object('ok',true,'casa',p_casa,'slot',p_slot,'ultimos4',right(v_numero,4),
  'verificado',true,'origen_registro','sistema_admin');
end $fn$;
revoke all on function public.interfon_owner_guardar_casa(text,text,text,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.interfon_owner_guardar_casa(text,text,text,text,boolean) to service_role;
grant execute on function public.interfon_owner_guardar_casa(text,text,text,text,boolean) to authenticated;

create or replace function public.coral_tel_personal_guardar(p_usuario uuid, p_numero text)
 returns jsonb language plpgsql security definer set search_path='' as $fn$
declare v_num text; v_key text;
begin
 if not access_private.coral_es_owner() then raise exception 'Solo Sistema Admin puede registrar teléfonos del personal.'; end if;
 if not exists(select 1 from public.profiles where id=p_usuario and rol='admin' and activo is true and estado_registro='aprobado')
  then raise exception 'Selecciona un administrador activo.'; end if;
 v_num:=regexp_replace(coalesce(p_numero,''),'[[:space:]()-]','','g');
 if v_num ~ '^[0-9]{10}$' then v_num:='+52'||v_num; end if;
 if v_num !~ '^[+]52[0-9]{10}$' then raise exception 'Escribe un celular válido de México: 10 dígitos.'; end if;
 select decrypted_secret into v_key from vault.decrypted_secrets where name='interfon_tel_cipher_v1';
 if nullif(v_key,'') is null then raise exception 'Cifrado no disponible: no se guardó el número.'; end if;
 insert into access_private.coral_tel_personal(usuario_id,numero_cifrado,numero_ultimos4,registrado_por)
 values(p_usuario,extensions.pgp_sym_encrypt(v_num,v_key,'cipher-algo=aes256,compress-algo=0'),right(v_num,4),auth.uid())
 on conflict(usuario_id) do update set numero_cifrado=excluded.numero_cifrado,numero_ultimos4=excluded.numero_ultimos4,
  registrado_por=excluded.registrado_por,actualizado_at=now();
 return jsonb_build_object('ok',true,'ultimos4',right(v_num,4));
end $fn$;
revoke all on function public.coral_tel_personal_guardar(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.coral_tel_personal_guardar(uuid,text) to service_role;
grant execute on function public.coral_tel_personal_guardar(uuid,text) to authenticated;

create or replace function access_private.interfon_portero_numero(p_telefonos uuid[], p_intento integer)
 returns text language plpgsql security definer set search_path='' as $fn$
declare v_key text; v_cifrado bytea; v_numero text;
begin
 if p_telefonos is null or p_intento<1 or p_intento>coalesce(array_length(p_telefonos,1),0) then return null; end if;
 select t.numero_cifrado into v_cifrado from access_private.interfon_telefonos t
 where t.id=p_telefonos[p_intento] and t.destino in ('casa','sistema_admin')
  and t.verificado_at is not null and t.consentimiento_at is not null;
 if v_cifrado is null then return null; end if;
 select decrypted_secret into v_key from vault.decrypted_secrets where name='interfon_tel_cipher_v1';
 if nullif(v_key,'') is null then return null; end if;
 v_numero:=extensions.pgp_sym_decrypt(v_cifrado,v_key);
 if v_numero !~ '^[+]52[0-9]{10}$' then return null; end if;
 return v_numero;
end $fn$;
revoke all on function access_private.interfon_portero_numero(uuid[],integer) from public,anon,authenticated,service_role;

create or replace function public.interfon_aviso_casa_preparar(p_usuario uuid, p_casa text, p_enviar boolean DEFAULT false)
 returns jsonb language plpgsql security definer set search_path='' as $fn$
declare v_casa uuid; v_tel access_private.interfon_telefonos%rowtype; v_aviso text; v_key text; v_numero text; v_id uuid;
begin
 if not exists(select 1 from public.profiles where id=p_usuario and rol='owner' and activo is true and estado_registro='aprobado') then raise exception 'No autorizado' using errcode='42501'; end if;
 if p_casa is null or p_casa !~ '^(4[0-9]|5[0-9]|6[0-6])$' then raise exception 'Casa inválida'; end if;
 select id into v_casa from public.casas where numero=p_casa and activo is true limit 1;
 if v_casa is null then return jsonb_build_object('disponible',false,'motivo','casa_no_disponible'); end if;
 select nullif(trim(aviso_llamadas_version),'') into v_aviso from access_private.interfon_captura_config where singleton is true;
 if v_aviso is null then return jsonb_build_object('disponible',false,'motivo','aviso_pendiente'); end if;
 select t.* into v_tel from access_private.interfon_telefonos t
 join access_private.interfon_consentimientos_llamadas c on c.telefono_id=t.id and c.huella=extensions.digest(t.numero_cifrado,'sha256') and c.aviso_version=v_aviso
 where t.casa_id=v_casa and t.destino='casa' and t.consentimiento_at is not null and t.verificado_at is not null
 order by case t.slot when 'principal' then 0 else 1 end limit 1;
 if v_tel.id is null then return jsonb_build_object('disponible',false,'motivo','telefono_o_consentimiento_pendiente'); end if;
 if p_enviar is not true then return jsonb_build_object('disponible',true,'motivo','listo'); end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('interfon-avisos-global'));
 if exists(select 1 from access_private.interfon_llamadas_historial where casa_id=v_casa and creado_at>now()-interval '5 minutes') or (select count(*) from access_private.interfon_llamadas_historial where creado_at>now()-interval '24 hours')>=20 then
 return jsonb_build_object('disponible',true,'motivo','limite_temporal'); end if;
 -- Revalidate consent and phone while locking the selected rows.
 select t.* into v_tel from access_private.interfon_telefonos t
 join access_private.interfon_consentimientos_llamadas c on c.telefono_id=t.id and c.huella=extensions.digest(t.numero_cifrado,'sha256') and c.aviso_version=v_aviso
 where t.id=v_tel.id and t.casa_id=v_casa and t.destino='casa' and t.consentimiento_at is not null and t.verificado_at is not null for share of t,c;
 if v_tel.id is null then return jsonb_build_object('disponible',false,'motivo','telefono_o_consentimiento_pendiente'); end if;
 select decrypted_secret into v_key from vault.decrypted_secrets where name='interfon_tel_cipher_v1';
 if nullif(v_key,'') is null then return jsonb_build_object('disponible',false,'motivo','cifrado_no_disponible'); end if;
 v_numero:=extensions.pgp_sym_decrypt(v_tel.numero_cifrado,v_key);
 if v_numero !~ '^[+]52[0-9]{10}$' then return jsonb_build_object('disponible',false,'motivo','telefono_invalido'); end if;
 insert into access_private.interfon_llamadas_historial(casa_id,estado) values(v_casa,'pendiente') returning id into v_id;
 return jsonb_build_object('disponible',true,'motivo','listo','numero',v_numero,'registro',v_id);
end $fn$;
revoke all on function public.interfon_aviso_casa_preparar(uuid,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.interfon_aviso_casa_preparar(uuid,text,boolean) to service_role;

create or replace function public.interfon_admin_apertura_preparar(p_usuario uuid)
 returns jsonb language plpgsql security definer set search_path='' as $fn$
declare v access_private.interfon_telefonos%rowtype; v_clave text; v_numero text; v_sesion uuid;
begin
  if not coalesce((select habilitado from access_private.admin_apertura_config where singleton),false) then
    raise exception 'La apertura por llamada está deshabilitada.';
  end if;
  if p_usuario is null or not exists (
    select 1 from public.profiles where id=p_usuario and rol='owner' and activo is true and estado_registro='aprobado'
  ) then raise exception 'Solo Sistema Admin aprobado puede abrir por llamada.'; end if;
  select * into v from access_private.interfon_telefonos
   where destino='sistema_admin' and slot='sistema_admin' and registrado_por=p_usuario
     and verificado_at is not null and tipo='movil' limit 1;
  if v.id is null then raise exception 'Verifica primero tu celular de Sistema Admin.'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('interfon-admin-apertura:'||p_usuario::text));
  if exists (select 1 from access_private.admin_call_sessions where actor_id=p_usuario and created_at>now()-interval '30 seconds') then
    raise exception 'Espera 30 segundos antes de pedir otra llamada.';
  end if;
  if (select count(*) from access_private.admin_call_sessions where actor_id=p_usuario and created_at>now()-interval '1 hour')>=10 then
    raise exception 'Límite de llamadas por hora alcanzado.';
  end if;
  select decrypted_secret into v_clave from vault.decrypted_secrets where name='interfon_tel_cipher_v1';
  if nullif(v_clave,'') is null then raise exception 'Servicio de cifrado no disponible.'; end if;
  v_numero := extensions.pgp_sym_decrypt(v.numero_cifrado, v_clave);
  if v_numero !~ '^\+52[0-9]{10}$' then raise exception 'Número del contacto inválido.'; end if;
  insert into access_private.admin_call_sessions(actor_id) values (p_usuario) returning id into v_sesion;
  return jsonb_build_object('numero',v_numero,'ultimos4',v.numero_ultimos4,'sesion',v_sesion);
end $fn$;
revoke all on function public.interfon_admin_apertura_preparar(uuid) from public,anon,authenticated,service_role;
grant execute on function public.interfon_admin_apertura_preparar(uuid) to service_role;

create or replace function public.interfon_verify_preparar(p_usuario uuid, p_accion text)
 returns jsonb language plpgsql security definer set search_path='' as $fn$
declare
 v access_private.interfon_telefonos%rowtype;
 v_key text;
 v_numero text;
 v_ultima timestamptz;
 v_total int;
begin
 -- Acceso restringido mediante permisos EXECUTE a service_role; JWT validado en Edge Function.
 if p_usuario is null or p_accion not in ('enviar','comprobar') then
    raise exception 'Solicitud no válida.';
 end if;
 if not exists (select 1 from public.profiles p where p.id=p_usuario
   and p.rol='owner' and p.activo=true and p.estado_registro='aprobado') then
    raise exception 'Usuario no autorizado.';
 end if;
 if not coalesce((select captura_sistema_admin from access_private.interfon_captura_config where singleton=true),false)
    then raise exception 'La configuración de verificación está deshabilitada.'; end if;
 select * into v from access_private.interfon_telefonos
 where destino='sistema_admin' and slot='sistema_admin' and registrado_por=p_usuario
 limit 1;
 if v.id is null then raise exception 'Registra primero tu propio teléfono.'; end if;
 if v.tipo<>'movil' then
    raise exception 'Para este método por SMS se requiere un celular; la verificación de teléfonos fijos será posterior.';
 end if;
 if v.verificado_at is not null then
    raise exception 'Este número ya está verificado.';
 end if;
 -- Serializar intentos del mismo usuario incluso ante solicitudes paralelas.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('interfon_verify:'||p_usuario::text));
 delete from access_private.interfon_verify_intentos where fecha < now()-interval '30 days';
 select count(*),max(fecha) into v_total,v_ultima
 from access_private.interfon_verify_intentos
 where usuario_id=p_usuario and accion=p_accion and fecha>now()-interval '24 hours';
 if (p_accion='enviar' and v_total>=5) or (p_accion='comprobar' and v_total>=12) then
    raise exception 'Límite de intentos alcanzado; inténtalo mañana.';
 end if;
 if p_accion='enviar' and v_ultima is not null and v_ultima>now()-interval '60 seconds' then
    raise exception 'Espera un minuto antes de pedir otro código.';
 end if;
 select decrypted_secret into v_key from vault.decrypted_secrets where name='interfon_tel_cipher_v1';
 if nullif(v_key,'') is null then raise exception 'Servicio de cifrado no disponible.'; end if;
 v_numero:=extensions.pgp_sym_decrypt(v.numero_cifrado,v_key);
 if v_numero !~ '^\+52[0-9]{10}$' then raise exception 'Formato telefónico inválido.'; end if;
 insert into access_private.interfon_verify_intentos(usuario_id,telefono_id,accion)
 values(p_usuario,v.id,p_accion);
 return pg_catalog.jsonb_build_object(
  'telefono_id',v.id,'numero',v_numero,
  'huella',pg_catalog.encode(extensions.digest(v.numero_cifrado,'sha256'),'hex')
 );
end $fn$;
revoke all on function public.interfon_verify_preparar(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.interfon_verify_preparar(uuid,text) to service_role;

create or replace function public.interfon_voice_prueba_preparar(p_usuario uuid)
 returns jsonb language plpgsql security definer set search_path='' as $fn$
declare
 v access_private.interfon_telefonos%rowtype;
 v_cantidad int;
 v_ultima timestamptz;
 v_clave text;
 v_numero text;
begin
 if p_usuario is null or not exists (
  select 1 from public.profiles
  where id=p_usuario and rol='owner' and activo is true and estado_registro='aprobado'
 ) then raise exception 'Solo Sistema Admin aprobado puede iniciar una prueba de llamada.'; end if;
 select * into v from access_private.interfon_telefonos
 where destino='sistema_admin' and slot='sistema_admin'
 and registrado_por=p_usuario and verificado_at is not null
 limit 1;
 if v.id is null then raise exception 'Verifica primero tu celular de Sistema Admin.'; end if;
 if v.tipo <> 'movil' then raise exception 'La prueba inicial requiere un celular verificado.'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('interfon-voice:'||p_usuario::text));
 select count(*),max(creado_at) into v_cantidad,v_ultima
 from access_private.interfon_voice_pruebas
 where usuario_id=p_usuario and creado_at>now()-interval '24 hours';
 -- Sin tope diario para pruebas privadas al propio teléfono verificado de Sistema Admin.
 if v_ultima>now()-interval '3 minutes' then
  raise exception 'Espera tres minutos entre llamadas de prueba.';
 end if;
 select decrypted_secret into v_clave from vault.decrypted_secrets
 where name='interfon_tel_cipher_v1';
 if nullif(v_clave,'') is null then raise exception 'Servicio de cifrado no disponible.'; end if;
 v_numero:=extensions.pgp_sym_decrypt(v.numero_cifrado,v_clave);
 if v_numero !~ '^\+52[0-9]{10}$' then raise exception 'Número del contacto inválido.'; end if;
 insert into access_private.interfon_voice_pruebas(usuario_id,telefono_id)
 values(p_usuario,v.id);
 return jsonb_build_object(
  'numero',v_numero,
  'ultimos4',v.numero_ultimos4,
  'verificado',true
 );
end $fn$;
revoke all on function public.interfon_voice_prueba_preparar(uuid) from public,anon,authenticated,service_role;
grant execute on function public.interfon_voice_prueba_preparar(uuid) to service_role;

create or replace function public.interfon_whatsapp_prueba_preparar(p_usuario uuid)
 returns jsonb language plpgsql security definer set search_path='' as $fn$
DECLARE
 v access_private.interfon_telefonos%ROWTYPE;
 v_clave text;
 v_numero text;
 v_ultima timestamptz;
 v_total integer;
BEGIN
 IF coalesce(auth.role(),'')<>'service_role' THEN
  RAISE EXCEPTION 'Solo servicio interno puede preparar la prueba de WhatsApp.';
 END IF;
 IF p_usuario IS NULL OR NOT EXISTS (
  SELECT 1 FROM public.profiles p
  WHERE p.id=p_usuario AND p.rol='owner'
  AND p.activo=true AND p.estado_registro='aprobado'
 ) THEN
  RAISE EXCEPTION 'Solo Sistema Admin aprobado puede iniciar la prueba.';
 END IF;
 SELECT * INTO v FROM access_private.interfon_telefonos
 WHERE destino='sistema_admin' AND slot='sistema_admin'
 AND registrado_por=p_usuario AND verificado_at IS NOT NULL
 LIMIT 1;
 IF v.id IS NULL THEN
  RAISE EXCEPTION 'Verifica primero tu celular en Teléfonos Admin.';
 END IF;
 IF v.tipo <> 'movil' THEN
  RAISE EXCEPTION 'Se necesita un celular verificado para probar WhatsApp.';
 END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('interfon-whatsapp:'||p_usuario::text));
 SELECT count(*),max(creado_at) INTO v_total,v_ultima
 FROM access_private.interfon_whatsapp_pruebas
 WHERE usuario_id=p_usuario AND creado_at>now()-interval '24 hours';
 IF v_total>=3 THEN
  RAISE EXCEPTION 'Límite de tres pruebas de WhatsApp por 24 horas.';
 END IF;
 IF v_ultima>now()-interval '3 minutes' THEN
  RAISE EXCEPTION 'Espera tres minutos antes de otra prueba de WhatsApp.';
 END IF;
 SELECT decrypted_secret INTO v_clave FROM vault.decrypted_secrets
 WHERE name='interfon_tel_cipher_v1';
 IF NULLIF(v_clave,'') IS NULL THEN
  RAISE EXCEPTION 'No está disponible el cifrado del directorio.';
 END IF;
 v_numero:=extensions.pgp_sym_decrypt(v.numero_cifrado,v_clave);
 IF v_numero !~ '^\+52[0-9]{10}$' THEN
  RAISE EXCEPTION 'Número del celular no válido para la prueba.';
 END IF;
 INSERT INTO access_private.interfon_whatsapp_pruebas(usuario_id,telefono_id)
 VALUES(p_usuario,v.id);
 RETURN pg_catalog.jsonb_build_object('numero',v_numero,'ultimos4',v.numero_ultimos4);
END;
$fn$;
revoke all on function public.interfon_whatsapp_prueba_preparar(uuid) from public,anon,authenticated,service_role;
grant execute on function public.interfon_whatsapp_prueba_preparar(uuid) to service_role;

create or replace function public.coral_tel_identificar(p_numero text, p_call_sid text)
 returns jsonb language plpgsql security definer set search_path='' as $fn$
declare v_num text; v_key text; v_casa uuid; v_usuario uuid; v_rol text:='residente'; v_nombre text;
 v_numero_casa text; v_turnos int; v_llamadas int; v_ctx jsonb;
begin
 if coalesce(p_call_sid,'') !~ '^CA[0-9a-f]{32}$' then return jsonb_build_object('ok',false,'motivo','llamada'); end if;
 v_num:=regexp_replace(coalesce(p_numero,''),'[^0-9+]','','g');
 if v_num ~ '^[+]521[0-9]{10}$' then v_num:='+52'||right(v_num,10); end if;
 if v_num ~ '^52[0-9]{10}$' then v_num:='+'||v_num; end if;
 if v_num !~ '^[+]52[0-9]{10}$' then return jsonb_build_object('ok',false,'motivo','no_registrado'); end if;
 select decrypted_secret into v_key from vault.decrypted_secrets where name='interfon_tel_cipher_v1';
 if nullif(v_key,'') is null then return jsonb_build_object('ok',false,'motivo','no_disponible'); end if;

 if exists(select 1 from access_private.interfon_telefonos t
   where t.destino='sistema_admin' and t.verificado_at is not null and t.consentimiento_at is not null
     and t.numero_ultimos4=right(v_num,4) and extensions.pgp_sym_decrypt(t.numero_cifrado,v_key)=v_num) then
  select id,nombre,casa_id into v_usuario,v_nombre,v_casa from public.profiles
   where rol='owner' and activo is true and estado_registro='aprobado' order by created_at limit 1;
  if v_usuario is not null then v_rol:='owner'; end if;
 end if;
 if v_usuario is null then
  select p.id,p.nombre,p.casa_id into v_usuario,v_nombre,v_casa
  from access_private.coral_tel_personal t join public.profiles p on p.id=t.usuario_id
  where p.rol='admin' and p.activo is true and p.estado_registro='aprobado'
    and t.numero_ultimos4=right(v_num,4) and extensions.pgp_sym_decrypt(t.numero_cifrado,v_key)=v_num
  limit 1;
  if v_usuario is not null then v_rol:='admin'; end if;
 end if;
 if v_usuario is null then
  select t.casa_id into v_casa from access_private.interfon_telefonos t
   where t.destino='casa' and t.casa_id is not null
     and t.verificado_at is not null and t.consentimiento_at is not null
     and t.numero_ultimos4=right(v_num,4)
     and extensions.pgp_sym_decrypt(t.numero_cifrado,v_key)=v_num
   limit 1;
  if v_casa is null then return jsonb_build_object('ok',false,'motivo','no_registrado'); end if;
 end if;
 if v_casa is not null then select numero::text into v_numero_casa from public.casas where id=v_casa; end if;

 select count(*) into v_llamadas from access_private.coral_tel_llamadas
  where creado_at>now()-interval '1 hour' and call_sid<>p_call_sid
    and (case when v_usuario is not null then usuario_id=v_usuario else casa_id=v_casa and usuario_id is null end);
 if v_llamadas>=(case when v_rol='residente' then 6 else 15 end) then return jsonb_build_object('ok',false,'motivo','limite_llamadas'); end if;
 insert into access_private.coral_tel_llamadas(call_sid,casa_id,usuario_id,turnos) values(p_call_sid,v_casa,v_usuario,1)
 on conflict(call_sid) do update set turnos=access_private.coral_tel_llamadas.turnos+1,actualizado_at=now()
 where access_private.coral_tel_llamadas.casa_id is not distinct from v_casa
   and access_private.coral_tel_llamadas.usuario_id is not distinct from v_usuario
 returning turnos,contexto into v_turnos,v_ctx;
 if v_turnos is null then return jsonb_build_object('ok',false,'motivo','llamada'); end if;
 if v_turnos>(case when v_rol='residente' then 30 else 60 end) then return jsonb_build_object('ok',false,'motivo','limite_preguntas'); end if;
 return jsonb_build_object('ok',true,'rol',v_rol,'casa_id',v_casa,'casa',v_numero_casa,'turno',v_turnos,
  'nombre',case when v_rol='residente' then null else split_part(coalesce(v_nombre,''),' ',1) end,
  'contexto',coalesce(v_ctx,'{}'::jsonb));
end $fn$;
revoke all on function public.coral_tel_identificar(text,text) from public,anon,authenticated,service_role;
grant execute on function public.coral_tel_identificar(text,text) to service_role;
