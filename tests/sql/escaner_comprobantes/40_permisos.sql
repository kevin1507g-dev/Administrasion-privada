do $$ begin perform t_ok(true, 'permisos:'); end $$;
set role authenticated;
select t_como('1');
do $$ declare n int; m int; begin
  select count(*), count(*) filter (where subido_por <> auth.uid()) into n, m from comprobantes_transferencia;
  perform t_ok(n > 0 and m = 0, 'S1 residente ve solo sus escaneos (' || n || ')');
  begin insert into comprobantes_transferencia (archivo_path) values ('x'); perform t_ok(false, 'S2');
  exception when insufficient_privilege then perform t_ok(true, 'S2 residente no puede insertar'); end;
  begin update comprobantes_transferencia set decision = 'auto'; perform t_ok(false, 'S3');
  exception when insufficient_privilege then perform t_ok(true, 'S3 residente no puede modificar'); end;
  begin delete from comprobantes_transferencia; perform t_ok(false, 'S4');
  exception when insufficient_privilege then perform t_ok(true, 'S4 residente no puede borrar'); end;
  begin perform comprobante_registrar('{}'); perform t_ok(false, 'S5');
  exception when insufficient_privilege then perform t_ok(true, 'S5 residente no puede registrar escaneos'); end;
  begin perform comprobante_permitir_escaneo(auth.uid(), 500); perform t_ok(false, 'S6');
  exception when insufficient_privilege then perform t_ok(true, 'S6 residente no puede tocar su límite'); end;
  begin perform comprobante_diagnostico_ok('x'); perform t_ok(false, 'S7');
  exception when insufficient_privilege then perform t_ok(true, 'S7 residente no puede probar el secreto'); end;
end $$;
select t_como('b');
do $$ declare n int; begin
  select count(*) into n from comprobantes_transferencia;
  perform t_ok(n = (select count(*) from t_esc) + 7 or n > 10, 'S8 la administración ve todos (' || n || ')');
end $$;
reset role;
set role anon;
do $$ begin
  begin perform 1 from comprobantes_transferencia; perform t_ok(false, 'S9');
  exception when insufficient_privilege then perform t_ok(true, 'S9 anónimo no ve nada'); end;
  begin perform public.reportar_pago('{}', 1, 'x', 1, '1234', null, 'x'); perform t_ok(false, 'S10');
  exception when insufficient_privilege then perform t_ok(true, 'S10 anónimo no puede reportar'); end;
end $$;
reset role;
select decrypted_secret as secreto from vault.decrypted_secrets where name = 'comprobantes_diagnostico_secret' \gset
set role service_role;
select set_config('t.secreto', :'secreto', false) \g /dev/null
do $$ declare u uuid := '00000000-0000-0000-0000-000000000002'; s text := current_setting('t.secreto'); begin
  perform t_ok(comprobante_permitir_escaneo(u, 2) and comprobante_permitir_escaneo(u, 2) and not comprobante_permitir_escaneo(u, 2), 'S11 límite diario de escaneos (2 de 2)');
  perform t_ok(length(s) = 64 and s ~ '^[0-9a-f]{64}$' and comprobante_diagnostico_ok(s) and not comprobante_diagnostico_ok(s || 'x')
     and not comprobante_diagnostico_ok(null) and not comprobante_diagnostico_ok(''), 'S12 secreto de diagnóstico (64 hex) solo con el valor exacto');
end $$;
reset role;
