#!/bin/bash
# Pruebas de las migraciones database/escaner_comprobantes_20261228.sql y reporte_pago_solo_comprobante_20261228.sql
# en un PostgreSQL LOCAL (15 o más).
# No toca producción: crea una base temporal con la estructura de las tablas reales (00_base.sql),
# aplica la migración dos veces y corre los escenarios (registro, duplicados, reportar_pago, permisos
# y carreras simultáneas).
#   PGHOST=/var/run/postgresql PGPORT=5432 PGUSER=postgres tests/sql/escaner_comprobantes/correr.sh
set -u
DIR="$(cd "$(dirname "$0")" && pwd)"; RAIZ="$DIR/../../.."
BASE="${BASE:-prueba_escaner_$$}"
P="psql -X -q -v ON_ERROR_STOP=1"
Q="psql -X -q -At -d $BASE"
salida=$(mktemp); trap 'rm -f "$salida"; psql -X -q -c "drop database if exists $BASE" >/dev/null 2>&1' EXIT
$P -c "create database $BASE" || exit 1
$P -d "$BASE" -f "$DIR/00_base.sql" -f "$DIR/01_viejo.sql" || exit 1
for m in escaner_comprobantes_20261228 reporte_pago_solo_comprobante_20261228; do
 for i in 1 2; do $P -d "$BASE" -1 -f "$RAIZ/database/$m.sql" >/dev/null 2>&1 || { echo "FALLA: $m no se aplicó (vuelta $i)"; exit 1; }; done
done
echo "ok  migraciones aplicadas dos veces"
$P -d "$BASE" -f "$DIR/10_datos.sql" || exit 1
for f in 20_registrar 30_reportar 40_permisos; do $P -d "$BASE" -f "$DIR/$f.sql" >>"$salida" 2>&1 || true; done
# Carrera 1: dos casas registran el mismo archivo a la vez → uno vigente, el otro a revisión.
( $Q -c "begin; select t_reg(30, '1', 'carrera-1', 'CARRERA0000001', '2026-12-27', 60, '2026-12-27 18:00:00+00'); select pg_sleep(1); commit;" >/dev/null 2>&1 & )
sleep 0.3
b=$($Q -c "select t_reg(31, '2', 'carrera-1', 'CARRERA0000001', '2026-12-27', 60, '2026-12-27 18:00:00+00')->>'decision'" 2>&1); sleep 1
v=$($Q -c "select count(*) filter (where vigente) || '/' || count(*) from comprobantes_transferencia where archivo_sha256 = encode(sha256(convert_to('carrera-1','UTF8')),'hex')")
[ "$b" = "revisar" ] && [ "$v" = "1/2" ] && echo "NOTICE:  ok  C1 carrera de dos casas: $b, vigentes $v" >>"$salida" || echo "FALLA: C1 carrera ($b, $v)" >>"$salida"
# Carrera 2: un envío y un escaneo del mismo archivo a la vez → el escaneo sale duplicado.
$Q -c "select t_reg(32, '1', 'carrera-2', 'CARRERA0000002', current_date - 1, 60, now() - interval '3 hours')" >/dev/null
esc=$($Q -c "select id from comprobantes_transferencia where archivo_path = t_path(32,'1')")
( $Q -c "begin; set local role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true); select t_reportar(32, '1', 'CARRERA0000002', 60, '5678', current_date - 1, '$esc'); select pg_sleep(1); commit;" >/dev/null 2>&1 & )
sleep 0.3
b=$($Q -c "select t_reg(33, '2', 'carrera-2', 'CARRERA0000002', current_date - 1, 60, now() - interval '3 hours')->>'decision'" 2>&1); sleep 1
[ "$b" = "rechazar" ] && echo "NOTICE:  ok  C2 envío y escaneo a la vez: $b" >>"$salida" || echo "FALLA: C2 carrera ($b)" >>"$salida"
grep -o "ok  .*" "$salida"
if grep -q "FALLA\|ERROR" "$salida"; then grep "FALLA\|ERROR" "$salida"; exit 1; fi
echo "TODO OK ($(grep -c 'ok  ' "$salida") verificaciones)"
