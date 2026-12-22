-- Solo Sistema Admin (owner) puede registrar teléfonos de residentes sin código SMS:
-- el número queda verificado de inmediato (origen_registro='sistema_admin').
-- Los residentes siguen verificando con SMS (interfon_residente_registrar / interfon_residente_sms_aprobar).
create or replace function public.interfon_owner_guardar_casa(p_casa text, p_slot text, p_numero text, p_tipo text, p_autorizacion boolean)
returns jsonb language plpgsql security definer set search_path to '' as $function$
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
end $function$;
revoke all on function public.interfon_owner_guardar_casa(text,text,text,text,boolean) from public, anon;
grant execute on function public.interfon_owner_guardar_casa(text,text,text,text,boolean) to authenticated;
