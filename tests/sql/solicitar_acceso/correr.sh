#!/bin/bash
# Pruebas de database/solicitar_acceso_de_nuevo_20270101.sql en un PostgreSQL LOCAL. No toca producción.
#   sudo -u postgres tests/sql/solicitar_acceso/correr.sh
set -u
DIR="$(cd "$(dirname "$0")" && pwd)"; RAIZ="$DIR/../../.."
BASE="${BASE:-prueba_acceso_$$}"
P="psql -X -q -v ON_ERROR_STOP=1"
Q="psql -X -q -At -d $BASE"
salida=$(mktemp); trap 'rm -f "$salida"; psql -X -q -c "drop database if exists $BASE" >/dev/null 2>&1' EXIT
$P -c "create database $BASE" || exit 1
$P -d "$BASE" -f "$DIR/00_base.sql" >/dev/null || exit 1
for i in 1 2; do $P -d "$BASE" -1 -f "$RAIZ/database/solicitar_acceso_de_nuevo_20270101.sql" >/dev/null || { echo "FALLA: la migración no se aplicó (vuelta $i)"; exit 1; }; done
echo "ok  migración aplicada dos veces"
a=$($Q -c "select array_to_string(proacl,',')||' '||prosecdef||' '||array_to_string(proconfig,',') from pg_proc where proname='residente_solicitar_acceso_de_nuevo'")
case "$a" in *anon=*) echo "FALLA: anon puede llamarla ($a)";; *authenticated=X*true*search_path=\"\"*) echo "ok  solo authenticated, security definer y search_path vacío";; *) echo "FALLA: permisos ($a)";; esac
$P -d "$BASE" -f "$DIR/10_datos.sql" >/dev/null || exit 1
$P -d "$BASE" -f "$DIR/20_escenarios.sql" >"$salida" 2>&1 || true
grep -o "ok  .*\|FALLA.*\|ERROR.*" "$salida"
if grep -q "FALLA\|ERROR" "$salida"; then exit 1; fi
echo "TODO OK ($(grep -c 'ok  ' "$salida") escenarios)"
