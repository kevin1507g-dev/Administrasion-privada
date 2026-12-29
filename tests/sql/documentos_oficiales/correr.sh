#!/bin/bash
# Pruebas de database/documentos_oficiales_20261229.sql en un PostgreSQL LOCAL (15 o más). No toca producción.
#   sudo -u postgres tests/sql/documentos_oficiales/correr.sh
set -u
DIR="$(cd "$(dirname "$0")" && pwd)"; RAIZ="$DIR/../../.."
BASE="${BASE:-prueba_docs_$$}"
P="psql -X -q -v ON_ERROR_STOP=1"
Q="psql -X -q -At -d $BASE"
salida=$(mktemp); trap 'rm -f "$salida"; psql -X -q -c "drop database if exists $BASE" >/dev/null 2>&1' EXIT
$P -c "create database $BASE" || exit 1
$P -d "$BASE" -f "$DIR/00_base.sql" >/dev/null || exit 1
for i in 1 2; do $P -d "$BASE" -1 -f "$RAIZ/database/documentos_oficiales_20261229.sql" >/dev/null || { echo "FALLA: la migración no se aplicó (vuelta $i)"; exit 1; }; done
echo "ok  migración aplicada dos veces"
acl(){ $Q -c "select coalesce(array_to_string(proacl,','),'-')||' '||prosecdef||' '||array_to_string(proconfig,',') from pg_proc where proname='$1'"; }
r=$(acl documento_oficial_registrar); case "$r" in *anon=*) echo "FALLA: anon puede registrar ($r)";; *authenticated=X*true*search_path=\"\"*) echo "ok  registrar: solo authenticated, security definer y search_path vacío";; *) echo "FALLA: permisos de registrar ($r)";; esac
v=$(acl documento_oficial_verificar); case "$v" in *anon=X*authenticated=X*true*search_path=\"\"*|*authenticated=X*anon=X*true*search_path=\"\"*) echo "ok  verificar: anon y authenticated, security definer y search_path vacío";; *) echo "FALLA: permisos de verificar ($v)";; esac
[ "$($Q -c "select relrowsecurity from pg_class where oid='access_private.documentos_oficiales'::regclass")" = "t" ] && echo "ok  la tabla tiene RLS" || echo "FALLA: la tabla no tiene RLS"
$P -d "$BASE" -f "$DIR/10_datos.sql" >/dev/null || exit 1
$P -d "$BASE" -f "$DIR/20_escenarios.sql" >"$salida" 2>&1 || true
grep -o "ok  .*\|FALLA.*\|ERROR.*" "$salida"
if grep -q "FALLA\|ERROR" "$salida"; then exit 1; fi
echo "TODO OK ($(grep -c 'ok  ' "$salida") escenarios)"
