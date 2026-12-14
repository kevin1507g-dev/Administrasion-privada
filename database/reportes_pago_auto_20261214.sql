-- Reportes de pago v2: aprobación automática, adelanto de mensualidades, rechazo automático por
-- folio repetido y reversión de un pago aprobado.
alter table public.reportes_pago
  add column if not exists aprobado_auto boolean not null default false,
  add column if not exists rechazo_auto boolean not null default false,
  add column if not exists aplicacion jsonb,
  add column if not exists revertido_por uuid references public.profiles(id),
  add column if not exists revertido_el timestamptz;

-- Silenciar los avisos "Nueva cuota" / "Pago registrado" mientras se aplica un reporte
-- (se manda un solo resumen al residente).
create or replace function public.notificar_nueva_cuota()
returns trigger language plpgsql security definer set search_path to 'public' as $function$
begin
  if coalesce(current_setting('app.reporte_pago_silencio', true), '') = '1' then return new; end if;
  insert into public.notificaciones_push (user_id, titulo, mensaje, tipo, referencia, destino)
  select p.id, '🧾 Nueva cuota',
    'Se agregó una nueva cuota de $' || trim(to_char(new.monto, '999999990.00'))
      || ' por ' || coalesce(new.concepto, 'mantenimiento')
      || '. Vence el ' || to_char(new.vencimiento, 'DD/MM/YYYY') || '.',
    'nueva_cuota', 'cuota:' || new.id::text || ':' || p.id::text, 'cuotas'
  from public.profiles p
  where p.rol = 'residente' and p.activo = true and coalesce(p.estado_registro,'aprobado') = 'aprobado'
    and ((new.casa_id is not null and p.casa_id = new.casa_id) or (new.casa_id is null and p.id = new.residente_id))
  on conflict do nothing;
  return new;
end;
$function$;

create or replace function public.notificar_pago_registrado()
returns trigger language plpgsql security definer set search_path to 'public' as $function$
begin
  if coalesce(current_setting('app.reporte_pago_silencio', true), '') = '1' then return new; end if;
  insert into public.notificaciones_push (user_id, titulo, mensaje, tipo, referencia, destino)
  select p.id, '💰 Pago registrado',
    'Se registró un pago de $' || trim(to_char(new.monto, '999999990.00')) || ' para tu casa.',
    'pago_registrado', 'pago:' || new.id::text || ':' || p.id::text, 'pagos'
  from public.profiles p
  where p.casa_id = new.casa_id and p.rol = 'residente' and p.activo = true
    and coalesce(p.estado_registro,'aprobado') = 'aprobado'
  on conflict do nothing;
  return new;
end;
$function$;

-- Plan (y ejecución) de un pago: primero la deuda (cuotas elegidas, luego la más antigua),
-- después mensualidades adelantadas con la cuota del cobro automático (máximo 24).
create or replace function access_private.reporte_pago_aplicar(
  p_casa uuid, p_monto numeric, p_cuota_ids bigint[], p_ejecutar boolean,
  p_residente uuid default null, p_folio text default null, p_metodo text default null, p_fecha date default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  q record; cfg record; v_resto numeric := p_monto; v_m numeric;
  d_cuota bigint[] := '{}'; d_monto numeric[] := '{}'; d_conc text[] := '{}';
  a_per date[] := '{}'; a_monto numeric[] := '{}';
  v_ph date; v_per date; v_fin date; v_nuevo_ph date; v_iter int := 0; v_n int; v_i int := 0;
  v_cid bigint; v_pid bigint; v_pagos bigint[] := '{}'; v_creadas bigint[] := '{}'; v_concepto text;
  v_ref text; v_deuda numeric := 0;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('reporte-pago:' || p_casa::text, 0));
  for q in
    select c.id, c.concepto, c.monto - coalesce((select sum(p.monto) from public.pagos p where p.cuota_id = c.id), 0) as saldo
      from public.cuotas c
     where c.casa_id = p_casa and c.archivada is not true and c.estado is distinct from 'pagada'
     order by (c.id = any(coalesce(p_cuota_ids, '{}'))) desc, c.vencimiento nulls last, c.id
     for update of c
  loop
    continue when q.saldo <= 0.009;
    v_deuda := v_deuda + q.saldo;
    continue when v_resto <= 0.009;
    v_m := least(q.saldo, v_resto);
    d_cuota := d_cuota || q.id; d_monto := d_monto || v_m; d_conc := d_conc || q.concepto;
    v_resto := v_resto - v_m;
  end loop;

  select monto, concepto_base, dia_vencimiento into cfg from public.config_cobro_automatico where id = 1;
  select pagado_hasta into v_ph from public.casas where id = p_casa for update;
  v_nuevo_ph := v_ph;
  if v_resto > 0.009 and coalesce(cfg.monto, 0) > 0 then
    v_per := date_trunc('month', current_date)::date;
    if v_ph is not null then
      -- Meses cubiertos: los que terminan en o antes de pagado_hasta.
      v_per := greatest(v_per, case when v_ph >= (date_trunc('month', v_ph) + interval '1 month - 1 day')::date
                                    then (date_trunc('month', v_ph) + interval '1 month')::date
                                    else date_trunc('month', v_ph)::date end);
    end if;
    while v_resto > 0.009 and coalesce(array_length(a_per, 1), 0) < 24 and v_iter < 60 loop
      v_iter := v_iter + 1;
      v_concepto := cfg.concepto_base || ' ' || to_char(v_per, 'YYYY-MM');
      if exists (select 1 from public.cuotas c where c.casa_id = p_casa and (c.cobro_automatico_periodo = v_per
          or lower(regexp_replace(btrim(c.concepto), '[[:space:]]+', ' ', 'g')) = lower(regexp_replace(btrim(v_concepto), '[[:space:]]+', ' ', 'g')))) then
        v_per := (v_per + interval '1 month')::date; continue;
      end if;
      v_m := least(cfg.monto, v_resto);
      a_per := a_per || v_per; a_monto := a_monto || v_m;
      v_resto := v_resto - v_m;
      if v_m >= cfg.monto - 0.009 then v_nuevo_ph := greatest(coalesce(v_nuevo_ph, '-infinity'::date), (v_per + interval '1 month - 1 day')::date); end if;
      v_per := (v_per + interval '1 month')::date;
    end loop;
  end if;

  if p_ejecutar and v_resto <= 0.009 then
    perform set_config('app.reporte_pago_silencio', '1', true);
    v_n := coalesce(array_length(d_cuota, 1), 0) + coalesce(array_length(a_per, 1), 0);
    for k in 1 .. coalesce(array_length(d_cuota, 1), 0) loop
      v_i := v_i + 1;
      v_ref := case when v_n > 1 then p_folio || ' (' || v_i || '/' || v_n || ')' else p_folio end;
      insert into public.pagos (cuota_id, residente_id, monto, metodo, referencia, fecha, registro_solicitud_uuid)
      values (d_cuota[k], p_residente, d_monto[k], p_metodo, v_ref, coalesce(p_fecha, current_date), gen_random_uuid())
      returning id into v_pid;
      v_pagos := v_pagos || v_pid;
    end loop;
    for k in 1 .. coalesce(array_length(a_per, 1), 0) loop
      v_i := v_i + 1;
      insert into public.cuotas (casa_id, residente_id, concepto, monto, vencimiento, estado, cobro_automatico_periodo)
      values (p_casa, null, cfg.concepto_base || ' ' || to_char(a_per[k], 'YYYY-MM'), cfg.monto,
              a_per[k] + (coalesce(cfg.dia_vencimiento, 10) - 1), 'pendiente', a_per[k])
      returning id into v_cid;
      v_creadas := v_creadas || v_cid;
      v_ref := case when v_n > 1 then p_folio || ' (' || v_i || '/' || v_n || ')' else p_folio end;
      insert into public.pagos (cuota_id, residente_id, monto, metodo, referencia, fecha, registro_solicitud_uuid)
      values (v_cid, p_residente, a_monto[k], p_metodo, v_ref, coalesce(p_fecha, current_date), gen_random_uuid())
      returning id into v_pid;
      v_pagos := v_pagos || v_pid;
    end loop;
    if v_nuevo_ph is distinct from v_ph then
      update public.casas set pagado_hasta = v_nuevo_ph where id = p_casa;
    end if;
    perform set_config('app.reporte_pago_silencio', '', true);
  end if;

  return jsonb_build_object(
    'deuda', round(v_deuda, 2),
    'sobrante', round(greatest(v_resto, 0), 2),
    'cuota_mensual', cfg.monto,
    'pagos_deuda', coalesce((select jsonb_agg(jsonb_build_object('cuota_id', d_cuota[k], 'monto', d_monto[k], 'concepto', d_conc[k]))
                     from generate_subscripts(d_cuota, 1) k), '[]'::jsonb),
    'adelantos', coalesce((select jsonb_agg(jsonb_build_object('periodo', a_per[k], 'monto', a_monto[k], 'completo', a_monto[k] >= cfg.monto - 0.009))
                     from generate_subscripts(a_per, 1) k), '[]'::jsonb),
    'pagado_hasta_anterior', v_ph,
    'pagado_hasta_nuevo', v_nuevo_ph,
    'pago_ids', to_jsonb(v_pagos),
    'cuotas_creadas', to_jsonb(v_creadas));
end $$;
revoke all on function access_private.reporte_pago_aplicar(uuid,numeric,bigint[],boolean,uuid,text,text,date) from public, anon, authenticated;

-- Resumen para el residente: deuda, cuota mensual y hasta cuándo está cubierto.
create or replace function public.reporte_pago_resumen()
returns jsonb language plpgsql security definer set search_path = '' stable as $$
declare v_casa uuid; r jsonb;
begin
  select casa_id into v_casa from public.profiles
   where id = auth.uid() and rol = 'residente' and activo is true and coalesce(estado_registro,'aprobado') = 'aprobado';
  if v_casa is null then raise exception 'Solo residentes con casa asignada.'; end if;
  select jsonb_build_object(
    'deuda', coalesce((select round(sum(c.monto - coalesce((select sum(p.monto) from public.pagos p where p.cuota_id = c.id), 0)), 2)
                 from public.cuotas c where c.casa_id = v_casa and c.archivada is not true and c.estado is distinct from 'pagada'), 0),
    'cuota_mensual', (select monto from public.config_cobro_automatico where id = 1),
    'pagado_hasta', (select pagado_hasta from public.casas where id = v_casa),
    'max_adelanto', 24) into r;
  return r;
end $$;

-- El residente reporta su pago: se aprueba solo si los datos se leyeron del comprobante sin
-- cambios; un folio repetido se rechaza solo.
create or replace function public.reportar_pago(
  p_cuota_ids bigint[], p_metodo_pago_id bigint, p_folio text, p_monto numeric, p_terminacion text,
  p_fecha date, p_comprobante_path text, p_texto_ocr text default null, p_detectado jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.profiles%rowtype; v_metodo public.metodos_pago%rowtype;
  v_folio text := btrim(coalesce(p_folio, '')); v_norm text; v_n int;
  v_id uuid; v_casa text; v_editado boolean; v_plan jsonb; v_estado text; v_motivo text; v_cuotas bigint[];
  v_det jsonb; v_resumen text; v_adel int;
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

  v_editado := not (coalesce(p_detectado->>'folio','') = v_folio
     and coalesce(p_detectado->>'terminacion','') = p_terminacion
     and (p_detectado->>'monto') ~ '^[0-9]+([.][0-9]+)?$' and abs((p_detectado->>'monto')::numeric - p_monto) < 0.01);
  v_det := jsonb_build_object('folio', left(p_detectado->>'folio', 60), 'monto', left(p_detectado->>'monto', 20),
      'terminacion', left(p_detectado->>'terminacion', 4), 'fecha', left(p_detectado->>'fecha', 10));
  select numero into v_casa from public.casas where id = v_actor.casa_id;

  -- Folio repetido: se guarda como rechazado automáticamente.
  if exists (select 1 from public.reportes_pago where folio_norm = v_norm and estado in ('pendiente','aprobado'))
     or exists (select 1 from public.pagos where public.reporte_pago_folio_norm(referencia) = v_norm
                  or public.reporte_pago_folio_norm(regexp_replace(coalesce(referencia,''), ' \([0-9]+/[0-9]+\)$', '')) = v_norm) then
    v_motivo := 'Folio repetido: ya se usó en otro pago o reporte.';
    insert into public.reportes_pago (casa_id, residente_id, cuota_ids, metodo_pago_id, metodo_nombre, folio, folio_norm,
      monto, terminacion, fecha_pago, comprobante_path, texto_ocr, detectado, editado_manual, estado, motivo_rechazo,
      rechazo_auto, revisado_el)
    values (v_actor.casa_id, v_actor.id, v_cuotas, v_metodo.id, v_metodo.nombre, v_folio, v_norm, p_monto, p_terminacion,
      p_fecha, p_comprobante_path, left(p_texto_ocr, 8000), v_det, v_editado, 'rechazado', v_motivo, true, now())
    returning id into v_id;
    insert into public.notificaciones_push (user_id, titulo, mensaje, tipo, referencia, destino)
    select p.id, '🚫 Folio repetido rechazado',
      'Casa ' || coalesce(v_casa, '?') || ' intentó reportar $' || to_char(p_monto, 'FM9999999990.00') || ' con el folio ' || v_folio || ', que ya estaba usado.',
      'pago_reportado', 'reporte_pago:' || v_id::text || ':' || p.id::text, 'cuotas'
    from public.profiles p
    where p.rol in ('admin','owner') and p.activo is true and coalesce(p.estado_registro,'aprobado') = 'aprobado'
    on conflict do nothing;
    return jsonb_build_object('ok', true, 'id', v_id, 'estado', 'rechazado', 'motivo', v_motivo);
  end if;

  -- ¿Alcanza para aplicar todo? (deuda + hasta 24 mensualidades adelantadas)
  v_plan := access_private.reporte_pago_aplicar(v_actor.casa_id, p_monto, v_cuotas, false);
  if (v_plan->>'sobrante')::numeric > 0.009 then
    if coalesce((v_plan->>'cuota_mensual')::numeric, 0) <= 0 then
      raise exception 'Tu pago ($%) es mayor que tu deuda ($%) y la administración no tiene configurada la cuota mensual para adelantar. Revisa el monto.',
        to_char(p_monto, 'FM9999999990.00'), to_char((v_plan->>'deuda')::numeric, 'FM9999999990.00');
    end if;
    raise exception 'Tu pago supera tu deuda más 24 mensualidades adelantadas. Revisa el monto o acude a la administración.';
  end if;

  v_estado := case when v_editado then 'pendiente' else 'aprobado' end;
  insert into public.reportes_pago (casa_id, residente_id, cuota_ids, metodo_pago_id, metodo_nombre, folio, folio_norm,
    monto, terminacion, fecha_pago, comprobante_path, texto_ocr, detectado, editado_manual, estado)
  values (v_actor.casa_id, v_actor.id, v_cuotas, v_metodo.id, v_metodo.nombre, v_folio, v_norm,
    p_monto, p_terminacion, p_fecha, p_comprobante_path, left(p_texto_ocr, 8000), v_det, v_editado, 'pendiente')
  returning id into v_id;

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
      || case when v_estado = 'aprobado' then ' Verifica en tu banco; puedes rechazarlo si no llegó.'
              else ' El residente corrigió datos a mano: revísalo.' end,
    'pago_reportado', 'reporte_pago:' || v_id::text || ':' || p.id::text, 'cuotas'
  from public.profiles p
  where p.rol in ('admin','owner') and p.activo is true and coalesce(p.estado_registro,'aprobado') = 'aprobado'
  on conflict do nothing;

  return jsonb_build_object('ok', true, 'id', v_id, 'estado', v_estado, 'editado_manual', v_editado,
    'aplicacion', case when v_estado = 'aprobado' then v_plan end);
end $$;

-- Administración: aprobar/rechazar un pendiente; Owner también puede rechazar un aprobado
-- (se revierten los pagos, las mensualidades adelantadas y "pagado hasta").
create or replace function public.resolver_reporte_pago(p_id uuid, p_aprobar boolean, p_motivo text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.profiles%rowtype; r public.reportes_pago%rowtype; v_plan jsonb; v_motivo text := left(btrim(coalesce(p_motivo, '')), 300);
  v_ph date; v_ant date; v_nuevo date;
begin
  select * into v_actor from public.profiles where id = auth.uid();
  if v_actor.id is null or v_actor.rol not in ('admin','owner') or v_actor.activo is not true
     or coalesce(v_actor.estado_registro,'aprobado') <> 'aprobado' then
    raise exception 'Solo la administración puede revisar reportes de pago.' using errcode = '42501';
  end if;
  select * into r from public.reportes_pago where id = p_id for update;
  if r.id is null then raise exception 'El reporte no existe.'; end if;

  if r.estado = 'aprobado' then
    if coalesce(p_aprobar, false) then raise exception 'Este pago ya está aprobado.'; end if;
    if v_actor.rol <> 'owner' then
      raise exception 'Solo Sistema Admin puede rechazar un pago ya registrado (implica eliminar pagos).' using errcode = '42501';
    end if;
    if length(v_motivo) < 3 then raise exception 'Escribe el motivo del rechazo.'; end if;
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('reporte-pago:' || r.casa_id::text, 0));
    delete from public.pagos where id = any(coalesce(r.pago_ids, '{}'));
    -- Mensualidades creadas por este pago: se eliminan si ya no tienen pagos.
    delete from public.cuotas c
     where c.id in (select jsonb_array_elements_text(coalesce(r.aplicacion->'cuotas_creadas', '[]'))::bigint)
       and not exists (select 1 from public.pagos p where p.cuota_id = c.id);
    v_ant := (r.aplicacion->>'pagado_hasta_anterior')::date;
    v_nuevo := (r.aplicacion->>'pagado_hasta_nuevo')::date;
    select pagado_hasta into v_ph from public.casas where id = r.casa_id for update;
    if v_nuevo is distinct from v_ant and v_ph is not distinct from v_nuevo then
      update public.casas set pagado_hasta = v_ant where id = r.casa_id;
    end if;
    update public.reportes_pago set estado = 'rechazado', motivo_rechazo = v_motivo,
      revertido_por = v_actor.id, revertido_el = now(), revisado_por = v_actor.id, revisado_el = now() where id = r.id;
  elsif r.estado = 'pendiente' then
    if coalesce(p_aprobar, false) then
      v_plan := access_private.reporte_pago_aplicar(r.casa_id, r.monto, r.cuota_ids, false);
      if (v_plan->>'sobrante')::numeric > 0.009 then
        raise exception 'El monto supera la deuda actual y lo que se puede adelantar (sobran $%). Recházalo o registra el excedente a mano.',
          to_char((v_plan->>'sobrante')::numeric, 'FM9999999990.00');
      end if;
      v_plan := access_private.reporte_pago_aplicar(r.casa_id, r.monto, r.cuota_ids, true, r.residente_id, r.folio, r.metodo_nombre, r.fecha_pago);
      update public.reportes_pago set estado = 'aprobado', aplicacion = v_plan,
        pago_ids = array(select jsonb_array_elements_text(v_plan->'pago_ids')::bigint),
        revisado_por = v_actor.id, revisado_el = now() where id = r.id;
      insert into public.notificaciones_push (user_id, titulo, mensaje, tipo, referencia, destino)
      values (r.residente_id, '✅ Pago aprobado',
        'La administración aprobó tu pago de $' || to_char(r.monto, 'FM9999999990.00') || ' (folio ' || r.folio || ').',
        'pago_registrado', 'reporte_pago:' || r.id::text || ':aprobado', 'cuotas')
      on conflict do nothing;
      return jsonb_build_object('ok', true, 'estado', 'aprobado', 'aplicacion', v_plan);
    end if;
    if length(v_motivo) < 3 then raise exception 'Escribe el motivo del rechazo.'; end if;
    update public.reportes_pago set estado = 'rechazado', motivo_rechazo = v_motivo,
      revisado_por = v_actor.id, revisado_el = now() where id = r.id;
  else
    raise exception 'Este reporte ya fue revisado (%).', r.estado;
  end if;

  insert into public.notificaciones_push (user_id, titulo, mensaje, tipo, referencia, destino)
  values (r.residente_id, '❌ Pago rechazado',
    'Tu pago de $' || to_char(r.monto, 'FM9999999990.00') || ' (folio ' || r.folio || ') fue rechazado: ' || left(v_motivo, 200),
    'pago_reporte_rechazado', 'reporte_pago:' || r.id::text || ':rechazado', 'cuotas')
  on conflict do nothing;
  return jsonb_build_object('ok', true, 'estado', 'rechazado', 'revertido', r.estado = 'aprobado');
end $$;

revoke all on function public.reporte_pago_resumen() from public, anon;
grant execute on function public.reporte_pago_resumen() to authenticated;
revoke all on function public.reportar_pago(bigint[],bigint,text,numeric,text,date,text,text,jsonb) from public, anon;
grant execute on function public.reportar_pago(bigint[],bigint,text,numeric,text,date,text,text,jsonb) to authenticated;
revoke all on function public.resolver_reporte_pago(uuid,boolean,text) from public, anon;
grant execute on function public.resolver_reporte_pago(uuid,boolean,text) to authenticated;
