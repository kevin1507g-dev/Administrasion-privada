// Ejecutar: node tests/coral_portal.test.mjs
// Identidad "Coral" del asistente y rediseño del portal de visitantes (solo presentación).
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const r=f=>readFileSync(new URL("../"+f,import.meta.url),"utf8");
const ia=r("asistente-ia.js"),css=r("asistente-ia-coral.css"),html=r("index.html"),portal=r("repartidor.html"),qr=r("qr-fuera-servicio.js"),sw=r("sw.js");
new Function(ia);new Function(qr);
for(const m of portal.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g))if(m[1].trim())new Function(m[1]);
assert.match(ia,/function nombreCoral\(/);
assert.match(ia,/text:"Coral"/);
assert.match(ia,/Pregúntale a Coral/);
assert.match(ia,/className:"ia-avatar ia-orb"/);
assert.match(css,/\.ia-root \.ia-orb\{/);
assert.match(css,/prefers-reduced-motion:reduce/);
assert.equal((css.match(/\{/g)||[]).length,(css.match(/\}/g)||[]).length);
assert.ok(html.indexOf("asistente-ia-coral.css")>html.indexOf("asistente-ia-pro.css"));
assert.match(sw,/-coral\)\?/);
// El portal conserva sus formularios y funciones.
for(const id of ["accessChoice","porteroCard","porteroForm","visitorPassCard","visitorPassForm","ownerDeliveryChatCard"])assert.match(portal,new RegExp('id="'+id+'"'));
assert.match(portal,/onclick="seleccionarEntrada\('portero'\)"/);
assert.match(portal,/onclick="seleccionarEntrada\('codigo'\)"/);
assert.match(portal,/class="portal-logo"/);
assert.match(portal,/qr-fuera-servicio\.js\?v=2/);
assert.doesNotMatch(qr,/#2563eb/);
console.log("PASS: Coral y portal de visitantes con diseño Beteles.");
// Coral responde sin mencionar la biblioteca y reconoce a Sistema Admin como su creador.
const fn=r("supabase/functions/asistente-residencial-ia/index.ts");
assert.doesNotMatch(fn,/Según la biblioteca oficial/);
assert.match(fn,/quien te \(creo\|hizo/);
assert.match(fn,/tú eres mi creador/);
assert.match(fn,/Nunca menciones que consultas una biblioteca/);
assert.match(fn,/Te llamas Coral/);
console.log("PASS: Coral reconoce a su creador y responde directo.");
