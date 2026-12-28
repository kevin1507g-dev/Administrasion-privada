-- Escáner de comprobantes de transferencia (SPEI / bancos de México).
--
-- 1) public.comprobantes_transferencia: cada comprobante analizado por la función escanear-comprobante
--    (IA de visión + validaciones). Restricciones UNIQUE parciales impiden registrar dos veces el mismo
--    archivo (SHA-256) o la misma clave de rastreo en la misma fecha de operación. Los intentos repetidos
--    se guardan como no vigentes (duplicado_de) para auditoría.
-- 2) public.comprobante_registrar(): registro atómico con candados (sin carreras) y detección de duplicados.
-- 3) public.reportar_pago(): la aprobación automática ya NO depende de lo que diga el teléfono
--    (p_detectado), sino del análisis del servidor (p_comprobante_id). Sin análisis → revisión.
-- 4) Límite de escaneos por usuario y secreto (Vault) para el modo diagnóstico de la función.

-- ---------------------------------------------------------------- tabla
create table if not exists public.comprobantes_transferencia (
  id uuid primary key default gen_random_uuid(),
  creado_at timestamptz not null default now(),
  subido_por uuid references public.profiles(id) on delete set null,
  casa_id uuid references public.casas(id) on delete set null,
  reporte_id uuid unique references public.reportes_pago(id) on delete set null,
  -- Archivo
  archivo_path text not null unique
    check (archivo_path ~ '^comprobantes/[0-9a-f-]{36}/[0-9a-f-]{36}[.](jpg|png|webp|pdf)$'),
  archivo_sha256 text not null check (archivo_sha256 ~ '^[0-9a-f]{64}$'),
  archivo_tipo text not null check (archivo_tipo in ('image/jpeg','image/png','image/webp','application/pdf')),
  archivo_bytes integer not null check (archivo_bytes between 1 and 10485760),
  -- Datos extraídos (ya normalizados y validados en la función)
  es_comprobante boolean not null,
  tipo_operacion text not null default 'desconocido'
    check (tipo_operacion in ('spei','mismo_banco','deposito','tarjeta','codi_dimo','otro','desconocido')),
  estado_operacion text not null default 'desconocido'
    check (estado_operacion in ('liquidada','en_proceso','programada','rechazada','devuelta','desconocido')),
  monto numeric(12,2) check (monto > 0 and monto < 1000000),
  moneda text check (moneda in ('MXN','USD')),
  fecha_hora timestamptz,
  fecha_operacion date,
  banco_emisor text check (length(banco_emisor) <= 60),
  banco_emisor_codigo text check (banco_emisor_codigo ~ '^[0-9]{3}$'),
  banco_receptor text check (length(banco_receptor) <= 60),
  banco_receptor_codigo text check (banco_receptor_codigo ~ '^[0-9]{3}$'),
  cuenta_destino_clabe text check (cuenta_destino_clabe ~ '^[0-9]{18}$'),
  cuenta_destino_terminacion text check (cuenta_destino_terminacion ~ '^[0-9]{4}$'),
  nombre_beneficiario text check (length(nombre_beneficiario) <= 120),
  clave_rastreo text check (clave_rastreo ~ '^[A-Z0-9]{6,30}$'),
  numero_referencia text check (length(numero_referencia) <= 40),
  folio_operacion text check (length(folio_operacion) <= 50),
  concepto text check (length(concepto) <= 120),
  confianza numeric(4,3) check (confianza between 0 and 1),
  metodo_pago_id bigint references public.metodos_pago(id) on delete set null,
  -- Resultado
  decision text not null check (decision in ('auto','revisar','rechazar')),
  riesgo text not null check (riesgo in ('bajo','medio','alto')),
  hallazgos jsonb not null default '[]'::jsonb check (jsonb_typeof(hallazgos) = 'array'),
  extraccion jsonb not null check (jsonb_typeof(extraccion) = 'object'),
  forense jsonb not null default '{}'::jsonb,
  vigente boolean not null default true,
  duplicado_de uuid references public.comprobantes_transferencia(id) on delete set null,
  modelo text check (length(modelo) <= 60),
  duracion_ms integer check (duracion_ms >= 0),
  constraint comprobantes_duplicado_no_vigente check (duplicado_de is null or not vigente)
);

comment on table public.comprobantes_transferencia is
  'Comprobantes analizados por escanear-comprobante (IA + validaciones). Solo la función escribe aquí.';

-- Un archivo idéntico solo puede estar vigente una vez.
create unique index if not exists comprobantes_transferencia_sha256_uq
  on public.comprobantes_transferencia (archivo_sha256) where vigente;
-- Una clave de rastreo SPEI solo puede estar vigente una vez por fecha de operación.
create unique index if not exists comprobantes_transferencia_rastreo_uq
  on public.comprobantes_transferencia (clave_rastreo, fecha_operacion) nulls not distinct
  where vigente and clave_rastreo is not null;
create index if not exists comprobantes_transferencia_casa_idx on public.comprobantes_transferencia (casa_id, creado_at desc);
create index if not exists comprobantes_transferencia_subido_idx on public.comprobantes_transferencia (subido_por, creado_at desc);
create index if not exists comprobantes_transferencia_rastreo_idx on public.comprobantes_transferencia (clave_rastreo) where clave_rastreo is not null;
create index if not exists comprobantes_transferencia_monto_idx on public.comprobantes_transferencia (monto, fecha_hora) where vigente;
create index if not exists comprobantes_transferencia_duplicado_idx on public.comprobantes_transferencia (duplicado_de) where duplicado_de is not null;
create index if not exists comprobantes_transferencia_metodo_idx on public.comprobantes_transferencia (metodo_pago_id) where metodo_pago_id is not null;

-- Lectura: Administración y Sistema Admin todo; cada quien sus propios escaneos. Nadie escribe por API.
alter table public.comprobantes_transferencia enable row level security;
revoke all on public.comprobantes_transferencia from anon, authenticated;
grant select on public.comprobantes_transferencia to authenticated;
drop policy if exists comprobantes_transferencia_ver on public.comprobantes_transferencia;
create policy comprobantes_transferencia_ver on public.comprobantes_transferencia for select to authenticated
  using ((select public.current_user_role()) in ('admin','owner') or subido_por = (select auth.uid()));

-- Motivo por el que un reporte quedó en revisión.
alter table public.reportes_pago add column if not exists motivo_revision text;
alter table public.reportes_pago drop constraint if exists reportes_pago_motivo_revision_check;
alter table public.reportes_pago add constraint reportes_pago_motivo_revision_check
  check (motivo_revision is null or motivo_revision in ('sin_escaneo','editado','escaner','cuenta'));

-- ---------------------------------------------------------------- límite de escaneos (costo de IA)
create table if not exists access_private.comprobantes_escaneo_uso (
  id bigint generated always as identity primary key,
  usuario_id uuid not null,
  creado_at timestamptz not null default now()
);
create index if not exists comprobantes_escaneo_uso_idx on access_private.comprobantes_escaneo_uso (usuario_id, creado_at desc);
alter table access_private.comprobantes_escaneo_uso enable row level security;

create or replace function public.comprobante_permitir_escaneo(p_usuario uuid, p_limite integer default 25)
 returns boolean language plpgsql volatile security definer set search_path = '' as $function$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('comprobante-uso:' || p_usuario::text, 0));
  delete from access_private.comprobantes_escaneo_uso where creado_at < now() - interval '2 days';
  if (select count(*) from access_private.comprobantes_escaneo_uso
       where usuario_id = p_usuario and creado_at > now() - interval '1 day')
     >= greatest(1, least(coalesce(p_limite, 25), 500)) then
    return false;
  end if;
  insert into access_private.comprobantes_escaneo_uso (usuario_id) values (p_usuario);
  return true;
end $function$;
revoke all on function public.comprobante_permitir_escaneo(uuid, integer) from public, anon, authenticated;
grant execute on function public.comprobante_permitir_escaneo(uuid, integer) to service_role;

-- ---------------------------------------------------------------- modo diagnóstico (sin guardar datos)
do $do$
begin
  if not exists (select 1 from vault.secrets where name = 'comprobantes_diagnostico_secret') then
    perform vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
      'comprobantes_diagnostico_secret', 'Prueba del escáner de comprobantes (escanear-comprobante, modo diagnóstico).');
  end if;
end $do$;

create or replace function public.comprobante_diagnostico_ok(p_secret text)
 returns boolean language sql stable security definer set search_path = '' as $function$
  select coalesce(length(p_secret) >= 32 and p_secret = (
    select decrypted_secret from vault.decrypted_secrets where name = 'comprobantes_diagnostico_secret' limit 1), false);
$function$;
revoke all on function public.comprobante_diagnostico_ok(text) from public, anon, authenticated;
grant execute on function public.comprobante_diagnostico_ok(text) to service_role;

-- ---------------------------------------------------------------- registro con detección de duplicados
create or replace function public.comprobante_registrar(p jsonb)
 returns jsonb language plpgsql volatile security definer set search_path = '' as $function$
declare
  r public.comprobantes_transferencia;
  v_prev public.comprobantes_transferencia;
  o record;
  v_reemplazar uuid[] := '{}';
  v_extra jsonb := '[]'::jsonb;
  v_casa text;
begin
  r := jsonb_populate_record(null::public.comprobantes_transferencia, p);
  if r.archivo_path is null or r.archivo_sha256 is null or r.decision is null or r.extraccion is null then
    raise exception 'Datos del escaneo incompletos.';
  end if;
  r.forense := coalesce(r.forense, '{}'::jsonb);
  r.tipo_operacion := coalesce(r.tipo_operacion, 'desconocido');
  r.estado_operacion := coalesce(r.estado_operacion, 'desconocido');
  r.es_comprobante := coalesce(r.es_comprobante, false);
  -- Escaneos del mismo archivo o de la misma clave de rastreo se atienden uno a la vez.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('comprobante-archivo:' || r.archivo_sha256, 0));
  if r.clave_rastreo is not null then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('comprobante-rastreo:' || r.clave_rastreo, 0));
  end if;

  -- El mismo archivo subido ya se analizó: se devuelve el mismo resultado (idempotente).
  select * into v_prev from public.comprobantes_transferencia where archivo_path = r.archivo_path;
  if v_prev.id is not null then
    if r.reporte_id is not null and v_prev.reporte_id is null
       and not exists (select 1 from public.comprobantes_transferencia where reporte_id = r.reporte_id) then
      update public.comprobantes_transferencia set reporte_id = r.reporte_id where id = v_prev.id;
    end if;
    return jsonb_build_object('id', v_prev.id, 'decision', v_prev.decision, 'riesgo', v_prev.riesgo,
      'duplicado', v_prev.duplicado_de is not null, 'hallazgos', v_prev.hallazgos, 'ya_analizado', true);
  end if;

  -- ¿Hay un comprobante vigente con el mismo archivo o la misma clave de rastreo y fecha?
  --  · Si está en un reporte pendiente o aprobado → duplicado: se rechaza.
  --  · Si nunca se usó, o su reporte se canceló o rechazó (no se aplicó dinero) → el nuevo lo reemplaza;
  --    si viene de otra casa o ya lo habían rechazado, pasa a revisión.
  for o in
    select c.id, c.casa_id, c.archivo_sha256 = r.archivo_sha256 as mismo_archivo, x.estado as estado_reporte
      from public.comprobantes_transferencia c
      left join public.reportes_pago x on x.id = c.reporte_id
     where c.vigente
       and (c.archivo_sha256 = r.archivo_sha256
            or (r.clave_rastreo is not null and c.clave_rastreo = r.clave_rastreo
                and c.fecha_operacion is not distinct from r.fecha_operacion))
     order by c.creado_at
     for update of c
  loop
    if o.estado_reporte in ('pendiente', 'aprobado') then
      if r.duplicado_de is null then
        r.duplicado_de := o.id;
        v_extra := v_extra || jsonb_build_array(jsonb_build_object('codigo', 'duplicado', 'nivel', 'error', 'bloquea', true,
          'mensaje', case when o.mismo_archivo then 'Este mismo comprobante ya se usó en otro pago.'
                          else 'Esta clave de rastreo ya se usó en otro pago.' end));
      end if;
    else
      v_reemplazar := v_reemplazar || o.id;
      if o.casa_id is distinct from r.casa_id and not v_extra @> '[{"codigo":"otra_casa"}]' then
        v_extra := v_extra || jsonb_build_array(jsonb_build_object('codigo', 'otra_casa', 'nivel', 'aviso', 'bloquea', true,
          'mensaje', 'Otra casa ya había subido este comprobante.'));
      elsif o.casa_id is not distinct from r.casa_id and o.estado_reporte = 'rechazado' and not v_extra @> '[{"codigo":"reenviado"}]' then
        v_extra := v_extra || jsonb_build_array(jsonb_build_object('codigo', 'reenviado', 'nivel', 'aviso', 'bloquea', true,
          'mensaje', 'Este comprobante ya se había enviado y la administración lo rechazó.'));
      end if;
    end if;
  end loop;
  if r.duplicado_de is null and cardinality(v_reemplazar) > 0 then
    update public.comprobantes_transferencia set vigente = false where id = any(v_reemplazar);
  end if;

  -- Duplicados "cercanos": no se rechazan, pero se revisan.
  if r.duplicado_de is null and r.clave_rastreo is not null and exists (
       select 1 from public.comprobantes_transferencia c
        where c.vigente and c.clave_rastreo = r.clave_rastreo
          and c.fecha_operacion is distinct from r.fecha_operacion) then
    v_extra := v_extra || jsonb_build_array(jsonb_build_object('codigo', 'rastreo_otra_fecha', 'nivel', 'error', 'bloquea', true,
      'mensaje', 'La misma clave de rastreo aparece en otro comprobante con otra fecha (posible alteración).'));
  end if;
  if r.duplicado_de is null and r.monto is not null and r.fecha_hora is not null and exists (
       select 1 from public.comprobantes_transferencia c
        where c.vigente and c.monto = r.monto
          and c.fecha_hora between r.fecha_hora - interval '2 minutes' and r.fecha_hora + interval '2 minutes'
          and c.clave_rastreo is distinct from r.clave_rastreo
          and c.archivo_sha256 <> r.archivo_sha256) then
    v_extra := v_extra || jsonb_build_array(jsonb_build_object('codigo', 'mismo_monto_hora', 'nivel', 'aviso', 'bloquea', true,
      'mensaje', 'Hay otro comprobante con el mismo monto y la misma hora (posible copia editada).'));
  end if;

  r.hallazgos := coalesce(r.hallazgos, '[]'::jsonb) || v_extra;
  if r.duplicado_de is not null then
    r.decision := 'rechazar'; r.riesgo := 'alto';
  elsif jsonb_array_length(v_extra) > 0 then
    r.decision := 'revisar';
    r.riesgo := case when exists (select 1 from jsonb_array_elements(v_extra) e where e->>'nivel' = 'error') then 'alto'
                     when r.riesgo = 'bajo' then 'medio' else r.riesgo end;
  end if;
  r.vigente := r.duplicado_de is null;
  r.id := gen_random_uuid();
  r.creado_at := now();
  insert into public.comprobantes_transferencia select (r).*;

  if r.duplicado_de is not null then
    select numero into v_casa from public.casas where id = r.casa_id;
    insert into public.notificaciones_push (user_id, titulo, mensaje, tipo, referencia, destino)
    select p.id, '🚫 Comprobante repetido',
      'Casa ' || coalesce(v_casa, '?') || ' subió un comprobante que ya se había usado'
        || coalesce(' (clave de rastreo ' || r.clave_rastreo || ')', '') || '. No se aprobará.',
      'pago_reportado', 'comprobante:' || r.id::text || ':' || p.id::text, 'cuotas'
    from public.profiles p
    where p.rol in ('admin','owner') and p.activo is true and coalesce(p.estado_registro, 'aprobado') = 'aprobado'
    on conflict do nothing;
  end if;

  return jsonb_build_object('id', r.id, 'decision', r.decision, 'riesgo', r.riesgo,
    'duplicado', r.duplicado_de is not null, 'hallazgos', r.hallazgos);
end $function$;
revoke all on function public.comprobante_registrar(jsonb) from public, anon, authenticated;
grant execute on function public.comprobante_registrar(jsonb) to service_role;

-- ---------------------------------------------------------------- reportar_pago con escaneo del servidor
drop function if exists public.reportar_pago(bigint[], bigint, text, numeric, text, date, text, text, jsonb);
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

  -- Análisis del servidor (escanear-comprobante). Sin él, el pago nunca se aprueba solo.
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
