// Historial por casa completo: últimos 7 accesos ligados a la casa, pagos por mes y sin perder filas.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const leer=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const sql=leer("database/historial_casa_accesos_20261228.sql"),html=leer("index.html");
assert.match(sql,/add column if not exists casa_id uuid/);
assert.match(sql,/before insert on access_private\.commands/);
assert.match(sql,/before delete on access_private\.commands/);
assert.match(sql,/El historial de accesos no se puede borrar/);
assert.match(sql,/v\.rol not in \('owner','admin'\) and \(v\.rol<>'residente' or v\.casa_id is distinct from p_casa\)/);
assert.match(sql,/revoke all on function public\.historial_casa_accesos\(uuid,int\) from public, anon/);
assert.match(html,/rpc\('historial_casa_accesos',\{p_casa:casaId,p_limite:7\}\)/);
assert.match(html,/Últimos 7 accesos/);
assert.match(html,/Pagos por mes/);
assert.match(html,/todasLasFilas\(\(\)=>sb\.from\('cuotas'\)/);
assert.match(html,/todasLasFilas\(\(\)=>sb\.from\('pagos'\)/);
assert.match(html,/\.range\(desde,desde\+tam-1\)/);
console.log("PASS: historial por casa completo.");
