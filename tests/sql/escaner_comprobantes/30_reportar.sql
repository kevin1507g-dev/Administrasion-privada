-- reportar_pago como residente (rol authenticated + JWT simulado).
create function public.t_como(p_u text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000' || p_u, false) $$;
create function public.t_reportar(p_n int, p_u text, p_folio text, p_monto numeric, p_term text, p_fecha date, p_esc uuid,
  p_metodo bigint default 1, p_det jsonb default '{}') returns jsonb language sql as $$
  select public.reportar_pago(p_cuota_ids => '{}', p_metodo_pago_id => p_metodo, p_folio => p_folio, p_monto => p_monto,
    p_terminacion => p_term, p_fecha => p_fecha, p_comprobante_path => t_path(p_n, p_u), p_detectado => p_det, p_comprobante_id => p_esc) $$;
grant execute on function public.t_ok(boolean, text), public.t_path(int, text), public.t_como(text),
  public.t_reportar(int, text, text, numeric, text, date, uuid, bigint, jsonb) to authenticated;
grant select on public.reportes_pago, public.pagos to authenticated;
create policy t_ver on public.reportes_pago for select to authenticated using (true);

-- Escaneos preparados como los dejaría la función (como postgres).
create table public.t_esc (k text primary key, id uuid);
grant select on public.t_esc to authenticated;
insert into t_esc select 'auto', (t_reg(20, '1', 'pago-R1', 'BBVA01002612200001', current_date - 1, 60, now() - interval '1 day')->>'id')::uuid;
insert into t_esc select 'editar', (t_reg(21, '1', 'pago-R1-b', 'BBVA01002612200002', current_date - 1, 60, now() - interval '20 hours')->>'id')::uuid;
insert into t_esc select 'revisar', (t_reg(23, '1', 'pago-R1-d', 'BBVA01002612200004', current_date - 1, 60, now() - interval '18 hours', 'revisar')->>'id')::uuid;
insert into t_esc select 'sin_metodo', (t_reg(24, '1', 'pago-R1-e', 'BBVA01002612200005', current_date - 1, 60, now() - interval '17 hours', 'auto', null)->>'id')::uuid;
insert into t_esc select 'sin_monto', (t_reg(28, '1', 'pago-R1-f', 'BBVA01002612200007', current_date - 1, null, now() - interval '15 hours')->>'id')::uuid;
insert into t_esc select 'de_r2', (t_reg(25, '2', 'pago-R2', 'BBVA01002612200006', current_date - 1, 60, now() - interval '16 hours')->>'id')::uuid;
insert into t_esc select 'duplicado', id from comprobantes_transferencia where archivo_path = t_path(4, '1');
insert into t_esc select 'reemplazado', id from comprobantes_transferencia where archivo_path = t_path(1, '1');

set role authenticated;
select t_como('1');
do $$
declare r jsonb; e text;
begin
  -- a) Escaneo del servidor sin cambios y cuenta correcta → se aprueba solo.
  r := t_reportar(20, '1', 'BBVA01002612200001', 60, '5678', current_date - 1, (select id from t_esc where k = 'auto'));
  perform t_ok(r->>'estado' = 'aprobado' and r->>'motivo_revision' is null and not (r->>'editado_manual')::boolean, 'P1 verificado por el servidor: aprobado');
  perform t_ok((select aprobado_auto and detectado->>'fuente' = 'servidor' and cardinality(pago_ids) = 1 from reportes_pago where id = (r->>'id')::uuid), 'P1b pago registrado y marca fuente=servidor');
  -- b) Reusar el mismo análisis → error.
  begin
    r := t_reportar(20, '1', 'BBVA01002612200001', 60, '5678', current_date - 1, (select id from t_esc where k = 'auto'));
    perform t_ok(false, 'P2');
  exception when others then e := sqlerrm; perform t_ok(e = 'Este comprobante ya se envió en otro reporte.', 'P2 análisis ya usado: ' || e);
  end;
  -- c) El teléfono manda otros datos (folio, monto, terminación, fecha y cuenta): se ignoran y se usa lo del comprobante.
  r := t_reportar(21, '1', 'OTROFOLIO999', 70, '4321', current_date - 5, (select id from t_esc where k = 'editar'), 2);
  perform t_ok(r->>'estado' = 'aprobado' and not (r->>'editado_manual')::boolean, 'P3 datos del teléfono ignorados: aprobado con lo del comprobante');
  perform t_ok((select folio = 'BBVA01002612200002' and monto = 60 and terminacion = '5678' and fecha_pago = current_date - 1
                   and metodo_pago_id = 1 and metodo_nombre = 'BBVA Administración'
                  from reportes_pago where id = (r->>'id')::uuid), 'P3b se guardó el folio, monto, terminación, fecha y cuenta del comprobante');
  -- d) LA VULNERABILIDAD: sin escaneo del servidor, aunque p_detectado "coincida" → revisión, nunca aprobado.
  r := t_reportar(22, '1', 'FOLIOINVENTADO1', 60, '5678', current_date - 1, null, 1,
        '{"folio":"FOLIOINVENTADO1","monto":"60","terminacion":"5678"}');
  perform t_ok(r->>'estado' = 'pendiente' and r->>'motivo_revision' = 'sin_escaneo', 'P4 p_detectado falso ya no aprueba (sin_escaneo)');
  -- e) Análisis de otra persona → error.
  begin
    r := t_reportar(26, '1', 'BBVA01002612200006', 60, '5678', current_date - 1, (select id from t_esc where k = 'de_r2'));
    perform t_ok(false, 'P5');
  exception when others then e := sqlerrm; perform t_ok(e like 'El análisis no corresponde%', 'P5 análisis ajeno: ' || e);
  end;
  -- f) El escáner pidió revisión → revisión.
  r := t_reportar(23, '1', 'BBVA01002612200004', 60, '5678', current_date - 1, (select id from t_esc where k = 'revisar'));
  perform t_ok(r->>'estado' = 'pendiente' and r->>'motivo_revision' = 'escaner', 'P6 escáner con detalles: revisión');
  -- g) El escáner no reconoció una cuenta de la administración → no se puede enviar.
  begin
    r := t_reportar(24, '1', 'BBVA01002612200005', 60, '5678', current_date - 1, (select id from t_esc where k = 'sin_metodo'));
    perform t_ok(false, 'P7');
  exception when others then e := sqlerrm; perform t_ok(e like 'Tu comprobante no muestra una cuenta registrada%', 'P7 sin cuenta reconocida: ' || e);
  end;
  -- g2) El escáner no leyó el monto → no se puede enviar (aunque el teléfono mande uno).
  begin
    r := t_reportar(28, '1', 'BBVA01002612200007', 60, '5678', current_date - 1, (select id from t_esc where k = 'sin_monto'));
    perform t_ok(false, 'P7b');
  exception when others then e := sqlerrm; perform t_ok(e like 'No se pudo leer el monto%', 'P7b sin monto leído: ' || e);
  end;
  -- h) Comprobante duplicado → rechazo automático y queda ligado.
  r := t_reportar(4, '1', 'MBAN01002612130001X', 1500, '5678', '2026-12-13', (select id from t_esc where k = 'duplicado'));
  perform t_ok(r->>'estado' = 'rechazado' and r->>'motivo' like 'Comprobante repetido%', 'P8 duplicado: rechazado (' || (r->>'motivo') || ')');
  -- i) Análisis reemplazado por una subida posterior → error.
  begin
    r := t_reportar(1, '1', 'MBAN01002612130001', 1500, '5678', '2026-12-13', (select id from t_esc where k = 'reemplazado'));
    perform t_ok(false, 'P9');
  exception when others then e := sqlerrm; perform t_ok(e like 'Este comprobante se volvió a subir%', 'P9 análisis reemplazado: ' || e);
  end;
end $$;
reset role;
-- Comprobaciones como postgres.
do $$ begin
  perform t_ok((select count(*) from comprobantes_transferencia c join reportes_pago r on r.id = c.reporte_id and r.comprobante_path = c.archivo_path
                 where r.comprobante_path in (t_path(20,'1'), t_path(21,'1'), t_path(23,'1'), t_path(4,'1'))) = 4
           and (select count(*) from reportes_pago r where r.comprobante_path = t_path(22,'1')
                 and not exists (select 1 from comprobantes_transferencia c where c.reporte_id = r.id)) = 1, 'P10 cada envío quedó ligado a su análisis (4 + 1 sin escaneo)');
  perform t_ok((select count(*) from reportes_pago where estado = 'aprobado') = 2, 'P11 2 aprobados automáticos (P1 y P3)');
  perform t_ok(not exists (select 1 from reportes_pago where comprobante_path in (t_path(24,'1'), t_path(28,'1'))), 'P11b sin cuenta o sin monto no se guardó ningún reporte');
  perform t_ok((select count(*) from notificaciones_push where titulo = '✅ Pago aprobado automáticamente') = 4
           and (select count(*) from notificaciones_push where mensaje like '%No pasó por el escáner%') = 2, 'P12 avisos a la administración con el motivo');
end $$;
-- Compatibilidad: la app actual llama sin p_comprobante_id (9 argumentos) → funciona y queda en revisión.
set role authenticated;
select t_como('1');
do $$ declare r jsonb; begin
  r := public.reportar_pago('{}', 1, 'APPVIEJA0001', 60, '5678', current_date, t_path(27, '1'), null, '{"folio":"APPVIEJA0001","monto":"60","terminacion":"5678"}');
  perform t_ok(r->>'estado' = 'pendiente' and r->>'motivo_revision' = 'sin_escaneo', 'P13 app actual (9 argumentos) sigue funcionando, a revisión');
end $$;
reset role;
