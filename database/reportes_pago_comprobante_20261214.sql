-- Reporte de pagos con comprobante (residente) y revisión por la administración.
-- El navegador del residente lee el comprobante (folio, monto, terminación, fecha); el servidor
-- valida que la terminación sea de una cuenta registrada por la administración, que el folio no
-- se haya usado y que el monto no supere el saldo. Al aprobar se registran los pagos.

-- 1) Terminaciones (últimos 4 dígitos) de las tarjetas/cuentas de la administración.
alter table public.metodos_pago add column if not exists terminaciones text[] not null default '{}';

create or replace function public.metodos_pago_normalizar_terminaciones()
returns trigger language plpgsql set search_path = '' as $$
declare v text[]; d text;
begin
  select coalesce(array_agg(distinct x order by x), '{}') into v
    from unnest(coalesce(new.terminaciones, '{}')) t(x) where x ~ '^[0-9]{4}$';
  -- La cuenta/CLABE/tarjeta completa también cuenta: sus últimos 4 dígitos.
  d := regexp_replace(coalesce(new.numero_cuenta, ''), '\D', '', 'g');
  if length(d) >= 10 and not (right(d, 4) = any(v)) then v := v || right(d, 4); end if;
  if coalesce(array_length(v, 1), 0) > 10 then raise exception 'Máximo 10 terminaciones por método de pago.'; end if;
  new.terminaciones := v;
  return new;
end $$;
drop trigger if exists metodos_pago_terminaciones on public.metodos_pago;
create trigger metodos_pago_terminaciones before insert or update of terminaciones, numero_cuenta
  on public.metodos_pago for each row execute function public.metodos_pago_normalizar_terminaciones();

-- 2) Reportes de pago.
create table if not exists public.reportes_pago (
  id uuid primary key default gen_random_uuid(),
  casa_id uuid not null references public.casas(id),
  residente_id uuid not null references public.profiles(id),
  cuota_ids bigint[] not null,
  metodo_pago_id bigint references public.metodos_pago(id) on delete set null,
  metodo_nombre text not null,
  folio text not null,
  folio_norm text not null,
  monto numeric(12,2) not null check (monto > 0),
  terminacion text not null check (terminacion ~ '^[0-9]{4}$'),
  fecha_pago date,
  comprobante_path text not null unique,
  texto_ocr text check (length(texto_ocr) <= 8000),
  detectado jsonb not null default '{}'::jsonb,
  editado_manual boolean not null default false,
  estado text not null default 'pendiente' check (estado in ('pendiente','aprobado','rechazado','cancelado')),
  motivo_rechazo text,
  pago_ids bigint[],
  revisado_por uuid references public.profiles(id),
  revisado_el timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists reportes_pago_folio_ux on public.reportes_pago (folio_norm)
  where estado in ('pendiente','aprobado');
create index if not exists reportes_pago_casa_idx on public.reportes_pago (casa_id, created_at desc);
create index if not exists reportes_pago_estado_idx on public.reportes_pago (estado, created_at desc);

alter table public.reportes_pago enable row level security;
revoke all on public.reportes_pago from anon, authenticated;
grant select on public.reportes_pago to authenticated;
drop policy if exists reportes_pago_admin_select on public.reportes_pago;
create policy reportes_pago_admin_select on public.reportes_pago for select to authenticated
  using (public.current_user_role() in ('admin','owner'));
drop policy if exists reportes_pago_residente_select on public.reportes_pago;
create policy reportes_pago_residente_select on public.reportes_pago for select to authenticated
  using (public.current_user_role() = 'residente' and casa_id = public.current_user_house_id());

-- 3) Comprobantes: bucket privado condominio-media, carpeta comprobantes/<uid>/<uuid>.<ext>.
drop policy if exists comprobante_pago_upload on storage.objects;
create policy comprobante_pago_upload on storage.objects for insert to authenticated with check (
  bucket_id = 'condominio-media'
  and name ~ ('^comprobantes/' || (select auth.uid())::text || '/[0-9a-f-]{36}[.](jpg|png|webp|pdf)$')
  and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.rol = 'residente'
              and p.activo is true and coalesce(p.estado_registro,'aprobado') = 'aprobado' and p.casa_id is not null));
drop policy if exists comprobante_pago_read on storage.objects;
create policy comprobante_pago_read on storage.objects for select to authenticated using (
  bucket_id = 'condominio-media' and (storage.foldername(name))[1] = 'comprobantes'
  and ((storage.foldername(name))[2] = (select auth.uid())::text
       or public.current_user_role() in ('admin','owner')));

create or replace function public.reporte_pago_folio_norm(p text)
returns text language sql immutable set search_path = '' as $$
  select lower(regexp_replace(coalesce(p, ''), '[^A-Za-z0-9]', '', 'g'))
$$;

-- 4) El residente reporta su pago.
create or replace function public.reportar_pago(
  p_cuota_ids bigint[], p_metodo_pago_id bigint, p_folio text, p_monto numeric, p_terminacion text,
  p_fecha date, p_comprobante_path text, p_texto_ocr text default null, p_detectado jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.profiles%rowtype; v_metodo public.metodos_pago%rowtype;
  v_folio text := btrim(coalesce(p_folio, '')); v_norm text; v_saldo numeric := 0; v_n int;
  v_id uuid; v_casa text; v_editado boolean;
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

  -- Cuotas: de su casa, vigentes, con saldo y sin otro reporte pendiente.
  v_n := coalesce(array_length(p_cuota_ids, 1), 0);
  if v_n < 1 or v_n > 12 or v_n <> (select count(distinct x) from unnest(p_cuota_ids) x) then
    raise exception 'Selecciona de 1 a 12 cuotas.';
  end if;
  if (select count(*) from public.cuotas q where q.id = any(p_cuota_ids) and q.casa_id = v_actor.casa_id
        and q.archivada is not true and q.estado is distinct from 'pagada') <> v_n then
    raise exception 'Alguna cuota no es de tu casa o ya está pagada. Actualiza la página.';
  end if;
  if exists (select 1 from public.reportes_pago r where r.estado = 'pendiente' and r.cuota_ids && p_cuota_ids) then
    raise exception 'Ya hay un reporte pendiente de revisión para alguna de estas cuotas.';
  end if;
  select coalesce(sum(q.monto - coalesce((select sum(p.monto) from public.pagos p where p.cuota_id = q.id), 0)), 0)
    into v_saldo from public.cuotas q where q.id = any(p_cuota_ids);

  if p_monto is null or p_monto <= 0 or p_monto <> round(p_monto, 2) then
    raise exception 'Escribe el monto del comprobante (máximo dos decimales).';
  end if;
  if p_monto > v_saldo + 0.009 then
    raise exception 'El monto ($%) supera el saldo de las cuotas seleccionadas ($%). Selecciona más cuotas o revisa el monto.',
      to_char(p_monto, 'FM9999999990.00'), to_char(v_saldo, 'FM9999999990.00');
  end if;

  -- Cuenta de la administración y terminación.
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

  -- Folio único (en reportes y en pagos ya registrados).
  if v_folio !~ '^[A-Za-z0-9][A-Za-z0-9 ./_-]{2,48}[A-Za-z0-9]$' then
    raise exception 'Escribe el folio, clave de rastreo o número de operación del comprobante (4 a 50 letras o números).';
  end if;
  v_norm := public.reporte_pago_folio_norm(v_folio);
  if length(v_norm) < 4 then raise exception 'El folio es demasiado corto.'; end if;
  if exists (select 1 from public.reportes_pago where folio_norm = v_norm and estado in ('pendiente','aprobado'))
     or exists (select 1 from public.pagos where public.reporte_pago_folio_norm(referencia) = v_norm) then
    raise exception 'Este folio ya fue reportado o registrado. Si crees que es un error, acude a la administración.';
  end if;

  if p_fecha is not null and (p_fecha > current_date + 1 or p_fecha < current_date - 365) then
    raise exception 'La fecha del pago no es válida.';
  end if;

  -- Comprobante subido por el mismo residente.
  if coalesce(p_comprobante_path, '') !~ ('^comprobantes/' || v_actor.id::text || '/[0-9a-f-]{36}[.](jpg|png|webp|pdf)$')
     or not exists (select 1 from storage.objects o where o.bucket_id = 'condominio-media' and o.name = p_comprobante_path) then
    raise exception 'Sube la foto o PDF del comprobante.';
  end if;

  v_editado := not (coalesce(p_detectado->>'folio','') = v_folio
     and coalesce(p_detectado->>'terminacion','') = p_terminacion
     and (p_detectado->>'monto') ~ '^[0-9]+([.][0-9]+)?$' and abs((p_detectado->>'monto')::numeric - p_monto) < 0.01);

  insert into public.reportes_pago (casa_id, residente_id, cuota_ids, metodo_pago_id, metodo_nombre, folio, folio_norm,
    monto, terminacion, fecha_pago, comprobante_path, texto_ocr, detectado, editado_manual)
  values (v_actor.casa_id, v_actor.id, p_cuota_ids, v_metodo.id, v_metodo.nombre, v_folio, v_norm,
    p_monto, p_terminacion, p_fecha, p_comprobante_path, left(p_texto_ocr, 8000),
    jsonb_build_object('folio', left(p_detectado->>'folio', 60), 'monto', left(p_detectado->>'monto', 20),
      'terminacion', left(p_detectado->>'terminacion', 4), 'fecha', left(p_detectado->>'fecha', 10)),
    v_editado)
  returning id into v_id;

  select numero into v_casa from public.casas where id = v_actor.casa_id;
  insert into public.notificaciones_push (user_id, titulo, mensaje, tipo, referencia, destino)
  select p.id, '📥 Pago reportado',
    'Casa ' || coalesce(v_casa, '?') || ' reportó un pago de $' || to_char(p_monto, 'FM9999999990.00') || ' (folio ' || v_folio || ').',
    'pago_reportado', 'reporte_pago:' || v_id::text || ':' || p.id::text, 'cuotas'
  from public.profiles p
  where p.rol in ('admin','owner') and p.activo is true and coalesce(p.estado_registro,'aprobado') = 'aprobado'
  on conflict do nothing;

  return jsonb_build_object('ok', true, 'id', v_id, 'editado_manual', v_editado);
end $$;

-- 5) El residente cancela su reporte pendiente.
create or replace function public.cancelar_reporte_pago(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  update public.reportes_pago set estado = 'cancelado', revisado_el = now()
   where id = p_id and residente_id = auth.uid() and estado = 'pendiente';
  if not found then raise exception 'El reporte ya fue revisado o no es tuyo.'; end if;
  return jsonb_build_object('ok', true);
end $$;

-- 6) La administración aprueba (registra los pagos) o rechaza con motivo.
create or replace function public.resolver_reporte_pago(p_id uuid, p_aprobar boolean, p_motivo text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.profiles%rowtype; r public.reportes_pago%rowtype; q record;
  v_resto numeric; v_saldo numeric; v_monto numeric; v_pid bigint; v_ids bigint[] := '{}';
  v_i int := 0; v_n int; v_ref text;
begin
  select * into v_actor from public.profiles where id = auth.uid();
  if v_actor.id is null or v_actor.rol not in ('admin','owner') or v_actor.activo is not true
     or coalesce(v_actor.estado_registro,'aprobado') <> 'aprobado' then
    raise exception 'Solo la administración puede revisar reportes de pago.' using errcode = '42501';
  end if;
  select * into r from public.reportes_pago where id = p_id for update;
  if r.id is null then raise exception 'El reporte no existe.'; end if;
  if r.estado <> 'pendiente' then raise exception 'Este reporte ya fue revisado (%).', r.estado; end if;

  if not coalesce(p_aprobar, false) then
    if length(btrim(coalesce(p_motivo, ''))) < 3 then raise exception 'Escribe el motivo del rechazo.'; end if;
    update public.reportes_pago set estado = 'rechazado', motivo_rechazo = left(btrim(p_motivo), 300),
      revisado_por = v_actor.id, revisado_el = now() where id = r.id;
    insert into public.notificaciones_push (user_id, titulo, mensaje, tipo, referencia, destino)
    values (r.residente_id, '❌ Reporte de pago rechazado',
      'Tu reporte de $' || to_char(r.monto, 'FM9999999990.00') || ' (folio ' || r.folio || ') fue rechazado: ' || left(btrim(p_motivo), 200),
      'pago_reporte_rechazado', 'reporte_pago:' || r.id::text, 'cuotas')
    on conflict do nothing;
    return jsonb_build_object('ok', true, 'estado', 'rechazado');
  end if;

  -- Aplicar el monto a las cuotas, de la más antigua a la más reciente.
  v_resto := r.monto;
  select count(*) into v_n from public.cuotas c where c.id = any(r.cuota_ids)
    and c.monto - coalesce((select sum(p.monto) from public.pagos p where p.cuota_id = c.id), 0) > 0.009;
  for q in select c.* from public.cuotas c where c.id = any(r.cuota_ids) order by c.vencimiento nulls last, c.id for update loop
    exit when v_resto <= 0.009;
    select q.monto - coalesce(sum(p.monto), 0) into v_saldo from public.pagos p where p.cuota_id = q.id;
    continue when v_saldo <= 0.009;
    v_monto := least(v_saldo, v_resto);
    v_i := v_i + 1;
    v_ref := case when v_n > 1 then r.folio || ' (' || v_i || '/' || v_n || ')' else r.folio end;
    insert into public.pagos (cuota_id, casa_id, residente_id, monto, metodo, referencia, fecha, registro_solicitud_uuid)
    values (q.id, q.casa_id, q.residente_id, v_monto, r.metodo_nombre, v_ref, coalesce(r.fecha_pago, current_date), gen_random_uuid())
    returning id into v_pid;
    v_ids := v_ids || v_pid;
    v_resto := v_resto - v_monto;
  end loop;
  if v_i = 0 then raise exception 'Las cuotas de este reporte ya están pagadas. Recházalo con ese motivo.'; end if;
  if v_resto > 0.009 then
    raise exception 'El monto supera el saldo actual de las cuotas por $%. Recházalo o registra el excedente a mano.',
      to_char(v_resto, 'FM9999999990.00');
  end if;
  update public.reportes_pago set estado = 'aprobado', pago_ids = v_ids, revisado_por = v_actor.id, revisado_el = now()
   where id = r.id;
  return jsonb_build_object('ok', true, 'estado', 'aprobado', 'pagos', to_jsonb(v_ids));
end $$;

revoke all on function public.reportar_pago(bigint[],bigint,text,numeric,text,date,text,text,jsonb) from public, anon;
revoke all on function public.cancelar_reporte_pago(uuid) from public, anon;
revoke all on function public.resolver_reporte_pago(uuid,boolean,text) from public, anon;
grant execute on function public.reportar_pago(bigint[],bigint,text,numeric,text,date,text,text,jsonb) to authenticated;
grant execute on function public.cancelar_reporte_pago(uuid) to authenticated;
grant execute on function public.resolver_reporte_pago(uuid,boolean,text) to authenticated;
