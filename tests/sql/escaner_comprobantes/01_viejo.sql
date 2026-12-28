-- Firma anterior de reportar_pago (el cuerpo no importa: la migración la elimina y la recrea).
create function public.reportar_pago(p_cuota_ids bigint[], p_metodo_pago_id bigint, p_folio text, p_monto numeric,
  p_terminacion text, p_fecha date, p_comprobante_path text, p_texto_ocr text default null, p_detectado jsonb default '{}'::jsonb)
 returns jsonb language plpgsql security definer set search_path = '' as $f$ begin return '{"viejo":true}'; end $f$;
grant execute on function public.reportar_pago(bigint[],bigint,text,numeric,text,date,text,text,jsonb) to authenticated, service_role;
