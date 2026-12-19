import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";

const edge=readFileSync(new URL("../supabase/functions/interfon-whatsapp-prueba/index.ts",import.meta.url),"utf8");
const sql=readFileSync(new URL("../database/interfon_whatsapp_prueba_owner_20261129.sql",import.meta.url),"utf8");
const client=readFileSync(new URL("../interfon-whatsapp-demo.js",import.meta.url),"utf8");
const tabs=readFileSync(new URL("../telefonos-admin-secciones.js",import.meta.url),"utf8");
const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");
const css=readFileSync(new URL("../interfon-whatsapp-demo.css",import.meta.url),"utf8");

test("Diagnóstico exige cuenta, token, remitente y modo sandbox o produccion",()=>{
 const start=edge.indexOf("const sid=()");
 const stop=edge.indexOf("async function enviarTwilio(",start);
 assert(start>=0&&stop>start);
 const snippet=edge.slice(start,stop);
 const ready=(values)=>new Function("Deno",snippet+"return readiness;")({
  env:{get:(key)=>values[key]||""}
 })();
 const vars={TWILIO_ACCOUNT_SID:"AC"+"a".repeat(32),
 TWILIO_AUTH_TOKEN:"valid"+"a".repeat(25),
 TWILIO_WHATSAPP_FROM:"whatsapp:+14155238886",
 TWILIO_WHATSAPP_MODE:"sandbox"};
 assert.equal(ready(vars).configurado,true);
 assert.equal(ready({...vars,TWILIO_WHATSAPP_FROM:""}).configurado,false);
 assert.equal(ready({...vars,TWILIO_WHATSAPP_MODE:"produccion",TWILIO_WHATSAPP_FROM:"whatsapp:+523321017655"}).configurado,true);
 assert.equal(ready({...vars,TWILIO_WHATSAPP_MODE:"production"}).configurado,false);
 assert.equal(ready({...vars,TWILIO_WHATSAPP_MODE:""}).configurado,false);
 assert.equal(ready({...vars,TWILIO_AUTH_TOKEN:""}).configurado,false);
 assert.equal(ready({...vars,TWILIO_ACCOUNT_SID:"invalid"}).configurado,false);
 assert.match(edge,/accion==="estado"/);
 assert.match(edge,/solo_prueba_manual:true,sin_aperturas:true/);
 assert.match(edge,/remitente_ultimos4:/);
});
test("Solo Sistema Admin puede enviar a su propio número y de forma manual",()=>{
 assert.match(edge,/owner\.rol!=="owner"/);
 assert.match(edge,/owner\.estado_registro!=="aprobado"/);
 assert.match(edge,/body\?\.confirmacion!==true\|\|body\?\.sandbox_unido!==true/);
 assert.match(edge,/admin\.rpc\("interfon_whatsapp_prueba_preparar"/);
 assert.match(edge,/enviarTwilio\(contact\.numero\)/);
 assert.doesNotMatch(edge,/To:"whatsapp:"\+body/);
 assert.doesNotMatch(edge,/digital_access_request/);
 assert.match(edge,/Twilio recibió la solicitud. La entrega en WhatsApp aún no está confirmada/);
 assert.match(sql,/ENABLE ROW LEVEL SECURITY/);
 assert.match(sql,/REVOKE ALL ON FUNCTION public\.interfon_whatsapp_prueba_preparar/);
 assert.match(sql,/GRANT EXECUTE ON FUNCTION public\.interfon_whatsapp_prueba_preparar\(uuid\) TO service_role/);
 assert.match(sql,/v_total>=3/);
});
test("Solo aparece en la pestaña owner y sin envíos automáticos",()=>{
 new Function(client);
 assert.match(tabs,/id:"whatsapp",label:"💬 WhatsApp \(Twilio\)",roles:\["owner"\]/);
 assert.match(html,/id="interfonWhatsappDemo"/);
 assert.match(html,/id="interfonWhatsappUnido"/);
 assert.match(html,/interfon-whatsapp-demo\.js\?v=2/);
 assert.match(html,/interfon-whatsapp-demo\.css\?v=1/);
 assert.match(client,/window\.cargarInterfonWhatsappDemo=check/);
 assert.match(client,/send\.disabled=!owner\(\)\|\|!configured\|\|!consent\.checked\|\|busy/);
 assert.match(client,/window\.confirm/);
 assert.match(css,/#interfonWhatsappChecklist/);
});
