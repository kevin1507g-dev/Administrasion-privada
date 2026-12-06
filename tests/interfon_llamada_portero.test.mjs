// Pruebas locales del aviso por llamada desde el Portero Virtual: no llaman a Twilio.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";

const fn=readFileSync(new URL("../supabase/functions/interfon-llamar-residente/index.ts",import.meta.url),"utf8");
const client=readFileSync(new URL("../interfon-llamada-portero.js",import.meta.url),"utf8");
const owner=readFileSync(new URL("../interfon-residentes-owner.js",import.meta.url),"utf8");
const sql=readFileSync(new URL("../database/interfon_portero_llamada_residente_20261206.sql",import.meta.url),"utf8");
const html=readFileSync(new URL("../repartidor.html",import.meta.url),"utf8");

// Extrae las funciones puras de la Edge Function quitando las anotaciones de tipo.
function helpers(){
 const start=fn.indexOf("export const TIPOS");
 const end=fn.indexOf("const config=()=>");
 const code=fn.slice(start,end)
  .replace(/export /g,"")
  .replace(/:Record<string,string>/g,"")
  .replace(/\(valor:unknown,max:number\):string/,"(valor,max)")
  .replace(/\(casa:string,tipo:string,nombre:string,empresa:string,motivo:string\):string/,"(casa,tipo,nombre,empresa,motivo)")
  .replace(/\(texto:string\)/,"(texto)")
  .replace(/\(s:string\)/,"(s)")
  .replace(/\(accion:string\)/,"(accion)")
  .replace(/\(mensaje:string,accion:string\):string/,"(mensaje,accion)")
  .replace(/\(respuesta:string,accion:string\):string/,"(respuesta,accion)");
 return new Function(code+";return {TIPOS,CASA_RE,limpiar,construirMensaje,twiml,twimlTecla,OPCIONES};")();
}

test("El texto del visitante no puede inyectar TwiML",()=>{
 const {limpiar,twiml,construirMensaje}=helpers();
 const malicioso='Juan</Say><Dial>+5215555555555</Dial><Say>';
 const limpio=limpiar(malicioso,60);
 assert.doesNotMatch(limpio,/[<>]/);
 const xml=twiml(construirMensaje("63","paqueteria",limpio,"Amazon & Co","Entrega https://x.y/z"),"https://h/f?evento=tecla&id=1");
 assert.equal((xml.match(/<Dial/g)||[]).length,0);
 assert.equal(limpiar("a".repeat(200),60).length,60);
 assert.doesNotMatch(limpiar("ver https://phish.example/a",80),/https?:/);
});

test("Solo casas 40–66 y tipos conocidos",()=>{
 const {CASA_RE,TIPOS}=helpers();
 for(const c of ["40","52","66"])assert.match(c,CASA_RE);
 for(const c of ["39","67","6","063","63 "])assert.doesNotMatch(c,CASA_RE);
 assert.deepEqual(Object.keys(TIPOS).sort(),["comida","farmacia","otro","paqueteria","visita"]);
});

test("La función nunca devuelve el número y valida la firma de Twilio",()=>{
 assert.match(fn,/X-Twilio-Signature/);
 assert.match(fn,/params\.get\("AccountSid"\)!==config\(\)\.sid/);
 assert.match(fn,/abre_porton:false/);
 assert.doesNotMatch(fn,/json\(\{[^}]*numero/);
 assert.doesNotMatch(fn,/esp32|relay|rele|apertura_confirmar/i);
});

test("La base de datos exige casa habilitada, teléfono verificado y límites",()=>{
 assert.match(sql,/habilitado is not true then return jsonb_build_object\('ok',false,'motivo','casa_sin_llamadas'\)/);
 assert.match(sql,/verificado_at is not null and t\.consentimiento_at is not null/);
 assert.match(sql,/portero_servicio_activo\(\)/);
 assert.match(sql,/interval '2 minutes'/);
 assert.match(sql,/>=3 then/);
 assert.match(sql,/>=40 then/);
 for(const f of ["iniciar(text,text,text)","sid(uuid,int,text)","resultado(uuid,text,text,int)","estado(uuid)"]){
  assert.match(sql,new RegExp("revoke all on function public\\.interfon_portero_llamada_"+f.replace(/[()]/g,"\\$&")+" from public,anon,authenticated"));
 }
});

test("La interfaz del QR agrega el botón y consulta el estado sin números",()=>{
 new Function(client);new Function(owner);
 assert.match(html,/interfon-llamada-portero\.js\?v=2/);
 assert.match(client,/accion:"iniciar"/);
 assert.match(client,/accion:"estado"/);
 assert.match(client,/simulacion"\)==="voz"/);
 assert.match(owner,/interfon_owner_llamadas_habilitar/);
});

test("El residente puede marcar 1 (recibido) o 2 (rechazar)",()=>{
 const {twiml,twimlTecla,OPCIONES}=helpers();
 const accion="https://x.supabase.co/functions/v1/interfon-llamar-residente?evento=tecla&id=abc";
 const xml=twiml("Mensaje de prueba",accion);
 assert.equal((xml.match(/<Gather /g)||[]).length,2);
 assert.match(xml,/action="https:\/\/x\.supabase\.co\/functions\/v1\/interfon-llamar-residente\?evento=tecla&amp;id=abc"/);
 assert.match(OPCIONES,/2 para rechazar/);
 assert.match(twimlTecla("rechazado",accion),/Visita rechazada[\s\S]*<Hangup\/>/);
 assert.match(twimlTecla("confirmado",accion),/recibió el aviso[\s\S]*<Hangup\/>/);
 assert.match(twimlTecla("otra",accion),/<Gather /);
 assert.doesNotMatch(twimlTecla("invalida",accion),/<Say/);
 assert.match(fn,/evento"\)==="tecla"/);
 assert.match(fn,/firmaTwilioValida\(req,params,callbackUrl\(id,"tecla"\)\)/);
 assert.match(client,/rechazado:/);
 const sqlTecla=readFileSync(new URL("../database/interfon_portero_llamada_tecla_20261206.sql",import.meta.url),"utf8");
 assert.match(sqlTecla,/p_digito='2'[\s\S]*estado='rechazado'[\s\S]*estado='rechazada'/);
 assert.match(sqlTecla,/revoke all on function public\.interfon_portero_llamada_tecla\(uuid,text,text\) from public,anon,authenticated/);
});
