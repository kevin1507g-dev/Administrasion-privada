do $$
declare r jsonb; r2 jsonb; v1 uuid; v2 uuid; v3 uuid; n int; v_rep uuid;
begin
  -- 1. Escaneo nuevo.
  r := t_reg(1, '1', 'archivo-A', 'MBAN01002612130001', '2026-12-13', 1500, '2026-12-14 00:42:00+00');
  perform t_ok(r->>'decision' = 'auto' and not (r->>'duplicado')::boolean, 'R1 escaneo nuevo: auto y vigente');
  v1 := (r->>'id')::uuid;
  -- 2. Mismo path → mismo resultado.
  r2 := t_reg(1, '1', 'archivo-A', 'MBAN01002612130001', '2026-12-13', 1500, '2026-12-14 00:42:00+00');
  perform t_ok((r2->>'id')::uuid = v1 and (r2->>'ya_analizado')::boolean, 'R2 mismo path: idempotente');
  -- 3. La misma casa lo vuelve a subir sin usarlo → reemplaza en silencio.
  r := t_reg(2, '3', 'archivo-A', 'MBAN01002612130001', '2026-12-13', 1500, '2026-12-14 00:42:00+00');
  v2 := (r->>'id')::uuid;
  perform t_ok(r->>'decision' = 'auto' and jsonb_array_length(r->'hallazgos') = 0
     and (select not vigente and duplicado_de is null from comprobantes_transferencia where id = v1), 'R3 misma casa sin usar: reemplaza');
  -- 4. Otra casa sube el mismo archivo y el anterior no se usó → reemplaza, pero a revisión.
  r := t_reg(3, '2', 'archivo-A', 'MBAN01002612130001', '2026-12-13', 1500, '2026-12-14 00:42:00+00');
  v3 := (r->>'id')::uuid;
  perform t_ok(r->>'decision' = 'revisar' and r->'hallazgos' @> '[{"codigo":"otra_casa"}]'
     and (select not vigente from comprobantes_transferencia where id = v2)
     and (select vigente from comprobantes_transferencia where id = v3), 'R4 otra casa, anterior sin usar: revisar');
  -- 5. El de la casa 12 ya está en un reporte pendiente → la casa 7 lo sube otra vez: duplicado.
  insert into reportes_pago (casa_id, residente_id, cuota_ids, metodo_nombre, folio, folio_norm, monto, terminacion, comprobante_path, estado)
  values ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000002', '{}', 'BBVA', 'MBAN01002612130001',
          'mban01002612130001', 1500, '5678', t_path(3, '2'), 'pendiente') returning id into v_rep;
  update comprobantes_transferencia set reporte_id = v_rep where id = v3;
  r := t_reg(4, '1', 'archivo-A', 'MBAN01002612130001', '2026-12-13', 1500, '2026-12-14 00:42:00+00');
  perform t_ok(r->>'decision' = 'rechazar' and r->>'riesgo' = 'alto' and (r->>'duplicado')::boolean
     and (select duplicado_de = v3 and not vigente from comprobantes_transferencia where id = (r->>'id')::uuid)
     and r->'hallazgos' @> '[{"codigo":"duplicado","mensaje":"Este mismo comprobante ya se usó en otro pago."}]', 'R5 archivo ya usado: duplicado');
  select count(*) into n from notificaciones_push where referencia like 'comprobante:' || (r->>'id') || ':%';
  perform t_ok(n = 2, 'R5b avisa a Sistema Admin y Administración (' || n || ')');
  -- 6. Archivo editado (otro hash) con la misma clave y fecha → duplicado.
  r := t_reg(5, '1', 'archivo-A-editado', 'MBAN01002612130001', '2026-12-13', 2500, '2026-12-14 00:42:00+00');
  perform t_ok(r->>'decision' = 'rechazar' and r->'hallazgos' @> '[{"codigo":"duplicado","mensaje":"Esta clave de rastreo ya se usó en otro pago."}]',
     'R6 misma clave de rastreo y fecha: duplicado');
  -- 7. Misma clave con otra fecha → revisar (alto).
  r := t_reg(6, '2', 'archivo-B', 'MBAN01002612130001', '2026-12-20', 1500, '2026-12-21 00:42:00+00');
  perform t_ok(r->>'decision' = 'revisar' and r->>'riesgo' = 'alto' and r->'hallazgos' @> '[{"codigo":"rastreo_otra_fecha"}]', 'R7 misma clave otra fecha: revisar alto');
  -- 8. Mismo monto y misma hora (±2 min) con otra clave → revisar.
  r := t_reg(7, '2', 'archivo-C', 'BNET01002612130099', '2026-12-13', 1500, '2026-12-14 00:43:10+00');
  perform t_ok(r->>'decision' = 'revisar' and r->>'riesgo' = 'medio' and r->'hallazgos' @> '[{"codigo":"mismo_monto_hora"}]', 'R8 mismo monto y hora: revisar');
  -- 9. Depósitos sin clave: no chocan entre sí.
  r := t_reg(8, '1', 'deposito-1', null, '2026-12-10', 600, null, 'revisar', 1, '5678', 'OXXO123456');
  r2 := t_reg(9, '1', 'deposito-2', null, '2026-12-10', 600, null, 'revisar', 1, '5678', 'OXXO654321');
  perform t_ok(not (r->>'duplicado')::boolean and not (r2->>'duplicado')::boolean, 'R9 sin clave: sin choque falso');
  -- 10. La administración rechazó el reporte y la misma casa lo reenvía → reemplaza y a revisión (no rechazo automático).
  update reportes_pago set estado = 'rechazado' where id = v_rep;
  r := t_reg(10, '2', 'archivo-A', 'MBAN01002612130001', '2026-12-13', 1500, '2026-12-14 00:42:00+00');
  perform t_ok(r->>'decision' = 'revisar' and not (r->>'duplicado')::boolean and r->'hallazgos' @> '[{"codigo":"reenviado"}]'
     and (select not vigente from comprobantes_transferencia where id = v3), 'R10 reenviado tras rechazo: revisar');
  -- 11. Restricciones de la tabla.
  begin
    insert into comprobantes_transferencia (archivo_path, archivo_sha256, archivo_tipo, archivo_bytes, es_comprobante, decision, riesgo, extraccion)
    values (t_path(39, '1'), encode(sha256(convert_to('archivo-A', 'UTF8')), 'hex'), 'image/jpeg', 10, true, 'auto', 'bajo', '{}');
    perform t_ok(false, 'R11 unique sha');
  exception when unique_violation then perform t_ok(true, 'R11 UNIQUE (archivo_sha256) WHERE vigente');
  end;
  begin
    insert into comprobantes_transferencia (archivo_path, archivo_sha256, archivo_tipo, archivo_bytes, es_comprobante, decision, riesgo, extraccion, clave_rastreo, fecha_operacion)
    values (t_path(39, '1'), repeat('e', 64), 'image/jpeg', 10, true, 'auto', 'bajo', '{}', 'MBAN01002612130001', '2026-12-13');
    perform t_ok(false, 'R11b unique rastreo');
  exception when unique_violation then perform t_ok(true, 'R11b UNIQUE (clave_rastreo, fecha_operacion) WHERE vigente');
  end;
  begin
    insert into comprobantes_transferencia (archivo_path, archivo_sha256, archivo_tipo, archivo_bytes, es_comprobante, decision, riesgo, extraccion, clave_rastreo)
    values (t_path(39, '1'), repeat('f', 64), 'image/jpeg', 10, true, 'auto', 'bajo', '{}', 'mban-01');
    perform t_ok(false, 'R11c check rastreo');
  exception when check_violation then perform t_ok(true, 'R11c CHECK formato de clave de rastreo');
  end;
  begin
    insert into comprobantes_transferencia (archivo_path, archivo_sha256, archivo_tipo, archivo_bytes, es_comprobante, decision, riesgo, extraccion, duplicado_de)
    values (t_path(39, '1'), repeat('d', 64), 'image/jpeg', 10, true, 'auto', 'bajo', '{}', v1);
    perform t_ok(false, 'R11d duplicado vigente');
  exception when check_violation then perform t_ok(true, 'R11d un duplicado nunca queda vigente');
  end;
  begin
    perform comprobante_registrar('{"archivo_path":"x"}');
    perform t_ok(false, 'R12 incompleto');
  exception when others then perform t_ok(sqlerrm = 'Datos del escaneo incompletos.', 'R12 datos incompletos se rechazan');
  end;
end $$;
-- 13. Mismo path con reporte_id (la administración re-escanea algo ya analizado) → se liga, sin duplicar.
do $$ declare v_rep uuid; r jsonb; begin
  insert into reportes_pago (casa_id, residente_id, cuota_ids, metodo_nombre, folio, folio_norm, monto, terminacion, comprobante_path, estado)
  values ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', '{}', 'BBVA', 'OXXO123456', 'oxxo123456', 600, '5678', t_path(8, '1'), 'pendiente')
  returning id into v_rep;
  r := comprobante_registrar(jsonb_build_object('archivo_path', t_path(8, '1'), 'archivo_sha256', repeat('0', 64), 'decision', 'auto',
         'extraccion', '{}'::jsonb, 'reporte_id', v_rep));
  perform t_ok((r->>'ya_analizado')::boolean and (select reporte_id = v_rep from comprobantes_transferencia where id = (r->>'id')::uuid),
    'R13 re-escaneo del mismo archivo: se liga al reporte');
end $$;
