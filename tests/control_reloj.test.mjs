// Control Digital desde Apple Watch / Atajos: solo Sistema Admin, secreto con huella y mismas reglas de la app.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const leer=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const sql=leer("database/control_reloj_20261224.sql");
const fn=leer("supabase/functions/porton-reloj/index.ts");
const js=leer("control-reloj.js");
const html=leer("index.html");

// Solo se guarda la huella del enlace; generar, ver y revocar son solo para Sistema Admin.
assert.match(sql,/token_hash bytea not null unique/);
assert.match(sql,/extensions\.digest\(v,'sha256'\)/);
assert.equal((sql.match(/if not access_private\.coral_es_owner\(\) then raise exception 'Solo Sistema Admin\.'/g)||[]).length,3);
// La ejecución solo la llama el servidor, y pasa por las funciones del Control Digital.
assert.match(sql,/revoke all on function public\.reloj_ejecutar\(text,text,uuid\) from public, anon, authenticated/);
assert.match(sql,/grant execute on function public\.reloj_ejecutar\(text,text,uuid\) to service_role/);
assert.match(sql,/p\.rol<>'owner'/);
assert.match(sql,/cmd:=public\.digital_access_request\(p_accion\)/);
assert.match(sql,/public\.garbage_window_manage\('start'\)/);
assert.match(sql,/public\.parcel_window_manage\('start'\)/);
assert.match(sql,/set_config\('request\.jwt\.claim\.sub',t\.usuario_id::text,true\)/);
assert.match(sql,/n>=30/);
// La función no exige JWT pero valida el formato del enlace y solo lo lee del encabezado.
assert.match(fn,/\^bt_\[0-9a-f\]\{64\}\$/);
assert.match(fn,/req\.headers\.get\("Authorization"\)/);
assert.doesNotMatch(fn,/searchParams\.get\("token"\)/);
assert.match(fn,/pulse_confirmed/);
// La tarjeta es solo de Sistema Admin y no guarda el enlace en el navegador.
assert.match(html,/id="controlRelojCard" class="card ownerOnly hidden"/);
assert.match(html,/control-reloj\.js\?v=1/);
assert.match(js,/rol\(\)!=="owner"/);
assert.doesNotMatch(js,/localStorage|sessionStorage/);
console.log("PASS: Control Digital desde Apple Watch solo para Sistema Admin.");
