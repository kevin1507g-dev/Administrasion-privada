#!/bin/bash
# Pruebas de database/numeros_eeuu_owner_20261229.sql en un PostgreSQL LOCAL (15 o más). No toca producción.
# Crea una base temporal con la estructura real (00_base.sql) y las funciones como están hoy en
# producción (01_viejo.sql), aplica la migración dos veces, revisa que los permisos no cambien y
# corre los escenarios.
#   sudo -u postgres tests/sql/numeros_eeuu/correr.sh
set -u
DIR="$(cd "$(dirname "$0")" && pwd)"; RAIZ="$DIR/../../.."
BASE="${BASE:-prueba_eeuu_$$}"
P="psql -X -q -v ON_ERROR_STOP=1"
Q="psql -X -q -At -d $BASE"
salida=$(mktemp); trap 'rm -f "$salida"; psql -X -q -c "drop database if exists $BASE" >/dev/null 2>&1' EXIT
$P -c "create database $BASE" || exit 1
$P -d "$BASE" -f "$DIR/00_base.sql" -f "$DIR/01_viejo.sql" >/dev/null || exit 1
PERMISOS="select string_agg(p.proname||':'||coalesce(array_to_string(p.proacl,','),'-')||':'||p.prosecdef||':'||array_to_string(p.proconfig,','),' | ' order by p.proname) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','access_private') and p.proname ~ '^(interfon_|coral_tel_)' and p.proname<>'interfon_numero_valido'"
antes=$($Q -c "$PERMISOS")
for i in 1 2; do $P -d "$BASE" -1 -f "$RAIZ/database/numeros_eeuu_owner_20261229.sql" >/dev/null || { echo "FALLA: la migración no se aplicó (vuelta $i)"; exit 1; }; done
echo "ok  migración aplicada dos veces"
despues=$($Q -c "$PERMISOS")
[ "$antes" = "$despues" ] && echo "ok  permisos y search_path sin cambios" || { echo "FALLA: cambiaron los permisos"; echo "$antes"; echo "$despues"; }
[ "$($Q -c "select array_to_string(proacl,',') from pg_proc where proname='interfon_numero_valido'")" = "postgres=X/postgres" ] && echo "ok  la validación nueva no la puede llamar nadie desde la app" || echo "FALLA: permisos de interfon_numero_valido"
$P -d "$BASE" -f "$DIR/10_datos.sql" >/dev/null || exit 1
$P -d "$BASE" -f "$DIR/20_escenarios.sql" >"$salida" 2>&1 || true
grep -o "ok  .*\|FALLA.*\|ERROR.*" "$salida"
if grep -q "FALLA\|ERROR" "$salida"; then exit 1; fi
echo "TODO OK ($(grep -c 'ok  ' "$salida") escenarios)"
