// Mapa de la privada en Historial por casa: casas como botones, solo personal, mismos datos del historial.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const require=createRequire(import.meta.url);
const leer=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const {ARRIBA,ABAJO}=require("../mapa-casas.js");
assert.equal(ARRIBA.length,14);assert.equal(ABAJO.length,13);
assert.ok(ARRIBA.every(n=>n%2===0)&&ABAJO.every(n=>n%2===1));
const js=leer("mapa-casas.js"),html=leer("index.html");
assert.match(js,/rol!=="owner"&&rol!=="admin"/);
assert.match(js,/createElement\("button"\)/);
assert.doesNotMatch(js,/eval\(/);
// La vista anterior (tarjetas y tabla) se reemplazó por la ficha; el selector queda oculto.
assert.doesNotMatch(html,/id="historialRows"/);
assert.match(html,/id="fichaCasa"/);
assert.match(html,/<div hidden><label for="histResidente">/);
// La ficha conserva los mismos datos del historial.
for(const t of ["cuotas.filter(de)","pagos.filter(de)","visitas.filter(de)","reportes.filter(de)","paquetes.filter(de)","reservas.filter(de)"])assert.ok(html.includes(t),t);
assert.match(html,/mapa-casas\.js\?v=1/);
console.log("PASS: mapa de la privada en Historial por casa.");
