-- Envios privados por casa. Cada residente activo recibe su propia copia,
-- sin crear chats grupales ni exponer los mensajes entre vecinos.
CREATE TABLE IF NOT EXISTS public.chat_envios_casas (
 solicitud_id uuid PRIMARY KEY,
 remitente_id uuid NOT NULL REFERENCES public.profiles(id),
 casa_id uuid NOT NULL REFERENCES public.casas(id),
 total integer NOT NULL DEFAULT 0,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chat_envios_casas_remitente_fecha
 ON public.chat_envios_casas(remitente_id,created_at DESC);
ALTER TABLE public.chat_envios_casas ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS chat_envios_casas_select_remitente ON public.chat_envios_casas;
CREATE POLICY chat_envios_casas_select_remitente ON public.chat_envios_casas
 FOR SELECT TO authenticated USING(remitente_id=(SELECT auth.uid()));
REVOKE ALL ON public.chat_envios_casas FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.chat_envios_casas TO authenticated;

CREATE OR REPLACE FUNCTION public.chat_enviar_casa(
 p_casa_id uuid,p_mensaje text,p_solicitud_id uuid
)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
 v_uid uuid:=(SELECT auth.uid());
 v_rol text:=public.current_user_role();
 v_persona record;
 v_conv uuid;
 v_total integer:=0;
 v_count integer:=0;
 v_inserted integer:=0;
BEGIN
 IF v_uid IS NULL OR v_rol NOT IN ('admin','owner') OR NOT EXISTS(
  SELECT 1 FROM public.profiles p
  WHERE p.id=v_uid AND p.rol=v_rol AND p.activo=true
  AND p.estado_registro='aprobado'
 ) THEN
  RAISE EXCEPTION 'Solo Administración y Sistema Admin pueden enviar mensajes por casa'
   USING ERRCODE='42501';
 END IF;
 IF char_length(btrim(coalesce(p_mensaje,''))) NOT BETWEEN 1 AND 1500 THEN
  RAISE EXCEPTION 'El mensaje debe contener de 1 a 1500 caracteres'
   USING ERRCODE='22023';
 END IF;
 IF p_casa_id IS NULL OR NOT EXISTS (
  SELECT 1 FROM public.casas c WHERE c.id=p_casa_id AND c.activo=true
 ) THEN
  RAISE EXCEPTION 'Selecciona una casa activa y válida' USING ERRCODE='22023';
 END IF;
 IF p_solicitud_id IS NULL THEN
  RAISE EXCEPTION 'Falta el identificador del envío' USING ERRCODE='22023';
 END IF;
 SELECT count(*) INTO v_count FROM public.profiles p
 WHERE p.casa_id=p_casa_id AND p.rol='residente' AND p.activo=true
 AND p.estado_registro='aprobado';
 IF v_count=0 THEN
  RAISE EXCEPTION 'La casa seleccionada no tiene residentes activos aprobados'
   USING ERRCODE='22023';
 END IF;
 -- Serializar envíos del mismo usuario antes de crear el registro.
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('chat-casa:'||v_uid::text));
 IF EXISTS (
  SELECT 1 FROM public.chat_envios_casas e
  WHERE e.remitente_id=v_uid AND e.created_at>now()-interval '5 seconds'
 ) OR EXISTS (
  SELECT 1 FROM public.chat_envios_masivos e
  WHERE e.remitente_id=v_uid AND e.created_at>now()-interval '5 seconds'
 ) THEN
  RAISE EXCEPTION 'Espera unos segundos antes de otro envío por casa'
   USING ERRCODE='22023';
 END IF;
 INSERT INTO public.chat_envios_casas(solicitud_id,remitente_id,casa_id)
 VALUES(p_solicitud_id,v_uid,p_casa_id)
 ON CONFLICT (solicitud_id) DO NOTHING;
 GET DIAGNOSTICS v_inserted=ROW_COUNT;
 IF v_inserted=0 THEN
  RAISE EXCEPTION 'El envío ya fue procesado. No se enviará otra vez.'
   USING ERRCODE='23505';
 END IF;

 -- Canal por rol: el propietario NO ingresa en los chats del admin ni viceversa.
 FOR v_persona IN
  SELECT p.id FROM public.profiles p
  WHERE p.casa_id=p_casa_id AND p.rol='residente' AND p.activo=true
  AND p.estado_registro='aprobado'
  ORDER BY p.id
 LOOP
  INSERT INTO public.chat_conversaciones(residente_id,destinatario_rol)
  VALUES(v_persona.id,v_rol)
  ON CONFLICT (residente_id,destinatario_rol)
  DO UPDATE SET updated_at=now()
  RETURNING id INTO v_conv;

  INSERT INTO public.chat_mensajes(conversacion_id,autor_id,mensaje)
  VALUES(v_conv,v_uid,btrim(p_mensaje));
  v_total:=v_total+1;
 END LOOP;
 UPDATE public.chat_envios_casas SET total=v_total WHERE solicitud_id=p_solicitud_id;
 RETURN v_total;
END;
$function$;

REVOKE ALL ON FUNCTION public.chat_enviar_casa(uuid,text,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.chat_enviar_casa(uuid,text,uuid) TO authenticated;
