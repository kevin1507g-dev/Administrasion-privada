// Ejecutar: node --no-warnings --experimental-strip-types --test tests/coral_telefono_porton.test.mjs
// Portón por teléfono: atiende llamadas simuladas y firmadas con el código real de la función.
import test from "node:test";import assert from "node:assert/strict";import {createHmac} from "node:crypto";
import {readFileSync,writeFileSync,mkdtempSync} from "node:fs";import {tmpdir} from "node:os";import {join} from "node:path";
const TOKEN="x".repeat(32),URLB="https://prueba.supabase.co";
let src=readFileSync(new URL("../supabase/functions/coral-telefono/index.ts",import.meta.url),"utf8");
src=src.replace(/import "jsr:[^\n]*\n/,"").replace(/import \{ createClient \}[^\n]*\n/,"const createClient=(globalThis as any).__cc;\n").replace(/import \{ agenteTelefono \}[^\n]*\n/,"const agenteTelefono:any=async()=>({texto:'agente'});\n")
 .replace(/from "\.\/acciones\.ts"/,'from "'+new URL("../supabase/functions/coral-telefono/acciones.ts",import.meta.url).href+'"');
const f=join(mkdtempSync(join(tmpdir(),"ct-")),"index.ts");writeFileSync(f,src);
let rol="owner",abrir=()=>({}),estado="pulse_confirmed",usos=[],atiende;
globalThis.__cc=()=>({from(){throw Error("sin datos");},async rpc(n,a){usos.push([n,a]);
 if(n==="coral_tel_identificar")return {data:{ok:true,rol,casa:"40",casa_id:"c",contexto:{}}};
 if(n==="coral_tel_porton_abrir")return {data:abrir(a)};if(n==="coral_tel_porton_estado")return {data:estado};return {data:null};}});
globalThis.Deno={env:{get:k=>({TWILIO_AUTH_TOKEN:TOKEN,SUPABASE_URL:URLB,SUPABASE_SERVICE_ROLE_KEY:"s"})[k]},serve:h=>{atiende=h;}};
await import(f);
async function llama(paso,extra={},firma){usos=[];
 const u=URLB+"/functions/v1/coral-telefono?paso="+paso,p={From:"+525500000000",CallSid:"CA"+"a".repeat(32),...extra};
 const t=u+Object.keys(p).sort().map(k=>k+p[k]).join("");
 const r=await atiende(new Request(u,{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded","X-Twilio-Signature":firma||createHmac("sha1",TOKEN).update(t).digest("base64")},body:new URLSearchParams(p)}));
 return {s:r.status,x:await r.text(),ab:usos.filter(z=>z[0]==="coral_tel_porton_abrir")};}
const pide=()=>({ok:false,motivo:"pide_clave"});
test("Sistema Admin: pide la clave en el teclado y no abre todavía",async()=>{rol="owner";abrir=pide;
 for(const q of ["Abre el portón","¿Puedes abrir el portón por favor?","Coral ábreme el portón"]){const r=await llama("pregunta",{SpeechResult:q});
  assert.match(r.x,/input="dtmf" numDigits="6"/,q);assert.deepEqual(r.ab.map(z=>z[1].p_clave),[null]);}});
test("Preguntas, negaciones y otros accesos no inician la apertura",async()=>{
 for(const q of ["Abre la puerta peatonal","abre las dos hojas del portón"]){const r=await llama("pregunta",{SpeechResult:q});assert.equal(r.ab.length,0,q);assert.match(r.x,/solo puedo abrir el portón de vehículos/);}
 for(const q of ["no abras el portón","quién puede abrir el portón","cómo abrir el portón"]){const r=await llama("pregunta",{SpeechResult:q});assert.equal(r.ab.length,0,q);assert.doesNotMatch(r.x,/dtmf/);}});
test("Administradores y residentes nunca llegan a la apertura",async()=>{
 for(rol of ["admin","residente"]){for(const [p,e] of [["pregunta",{SpeechResult:"abre el portón"}],["clave",{Digits:"482915"}]]){const r=await llama(p,e);assert.equal(r.ab.length,0);assert.doesNotMatch(r.x,/dtmf/);}}rol="owner";});
test("Clave correcta, incorrecta, bloqueada, incompleta y regla de Control Digital",async()=>{
 abrir=()=>({ok:true,comando:"k"});assert.match((await llama("clave",{Digits:"482915"})).x,/confirmó la orden/);
 estado="expired";assert.match((await llama("clave",{Digits:"482915"})).x,/no la confirmó/);
 abrir=()=>({ok:false,motivo:"clave",restantes:1});const r=await llama("clave",{Digits:"000000"});assert.match(r.x,/Te queda un intento/);assert.match(r.x,/dtmf/);assert.doesNotMatch(r.x,/000000/);
 abrir=()=>({ok:false,motivo:"bloqueada"});assert.match((await llama("clave",{Digits:"482915"})).x,/bloqueada durante una hora/);
 abrir=()=>({ok:false,motivo:"reglas",detalle:"Modo Evento activo."});assert.match((await llama("clave",{Digits:"482915"})).x,/No abrí el portón. Modo Evento/);
 const v=await llama("clave",{});assert.equal(v.ab.length,0);assert.match(v.x,/No recibí/);});
test("Sin firma de Twilio no se atiende",async()=>{const r=await llama("clave",{Digits:"482915"},"mala");assert.equal(r.s,403);assert.equal(r.ab.length,0);});
