// Ejecutar: node tests/coral_telefono.test.mjs
// Coral por teléfono: solo teléfonos verificados, firma de Twilio y sin datos de otras casas.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const fn=readFileSync(new URL("../supabase/functions/coral-telefono/index.ts",import.meta.url),"utf8");
const sql=readFileSync(new URL("../database/coral_telefono_20261222.sql",import.meta.url),"utf8");
assert.match(fn,/X-Twilio-Signature/);
assert.match(fn,/if\(!\(await firmaValida\(req,params\)\)\)return xml\("<Response><Hangup\/><\/Response>",403\)/);
assert.match(fn,/rpc\("coral_tel_identificar",\{p_numero:params\.get\("From"\)/);
assert.match(fn,/input="speech" language="es-MX"/);
assert.match(fn,/\.eq\("casa_id",casaId\)/);
assert.doesNotMatch(fn,/digital_access_request|interfon_portero_numero|console\.log\(/);
assert.doesNotMatch(fn,/params\.get\("From"\)[^;]*console/);
assert.match(sql,/security definer set search_path=''/);
assert.match(sql,/t\.verificado_at is not null and t\.consentimiento_at is not null/);
assert.match(sql,/grant execute on function public\.coral_tel_identificar\(text,text\) to service_role/);
assert.match(sql,/revoke all on function public\.coral_tel_identificar\(text,text\) from public,anon,authenticated/);
assert.match(sql,/v_llamadas>=6/);
assert.match(sql,/v_turnos>13/);
assert.doesNotMatch(sql,/numero_cifrado[^;]*returning|'numero',/);
console.log("PASS: Coral por teléfono verifica la firma y el teléfono de la casa.");
assert.match(fn,/¿Tienes alguna duda sobre tu domicilio\?/);
// Personal: Sistema Admin y administradores registrados por Sistema Admin.
const sqlPersonal=readFileSync(new URL("../database/coral_telefono_personal_20261222.sql",import.meta.url),"utf8");
assert.match(sqlPersonal,/coral_es_owner\(\)/);
assert.match(sqlPersonal,/Solo Sistema Admin puede registrar/);
assert.match(sqlPersonal,/p\.rol='admin' and p\.activo is true/);
assert.match(sqlPersonal,/revoke all on access_private\.coral_tel_personal from public,anon,authenticated/);
assert.match(fn,/id\.rol==="owner"\|\|id\.rol==="admin"/);
const front=readFileSync(new URL("../coral-telefono-personal.js",import.meta.url),"utf8");
assert.doesNotMatch(front,/numero_cifrado/);
// La lista de celulares del personal sigue siendo solo de Sistema Admin: los demás perfiles regresan antes de pedirla.
assert.match(front,/if\(r!=="owner"\)\{[\s\S]*?return;\s*\}\s*const \{data,error\}=await sb\.rpc\("coral_tel_personal_lista"\)/);
console.log("PASS: Coral por teléfono para Sistema Admin y administradores.");
// Inteligencia del personal: memoria de la llamada, cobranza, deudores, gastos solo owner y nada se borra por teléfono.
const sqlCtx=readFileSync(new URL("../database/coral_telefono_contexto_20261222.sql",import.meta.url),"utf8");
assert.match(sqlCtx,/coral_tel_guardar_contexto/);
assert.match(sqlCtx,/grant execute on function public\.coral_tel_guardar_contexto\(text,jsonb\) to service_role/);
assert.match(sqlCtx,/'contexto',coalesce\(v_ctx/);
assert.match(fn,/function fotoPrivada/);
assert.match(fn,/function textoCobranza/);
assert.match(fn,/rol==="owner"\?db\.from\("gastos"\)/);
assert.match(fn,/Por teléfono no borro registros/);
assert.match(fn,/coral_tel_guardar_contexto/);
assert.doesNotMatch(fn,/let HINTS/);
console.log("PASS: Coral por teléfono más inteligente para el personal.");
// El personal usa por teléfono las mismas herramientas de consulta que Coral en la app; las acciones se confirman con clave.
const agente=readFileSync(new URL("../supabase/functions/coral-telefono/agente.ts",import.meta.url),"utf8");
assert.match(agente,/from "\.\.\/coral-nube\/core\.ts"/);
assert.match(agente,/res_casa/);
assert.match(agente,/plataforma_guia/);
assert.doesNotMatch(agente,/TOOLS_APP|app_|crear_recordatorio|buscar_internet|recordar/);
assert.match(agente,/if\(rol==="owner"\)t\.push\(T\("res_finanzas"/);
assert.match(agente,/dbu:undefined/);
assert.match(fn,/EdgeRuntime/);
assert.match(fn,/paso==="espera"\)return await esperarRespuesta/);
const sqlAg=readFileSync(new URL("../database/coral_telefono_agente_20261222.sql",import.meta.url),"utf8");
assert.match(sqlAg,/grant execute on function public\.coral_tel_leer_contexto\(text\) to service_role/);
console.log("PASS: Coral por teléfono usa las herramientas de la app.");
