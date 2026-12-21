// Temporada navideña y año nuevo: fechas, una animación por día y conexión con la app.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import test from "node:test";

const leer=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const js=leer("festivo.js"),css=leer("festivo.css"),html=leer("index.html");

function cargar(){
 const ctx={URLSearchParams,location:{search:""},document:{readyState:"complete",querySelectorAll:()=>[]},window:{}};
 ctx.window=ctx;vm.createContext(ctx);vm.runInContext(js,ctx);return ctx;
}
const d=(a,m,dia)=>new Date(a,m-1,dia,12);

test("calendario: gorrito en diciembre, Navidad el 25, año nuevo el 1 y año bajo el logo en enero",()=>{
 const {festivoTemporada:t}=cargar();
 assert.deepEqual([t(d(2026,12,21)).tipo,t(d(2026,12,21)).gorrito],["pino",true]);
 assert.equal(t(d(2026,12,25)).tipo,"navidad");
 assert.equal(t(d(2026,12,31)).gorrito,true);
 const an=t(d(2027,1,1));
 assert.deepEqual([an.tipo,an.anio,an.gorrito],["anio",2027,false]);
 assert.deepEqual([t(d(2027,1,20)).tipo,t(d(2027,1,20)).anio],[null,2027]);
 assert.equal(t(d(2027,2,1)),null,"fuera de temporada no decora");
 assert.equal(t(d(2027,11,30)),null);
});

test("animaciones: 2026 gira a 2027, nombre del perfil sin HTML y respeta movimiento reducido",()=>{
 assert.match(js,/String\(t\.anio-1\)/);
 assert.match(js,/¡Feliz Año Nuevo/);
 assert.match(js,/¡Feliz Navidad/);
 assert.doesNotMatch(js,/innerHTML\s*=\s*[^G]/,"el nombre solo se escribe con textContent");
 assert.match(js,/localStorage\.setItem\(llave/,"una vez al día por persona");
 assert.match(css,/prefers-reduced-motion/);
 assert.doesNotMatch(js,/\bsb\.|\.rpc\(|fetch\(/,"no toca datos");
});

test("index: estilos, script y arranque al entrar a la app",()=>{
 assert.match(html,/festivo\.css\?v=1/);
 assert.match(html,/festivo\.js\?v=1/);
 assert.ok(html.indexOf("window.festivoIniciar?.()")>html.indexOf("app.classList.remove('hidden')"));
});
