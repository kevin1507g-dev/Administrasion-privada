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

test("fechas festivas: Pascua calculada, Día del Padre y catálogo completo",()=>{
 const {festivoTemporada:t,festivoTemas:T}=cargar();
 const casos=[[2027,1,6,"reyes"],[2027,2,2,"candelaria"],[2027,2,5,"constitucion"],[2027,2,14,"valentin"],[2027,2,24,"bandera"],
  [2027,3,21,"primavera"],[2027,3,28,"pascua"],[2028,4,16,"pascua"],[2027,4,30,"nino"],[2027,5,1,"trabajo"],[2027,5,5,"puebla"],
  [2027,5,10,"madres"],[2027,5,15,"maestro"],[2027,6,20,"padre"],[2028,6,18,"padre"],[2027,9,15,"independencia"],[2027,9,16,"independencia"],
  [2027,10,31,"halloween"],[2027,11,1,"muertos"],[2027,11,2,"muertos"],[2027,11,20,"revolucion"],[2027,12,12,"guadalupe"]];
 for(const [a,m,dia,tema] of casos){const r=t(d(a,m,dia));assert.equal(r.tema,tema,`${a}-${m}-${dia}`);assert.equal(r.tipo,"tema");assert.ok(T[tema],tema);}
 assert.equal(t(d(2027,6,13)),null,"segundo domingo de junio no es Día del Padre");
 assert.equal(t(d(2027,3,27)),null);
 assert.equal(t(d(2027,12,12)).gorrito,true,"Guadalupe conserva el gorrito de diciembre");
 const nb=t(d(2026,12,24));assert.deepEqual([nb.tipo,nb.nochebuena],["navidad",true]);
 for(const [k,v] of Object.entries(T)){
  assert.ok(v.titulo.startsWith("¡")&&v.sub&&v.escena.length&&v.lluvia.length&&v.fondo.length===2&&v.logo,k);
 }
});

test("animaciones: 2026 gira a 2027, nombre del perfil sin HTML y respeta movimiento reducido",()=>{
 assert.match(js,/String\(t\.anio-1\)/);
 assert.match(js,/¡Feliz Año Nuevo/);
 assert.match(js,/¡Feliz Navidad/);
 assert.doesNotMatch(js,/innerHTML\s*=\s*[^G]/,"el nombre solo se escribe con textContent");
 assert.doesNotMatch(js,/localStorage/,"sale cada vez que se inicia");
 assert.match(css,/prefers-reduced-motion/);
 assert.doesNotMatch(js,/\bsb\.|\.rpc\(|fetch\(/,"no toca datos");
});

test("index: estilos, script y arranque al entrar a la app",()=>{
 assert.match(html,/festivo\.css\?v=2/);
 assert.match(html,/festivo\.js\?v=3/);
 assert.ok(html.indexOf("window.festivoIniciar?.()")>html.indexOf("app.classList.remove('hidden')"));
});
