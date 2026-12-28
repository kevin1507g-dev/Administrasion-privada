insert into auth.users values ('00000000-0000-0000-0000-00000000000a'),('00000000-0000-0000-0000-00000000000b'),
  ('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002'),('00000000-0000-0000-0000-000000000003');
insert into public.casas (id, numero) values ('10000000-0000-0000-0000-000000000001','7'),('10000000-0000-0000-0000-000000000002','12');
insert into public.profiles (id, nombre, rol, casa_id) values
  ('00000000-0000-0000-0000-00000000000a','Sistema Admin','owner',null),
  ('00000000-0000-0000-0000-00000000000b','Administración','admin',null),
  ('00000000-0000-0000-0000-000000000001','Residente Uno','residente','10000000-0000-0000-0000-000000000001'),
  ('00000000-0000-0000-0000-000000000002','Residente Dos','residente','10000000-0000-0000-0000-000000000002'),
  ('00000000-0000-0000-0000-000000000003','Residente Tres','residente','10000000-0000-0000-0000-000000000001');
insert into public.metodos_pago (id, nombre, banco, beneficiario, numero_cuenta, terminaciones) overriding system value values
  (1, 'BBVA Administración', 'BBVA', 'ADMINISTRACION PRIVADA', '012180001234567896', '{5678}'),
  (2, 'Santander', 'Santander', 'ADMINISTRACION PRIVADA', null, '{4321}');
insert into public.cuotas (concepto, monto, vencimiento, casa_id) values
  ('Enero', 60, '2027-01-31', '10000000-0000-0000-0000-000000000001'),
  ('Enero', 60, '2027-01-31', '10000000-0000-0000-0000-000000000002');
insert into storage.objects (bucket_id, name) select 'condominio-media', 'comprobantes/00000000-0000-0000-0000-00000000000' || u || '/aaaaaaaa-0000-0000-0000-0000000000' || lpad(n::text, 2, '0') || '.jpg'
  from unnest(array['1','2','3']) u, generate_series(1, 40) n;

-- Ayudante: registra un escaneo como lo haría la función escanear-comprobante.
create function public.t_reg(p_n int, p_u text, p_sha text, p_clave text, p_fecha date, p_monto numeric, p_fh timestamptz,
  p_dec text default 'auto', p_metodo bigint default 1, p_term text default '5678', p_folio text default null) returns jsonb
 language sql as $$
  select public.comprobante_registrar(jsonb_build_object(
    'archivo_path', 'comprobantes/00000000-0000-0000-0000-00000000000' || p_u || '/aaaaaaaa-0000-0000-0000-0000000000' || lpad(p_n::text, 2, '0') || '.jpg',
    'archivo_sha256', encode(sha256(convert_to(p_sha, 'UTF8')), 'hex'), 'archivo_tipo', 'image/jpeg', 'archivo_bytes', 1000,
    'subido_por', '00000000-0000-0000-0000-00000000000' || p_u,
    'casa_id', (select casa_id from public.profiles where id = ('00000000-0000-0000-0000-00000000000' || p_u)::uuid),
    'es_comprobante', true, 'tipo_operacion', 'spei', 'estado_operacion', 'liquidada',
    'monto', p_monto, 'moneda', 'MXN', 'fecha_hora', p_fh, 'fecha_operacion', p_fecha, 'clave_rastreo', p_clave,
    'cuenta_destino_terminacion', p_term, 'folio_operacion', p_folio, 'metodo_pago_id', p_metodo,
    'decision', p_dec, 'riesgo', case p_dec when 'auto' then 'bajo' else 'medio' end,
    'hallazgos', '[]'::jsonb, 'extraccion', '{"es_comprobante":true}'::jsonb, 'modelo', 'gpt-4.1', 'duracion_ms', 1500))
$$;
create function public.t_path(p_n int, p_u text) returns text language sql immutable as $$
  select 'comprobantes/00000000-0000-0000-0000-00000000000' || p_u || '/aaaaaaaa-0000-0000-0000-0000000000' || lpad(p_n::text, 2, '0') || '.jpg' $$;
create function public.t_ok(p_cond boolean, p_msg text) returns void language plpgsql as $$
begin
  if p_cond is not true then raise exception 'FALLA: %', p_msg; end if;
  raise notice 'ok  %', p_msg;
end $$;
