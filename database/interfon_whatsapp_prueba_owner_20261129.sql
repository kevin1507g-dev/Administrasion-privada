-- Prueba manual de WhatsApp Sandbox, solo para teléfono propio y verificado
-- de Sistema Admin. No envía notificaciones a residentes ni acciones de portón.
CREATE TABLE IF NOT EXISTS access_private.interfon_whatsapp_pruebas (
 id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
 usuario_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
 telefono_id uuid NOT NULL REFERENCES access_private.interfon_telefonos(id) ON DELETE CASCADE,
 creado_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS interfon_whatsapp_pruebas_limite_idx
 ON access_private.interfon_whatsapp_pruebas(usuario_id,creado_at DESC);
ALTER TABLE access_private.interfon_whatsapp_pruebas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON access_private.interfon_whatsapp_pruebas FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.interfon_whatsapp_prueba_preparar(p_usuario uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $function$
DECLARE
 v access_private.interfon_telefonos%ROWTYPE;
 v_clave text;
 v_numero text;
 v_ultima timestamptz;
 v_total integer;
BEGIN
 IF pg_catalog.coalesce(pg_catalog.current_setting('request.jwt.claim.role',true),'')<>'service_role' THEN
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
$function$;

REVOKE ALL ON FUNCTION public.interfon_whatsapp_prueba_preparar(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.interfon_whatsapp_prueba_preparar(uuid) TO service_role;
