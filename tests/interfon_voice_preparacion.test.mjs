// Pruebas locales: no llamar a Twilio, no exponer secretos ni consultar perfiles.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";

const source=readFileSync(new URL("../supabase/functions/interfon-voice-prueba/index.ts",import.meta.url),"utf8");
const client=readFileSync(new URL("../interfon-voice-demo.js",import.meta.url),"utf8");
const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");
const css=readFileSync(new URL("../interfon-voice-preparacion.css",import.meta.url),"utf8");

test("La preparación confirma cada secreto sin devolver su valor",()=>{
 const start=source.indexOf("const voiceSetup=()=>");
 const end=source.indexOf("const publicVoiceUrl=",start);
 assert(start>=0&&end>start);
 const mk=(sid,token,from)=>new Function("accountSid","authToken","fromNumber",
  source.slice(start,end)+";return voiceSetup;")(()=>sid,()=>token,()=>from)();
 const sid="AC"+"a".repeat(32),tok="token"+"x".repeat(24),from="+523321014478";
 assert.deepEqual(mk(sid,tok,""),{
  accountSidOk:true,authTokenOk:true,fromNumberOk:false,configured:false
 });
 assert.equal(mk(sid,tok,from).configured,true);
 assert.equal(mk("invalid",tok,from).configured,false);
 assert.equal(mk(sid,"",from).configured,false);
 assert.match(source,/accion==="estado"/);
 assert.match(source,/requisitos:\s*\{/);
 assert.match(source,/solo_llamada_manual:true/);
 assert.match(source,/puede_abrir_porton:false/);
 assert.doesNotMatch(source,/TWILIO_AUTH_TOKEN:authToken\(\)/);
});
test("La interfaz enseña qué falta y nunca inicia una llamada al consultar el estado",()=>{
 new Function(client);
 assert.match(client,/accion:"estado"/);
 assert.match(client,/configured=data\.configurado===true/);
 assert.match(client,/renderChecklist\(data\.requisitos\)/);
 assert.match(client,/llamar\.disabled=!isOwner\(\)\|\|!configured\|\|busy/);
 assert.match(client,/if\(!window\.confirm\(/);
 assert.match(html,/id="interfonVoiceChecklist"/);
 assert.match(html,/interfon-voice-demo\.js\?v=2/);
 assert.match(html,/interfon-voice-preparacion\.css\?v=1/);
 assert.match(css,/#interfonVoiceChecklist/);
});
test("Ninguna respuesta del menú solicita aperturas",()=>{
 assert.match(source,/validTwilioSignature/);
 assert.match(source,/Solo Sistema Admin puede iniciar llamadas de prueba/);
 assert.match(source,/interfon_voice_prueba_preparar/);
 assert.doesNotMatch(source,/digital_access_request/);
 assert.doesNotMatch(source,/\babrir_porton\s*\(/);
});
