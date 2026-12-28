-- Reporte de pago "solo con el comprobante".
--
-- Con el análisis del servidor (p_comprobante_id), reportar_pago toma del comprobante el folio (clave de
-- rastreo o folio de operación), el monto, la terminación, la fecha y la cuenta de la administración que
-- reconoció el escáner. Lo que mande el teléfono en esos parámetros se ignora: el residente solo envía su
-- comprobante y no puede cambiar ningún dato. Si el escáner no leyó el monto, el folio o una cuenta
-- registrada, no se puede enviar (foto más clara o acudir a la administración).
-- Sin análisis (respaldo con la lectura del teléfono) todo sigue igual: siempre queda en revisión.
-- Misma firma que escaner_comprobantes_20261228.sql: solo se reemplaza el cuerpo.

create or replace function public.reportar_pago(p_cuota_ids bigint[], p_metodo_pago_id bigint, p_folio text, p_monto numeric,
  p_terminacion text, p_fecha date, p_comprobante_path text, p_texto_ocr text default null,
  p_detectado jsonb default '{}'::jsonb, p_comprobante_id uuid default null)
 returns jsonb language plpgsql security definer set search_path = '' as $function$
declare
  v_actor public.profiles%rowtype; v_metodo public.metodos_pago%rowtype;
  v_folio text := btrim(coalesce(p_folio, '')); v_norm text; v_n int;
  v_id uuid; v_casa text; v_editado boolean; v_plan jsonb; v_estado text; v_motivo text; v_cuotas bigint[];
  v_det jsonb; v_resumen text; v_adel int;
  v_esc public.comprobantes_transferencia%rowtype; v_term_esc text; v_revision text;
begin
  select * into v_actor from public.profiles where id = auth.uid();
  if v_actor.id is null or v_actor.rol <> 'residente' or v_actor.activo is not true
     or coalesce(v_actor.estado_registro,'aprobado') <> 'aprobado' or v_actor.casa_id is null then
    raise exception 'Solo residentes con casa asignada pueden reportar pagos.' using errcode = '42501';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('reporte-pago:' || v_actor.casa_id::text, 0));
  if (select count(*) from public.reportes_pago where residente_id = v_actor.id and created_at > now() - interval '1 day') >= 10 then
    raise exception 'Llegaste al límite de 10 reportes por día. Intenta mañana o acude a la administración.';
  end if;

  v_cuotas := coalesce(p_cuota_ids, '{}');
  v_n := coalesce(array_length(v_cuotas, 1), 0);
  if v_n > 24 or v_n <> (select count(distinct x) from unnest(v_cuotas) x) then raise exception 'Selección de cuotas no válida.'; end if;
  if v_n > 0 and (select count(*) from public.cuotas q where q.id = any(v_cuotas) and q.casa_id = v_actor.casa_id
        and q.archivada is not true and q.estado is distinct from 'pagada') <> v_n then
    raise exception 'Alguna cuota no es de tu casa o ya está pagada. Actualiza la página.';
  end if;

  -- Análisis del servidor (escanear-comprobante). Sin él, el pago nunca se aprueba solo.
  -- Con él, TODOS los datos salen del comprobante: lo que mande el teléfono se ignora (el residente no los puede cambiar).
  if p_comprobante_id is not null then
    -- Mismos candados que comprobante_registrar: un escaneo nuevo del mismo archivo o de la misma
    -- clave de rastreo no puede cruzarse con este envío.
    select * into v_esc from public.comprobantes_transferencia where id = p_comprobante_id;
    if v_esc.id is not null then
      perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('comprobante-archivo:' || v_esc.archivo_sha256, 0));
      if v_esc.clave_rastreo is not null then
        perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('comprobante-rastreo:' || v_esc.clave_rastreo, 0));
      end if;
    end if;
    select * into v_esc from public.comprobantes_transferencia
     where id = p_comprobante_id and archivo_path = p_comprobante_path and subido_por = v_actor.id
     for update;
    if v_esc.id is null then raise exception 'El análisis no corresponde a este comprobante. Vuelve a subirlo.'; end if;
    if v_esc.reporte_id is not null then raise exception 'Este comprobante ya se envió en otro reporte.'; end if;
    if not v_esc.vigente and v_esc.duplicado_de is null then
      raise exception 'Este comprobante se volvió a subir después. Vuelve a seleccionarlo para enviarlo.';
    end if;
    p_folio := coalesce(v_esc.clave_rastreo, v_esc.folio_operacion);
    p_monto := v_esc.monto;
    p_terminacion := coalesce(v_esc.cuenta_destino_terminacion, right(v_esc.cuenta_destino_clabe, 4));
    p_fecha := v_esc.fecha_operacion;
    p_metodo_pago_id := v_esc.metodo_pago_id;
    v_folio := btrim(coalesce(p_folio, ''));
    if p_monto is null then
      raise exception 'No se pudo leer el monto de tu comprobante. Sube una foto más clara o acude a la administración.';
    end if;
    if v_folio = '' then
      raise exception 'No se pudo leer la clave de rastreo ni el folio de tu comprobante. Sube una foto más clara o acude a la administración.';
    end if;
    if p_metodo_pago_id is null then
      raise exception 'Tu comprobante no muestra una cuenta registrada de la administración. Revisa que hayas pagado a la cuenta correcta o acude a la administración.';
    end if;
  end if;

  if p_monto is null or p_monto <= 0 or p_monto <> round(p_monto, 2) or p_monto > 999999 then
    raise exception 'Escribe el monto del comprobante (máximo dos decimales).';
  end if;

  select * into v_metodo from public.metodos_pago where id = p_metodo_pago_id and activo is true;
  if v_metodo.id is null then raise exception 'Selecciona la cuenta de la administración a la que pagaste.'; end if;
  if coalesce(array_length(v_metodo.terminaciones, 1), 0) = 0 then
    raise exception 'La administración aún no registra la terminación de esta cuenta. Avísale para que la agregue.';
  end if;
  if coalesce(p_terminacion, '') !~ '^[0-9]{4}$' then
    raise exception 'Escribe los últimos 4 dígitos de la tarjeta o cuenta a la que pagaste.';
  end if;
  if not (p_terminacion = any(v_metodo.terminaciones)) then
    raise exception 'La terminación % no coincide con la cuenta "%" de la administración. Revisa que hayas pagado a la cuenta correcta.',
      p_terminacion, v_metodo.nombre;
  end if;

  if v_folio !~ '^[A-Za-z0-9][A-Za-z0-9 ./_-]{2,48}[A-Za-z0-9]$' then
    raise exception 'Escribe el folio, clave de rastreo o número de operación del comprobante (4 a 50 letras o números).';
  end if;
  v_norm := public.reporte_pago_folio_norm(v_folio);
  if length(v_norm) < 4 then raise exception 'El folio es demasiado corto.'; end if;
  if p_fecha is not null and (p_fecha > current_date + 1 or p_fecha < current_date - 365) then
    raise exception 'La fecha del pago no es válida.';
  end if;
  if coalesce(p_comprobante_path, '') !~ ('^comprobantes/' || v_actor.id::text || '/[0-9a-f-]{36}[.](jpg|png|webp|pdf)$')
     or not exists (select 1 from storage.objects o where o.bucket_id = 'condominio-media' and o.name = p_comprobante_path) then
    raise exception 'Sube la foto o PDF del comprobante.';
  end if;

  if v_esc.id is not null then
    -- "Editado" se compara contra lo que leyó el servidor, no contra lo que diga el teléfono.
    v_term_esc := coalesce(v_esc.cuenta_destino_terminacion, right(v_esc.cuenta_destino_clabe, 4));
    v_editado := not coalesce(
      v_norm in (public.reporte_pago_folio_norm(v_esc.clave_rastreo), public.reporte_pago_folio_norm(v_esc.folio_operacion))
      and abs(v_esc.monto - p_monto) < 0.01
      and v_term_esc = p_terminacion
      and (p_fecha is null or v_esc.fecha_operacion is null or p_fecha = v_esc.fecha_operacion), false);
    v_det := jsonb_build_object('fuente', 'servidor', 'comprobante_id', v_esc.id,
      'folio', coalesce(v_esc.clave_rastreo, v_esc.folio_operacion, ''), 'monto', coalesce(v_esc.monto::text, ''),
      'terminacion', coalesce(v_term_esc, ''), 'fecha', coalesce(v_esc.fecha_operacion::text, ''),
      'decision', v_esc.decision, 'riesgo', v_esc.riesgo);
  else
    v_editado := not (coalesce(p_detectado->>'folio','') = v_folio
       and coalesce(p_detectado->>'terminacion','') = p_terminacion
       and (p_detectado->>'monto') ~ '^[0-9]+([.][0-9]+)?$' and abs((p_detectado->>'monto')::numeric - p_monto) < 0.01);
    v_det := jsonb_build_object('fuente', 'telefono', 'folio', left(p_detectado->>'folio', 60), 'monto', left(p_detectado->>'monto', 20),
        'terminacion', left(p_detectado->>'terminacion', 4), 'fecha', left(p_detectado->>'fecha', 10));
  end if;
  select numero into v_casa from public.casas where id = v_actor.casa_id;

  if v_esc.duplicado_de is not null
     or exists (select 1 from public.reportes_pago where folio_norm = v_norm and estado in ('pendiente','aprobado'))
     or exists (select 1 from public.pagos where public.reporte_pago_folio_norm(referencia) = v_norm
                  or public.reporte_pago_folio_norm(regexp_replace(coalesce(referencia,''), ' \([0-9]+/[0-9]+\)$', '')) = v_norm) then
    v_motivo := case when v_esc.duplicado_de is not null then 'Comprobante repetido: ya se usó en otro pago.'
                     else 'Folio repetido: ya se usó en otro pago o reporte.' end;
    insert into public.reportes_pago (casa_id, residente_id, cuota_ids, metodo_pago_id, metodo_nombre, folio, folio_norm,
      monto, terminacion, fecha_pago, comprobante_path, texto_ocr, detectado, editado_manual, estado, motivo_rechazo,
      rechazo_auto, revisado_el)
    values (v_actor.casa_id, v_actor.id, v_cuotas, v_metodo.id, v_metodo.nombre, v_folio, v_norm, p_monto, p_terminacion,
      p_fecha, p_comprobante_path, left(p_texto_ocr, 8000), v_det, v_editado, 'rechazado', v_motivo, true, now())
    returning id into v_id;
    if v_esc.id is not null then update public.comprobantes_transferencia set reporte_id = v_id where id = v_esc.id; end if;
    insert into public.notificaciones_push (user_id, titulo, mensaje, tipo, referencia, destino)
    select p.id, case when v_esc.duplicado_de is not null then '🚫 Comprobante repetido rechazado' else '🚫 Folio repetido rechazado' end,
      'Casa ' || coalesce(v_casa, '?') || ' intentó reportar $' || to_char(p_monto, 'FM9999999990.00') || ' con el folio ' || v_folio
        || ', que ya estaba usado.',
      'pago_reportado', 'reporte_pago:' || v_id::text || ':' || p.id::text, 'cuotas'
    from public.profiles p
    where p.rol in ('admin','owner') and p.activo is true and coalesce(p.estado_registro,'aprobado') = 'aprobado'
    on conflict do nothing;
    return jsonb_build_object('ok', true, 'id', v_id, 'estado', 'rechazado', 'motivo', v_motivo);
  end if;

  v_plan := access_private.reporte_pago_aplicar(v_actor.casa_id, p_monto, v_cuotas, false);
  if (v_plan->>'sobrante')::numeric > 0.009 then
    if coalesce((v_plan->>'cuota_mensual')::numeric, 0) <= 0 then
      raise exception 'Tu pago ($%) es mayor que tu deuda ($%) y la administración no tiene configurada la cuota mensual para adelantar. Revisa el monto.',
        to_char(p_monto, 'FM9999999990.00'), to_char((v_plan->>'deuda')::numeric, 'FM9999999990.00');
    end if;
    raise exception 'Tu pago supera tu deuda más 24 mensualidades adelantadas. Revisa el monto o acude a la administración.';
  end if;

  -- Se aprueba solo únicamente si el servidor lo verificó, nada se cambió a mano y la cuenta coincide.
  v_revision := case
    when v_esc.id is null then 'sin_escaneo'
    when v_editado then 'editado'
    when v_esc.decision <> 'auto' then 'escaner'
    when v_esc.metodo_pago_id is distinct from v_metodo.id then 'cuenta'
    else null end;
  v_estado := case when v_revision is null then 'aprobado' else 'pendiente' end;
  insert into public.reportes_pago (casa_id, residente_id, cuota_ids, metodo_pago_id, metodo_nombre, folio, folio_norm,
    monto, terminacion, fecha_pago, comprobante_path, texto_ocr, detectado, editado_manual, estado, motivo_revision)
  values (v_actor.casa_id, v_actor.id, v_cuotas, v_metodo.id, v_metodo.nombre, v_folio, v_norm,
    p_monto, p_terminacion, p_fecha, p_comprobante_path, left(p_texto_ocr, 8000), v_det, v_editado, 'pendiente', v_revision)
  returning id into v_id;
  if v_esc.id is not null then update public.comprobantes_transferencia set reporte_id = v_id where id = v_esc.id; end if;

  if v_estado = 'aprobado' then
    v_plan := access_private.reporte_pago_aplicar(v_actor.casa_id, p_monto, v_cuotas, true, v_actor.id, v_folio, v_metodo.nombre, p_fecha);
    update public.reportes_pago set estado = 'aprobado', aprobado_auto = true, aplicacion = v_plan,
      pago_ids = array(select jsonb_array_elements_text(v_plan->'pago_ids')::bigint), revisado_el = now()
     where id = v_id;
    v_adel := jsonb_array_length(v_plan->'adelantos');
    v_resumen := 'Se registró tu pago de $' || to_char(p_monto, 'FM9999999990.00')
      || case when jsonb_array_length(v_plan->'pagos_deuda') > 0 then ' a tu deuda' else '' end
      || case when v_adel > 0 then case when jsonb_array_length(v_plan->'pagos_deuda') > 0 then ' y' else '' end
           || ' adelantaste ' || v_adel || ' mensualidad' || case when v_adel > 1 then 'es' else '' end
           || coalesce(' (cubierto hasta ' || to_char((v_plan->>'pagado_hasta_nuevo')::date, 'MM/YYYY') || ')', '') else '' end || '.';
    insert into public.notificaciones_push (user_id, titulo, mensaje, tipo, referencia, destino)
    select p.id, '✅ Pago aprobado', v_resumen, 'pago_registrado', 'reporte_pago:' || v_id::text || ':' || p.id::text, 'cuotas'
    from public.profiles p where p.casa_id = v_actor.casa_id and p.rol = 'residente' and p.activo is true
      and coalesce(p.estado_registro,'aprobado') = 'aprobado'
    on conflict do nothing;
  end if;

  insert into public.notificaciones_push (user_id, titulo, mensaje, tipo, referencia, destino)
  select p.id,
    case when v_estado = 'aprobado' then '✅ Pago aprobado automáticamente' else '📥 Pago reportado por revisar' end,
    'Casa ' || coalesce(v_casa, '?') || ': $' || to_char(p_monto, 'FM9999999990.00') || ' (folio ' || v_folio || ', ' || v_metodo.nombre || ' ••••' || p_terminacion || ').'
      || case v_revision
           when 'sin_escaneo' then ' No pasó por el escáner: revísalo.'
           when 'editado' then ' El residente cambió datos leídos del comprobante: revísalo.'
           when 'escaner' then ' El escáner encontró detalles por revisar.'
           when 'cuenta' then ' La cuenta elegida no coincide con la del comprobante: revísalo.'
           else ' Verificado por el escáner. Confírmalo en tu banco; puedes rechazarlo si no llegó.' end,
    'pago_reportado', 'reporte_pago:' || v_id::text || ':' || p.id::text, 'cuotas'
  from public.profiles p
  where p.rol in ('admin','owner') and p.activo is true and coalesce(p.estado_registro,'aprobado') = 'aprobado'
  on conflict do nothing;

  return jsonb_build_object('ok', true, 'id', v_id, 'estado', v_estado, 'editado_manual', v_editado,
    'motivo_revision', v_revision, 'aplicacion', case when v_estado = 'aprobado' then v_plan end);
end $function$;
revoke all on function public.reportar_pago(bigint[], bigint, text, numeric, text, date, text, text, jsonb, uuid) from public, anon;
grant execute on function public.reportar_pago(bigint[], bigint, text, numeric, text, date, text, text, jsonb, uuid) to authenticated, service_role;
