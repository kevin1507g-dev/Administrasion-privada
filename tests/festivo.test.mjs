// Fechas festivas: solo las importantes, cuenta regresiva de año nuevo y aniversario de la plataforma.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import test from "node:test";

const leer=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const js=leer("festivo.js"),css=leer("festivo.css"),html=leer("index.html");

function cargar(search=""){
 const ctx={URLSearchParams,location:{search},document:{readyState:"complete",querySelectorAll:()=>[]},window:{}};
 ctx.window=ctx;vm.createContext(ctx);vm.runInContext(js,ctx);return ctx;
}
const d=(a,m,dia)=>new Date(a,m-1,dia,12);

test("calendario: gorrito en diciembre, Navidad el 25, cuenta regresiva el 30 y 31, año nuevo el 1 y año bajo el logo en enero",()=>{
 const {festivoTemporada:t}=cargar();
 assert.deepEqual([t(d(2026,12,21)).tipo,t(d(2026,12,21)).gorrito],["pino",true]);
 assert.equal(t(d(2026,12,25)).tipo,"navidad");
 assert.equal(t(d(2026,12,29)).tipo,"pino");
 for(const dia of [30,31]){const c=t(d(2026,12,dia));assert.deepEqual([c.tipo,c.nuevo,c.gorrito],["cuenta",2027,true],"dic "+dia);}
 const an=t(d(2027,1,1));
 assert.deepEqual([an.tipo,an.anio,an.gorrito],["anio",2027,false]);
 assert.deepEqual([t(d(2027,1,20)).tipo,t(d(2027,1,20)).anio],[null,2027]);
 assert.equal(t(d(2027,2,1)),null,"fuera de temporada no decora");
 assert.equal(t(d(2027,11,30)),null);
});

test("fechas festivas: solo las importantes (Reyes, San Valentín, Pascua, Niño, Madres, Padre, Halloween, Muertos)",()=>{
 const {festivoTemporada:t,festivoTemas:T}=cargar();
 const casos=[[2027,1,6,"reyes"],[2027,2,14,"valentin"],[2027,3,28,"pascua"],[2028,4,16,"pascua"],[2027,4,30,"nino"],
  [2027,5,10,"madres"],[2027,6,20,"padre"],[2028,6,18,"padre"],[2027,10,31,"halloween"],[2027,11,1,"muertos"],[2027,11,2,"muertos"]];
 for(const [a,m,dia,tema] of casos){const r=t(d(a,m,dia));assert.equal(r.tema,tema,`${a}-${m}-${dia}`);assert.equal(r.tipo,"tema");assert.ok(T[tema],tema);}
 assert.deepEqual(Object.keys(T).sort(),["halloween","madres","muertos","nino","padre","pascua","reyes","valentin"]);
 assert.ok(T.muertos.picado.length,"Día de Muertos con papel picado");
 // Ya no salen: Candelaria, Constitución, Bandera, Primavera, Trabajo, 5 de Mayo, Maestro, Independencia,
 // Revolución ni Guadalupe.
 for(const [m,dia] of [[2,2],[2,5],[2,24],[3,21],[5,1],[5,5],[5,15],[9,16],[11,20]])
  assert.equal(t(d(2027,m,dia)),null,`${m}-${dia}`);
 assert.equal(t(d(2027,12,12)).tipo,"pino","12 de diciembre: solo el pino navideño");
 assert.equal(t(d(2027,6,13)),null,"segundo domingo de junio no es Día del Padre");
 const nb=t(d(2026,12,24));assert.deepEqual([nb.tipo,nb.nochebuena],["navidad",true]);
 for(const [k,v] of Object.entries(T)){
  assert.ok(v.titulo.startsWith("¡")&&v.sub&&v.escena.length&&v.lluvia.length&&v.fondo.length===2&&v.logo,k);
 }
});

test("aniversario de la plataforma: del 1 al 15 de septiembre desde 2027, con el fundador",()=>{
 const {festivoTemporada:t}=cargar();
 assert.equal(t(d(2026,9,7)),null,"el día que empezó no es aniversario");
 for(const dia of [1,7,15])assert.equal(t(d(2027,9,dia)).tipo,"aniversario","sep "+dia);
 assert.equal(t(d(2027,9,16)),null,"el 16 ya terminó");
 assert.equal(t(d(2027,8,31)),null);
 assert.deepEqual([t(d(2027,9,7)).tipo,t(d(2027,9,7)).anios],["aniversario",1]);
 assert.equal(t(d(2028,9,7)).anios,2);
 assert.equal(t(d(2031,9,7)).anios,5);
 assert.match(js,/INICIO_PLATAFORMA=\{anio:2026,mes:9,dia:7\}/);
 assert.match(js,/¡Feliz aniversario!/);
 assert.match(js,/FUNDADOR=\{nombre:"Kevin Emiliano Mendoza Gómez",rol:"Sistema Admin"\}/);
 assert.match(js,/✦ Fundador ✦/);
 // Agradecimientos del fundador, debajo de su nombre y en este orden.
 const ag=js.slice(js.indexOf("const AGRADECIMIENTOS="),js.indexOf("];",js.indexOf("const AGRADECIMIENTOS=")));
 assert.ok(ag.indexOf('nombre:"Milan de la Paz",rol:"Admin"')>0&&ag.indexOf('nombre:"José Andrade Hernández",rol:"Representante legal de Privada Beteles"')>ag.indexOf("Milan"));
 assert.match(ag,/"Por su compromiso y por colaborar "\+anioTxt\(n\+1\)\+" con Privada Beteles\."/);
 assert.match(ag,/Por su contribución a Privada Beteles\./);
 assert.match(js,/Con agradecimiento por su contribución a Privada Beteles/);
 // Los años de Milan se suman cada aniversario: 2 en 2027, 3 en 2028…
 const c=cargar();
 assert.equal(c.festivoAgradecimientos[0].motivo(c.festivoTemporada(d(2027,9,7)).anios),"Por su compromiso y por colaborar 2 años con Privada Beteles.");
 assert.equal(c.festivoAgradecimientos[0].motivo(c.festivoTemporada(d(2028,9,7)).anios),"Por su compromiso y por colaborar 3 años con Privada Beteles.");
 assert.equal(c.festivoAgradecimientos[0].motivo(c.festivoTemporada(d(2031,9,7)).anios),"Por su compromiso y por colaborar 6 años con Privada Beteles.");
 // "Kevin" solo aparece en la tarjeta del fundador, no en los agradecimientos ni en el brindis.
 const aniv=js.slice(js.indexOf(" function aniversario("),js.indexOf("// Guion de los actos."));
 assert.doesNotMatch(aniv,/Kevin|pila/);
 assert.ok(js.indexOf("fa-gracias")>js.indexOf("fa-fundador"),"los agradecimientos van debajo del fundador");
 assert.match(js,/¡Felicidades, equipo!/);
 assert.match(js,/Gracias por su compromiso/);
 assert.doesNotMatch(js,/crearla/);
 assert.match(css,/\.fa-gracias-item b\{background:linear-gradient/,"nombres en dorado");
 // Tres actos: constelación de la casa, contador de días con hitos y celebración; tocar salta a la celebración.
 for(const x of ["fa-acto1","fa-acto2","fa-acto3","constelacion(a1)","diasDesdeInicio()","capa._saltar"])assert.ok(js.includes(x),x);
 assert.match(css,/\.fa-constelacion/);
});

test("cuenta regresiva: hasta el 1 de enero a las 00:00, se abre sola a las 23:59 y al final sale ¡Feliz Año Nuevo!",()=>{
 assert.match(js,/new Date\(nuevo,0,1,0,0,0\)/);
 assert.match(js,/Un nuevo comienzo/);
 assert.match(js,/falta\(t\.nuevo\)\.ms-60000/);
 assert.match(js,/felizAnio\(caja,t\.nuevo,quien\)/);
 assert.match(js,/salud, amor y alegría\./);
 assert.match(js,/¡Por un año increíble/);
 assert.doesNotMatch(js,/["']3["'],\s*["']2["'],\s*["']1["']/,"sin el conteo 3, 2, 1 del video");
 // Vista previa con hora: ?festivo=AAAA-MM-DDTHH:MM:SS
 const c=cargar("?festivo=2026-12-31T23:59:30");
 const h=c.festivoTemporada();
 assert.deepEqual([h.tipo,h.nuevo],["cuenta",2027]);
 assert.equal(cargar("?festivo=2027-01-01T00:00:05").festivoTemporada().tipo,"anio");
 assert.match(css,/\.fa-noche/);
 assert.match(css,/\.fa-anio/);
});

test("animaciones: nombre del perfil sin HTML, sin datos y respeta movimiento reducido",()=>{
 assert.match(js,/¡Feliz Año Nuevo/);
 assert.match(js,/¡Feliz Navidad/);
 assert.doesNotMatch(js,/innerHTML\s*=\s*[^G]/,"el nombre solo se escribe con textContent");
 assert.doesNotMatch(js,/localStorage/,"sale cada vez que se inicia");
 assert.match(css,/prefers-reduced-motion/);
 assert.doesNotMatch(js,/\bsb\.|\.rpc\(|fetch\(/,"no toca datos");
});

test("index: estilos, script y arranque al entrar a la app",()=>{
 assert.match(html,/festivo\.css\?v=6/);
 assert.match(html,/festivo\.js\?v=10/);
 assert.ok(html.indexOf("window.festivoIniciar?.()")>html.indexOf("app.classList.remove('hidden')"));
});
