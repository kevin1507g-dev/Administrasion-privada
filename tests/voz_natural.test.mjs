// Voz natural: llamadas con voz neuronal y asistente con voz generada en el servidor.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const r=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
test("Las llamadas usan voz neuronal de México",()=>{
 for(const f of ["corte-llamar-residente","interfon-llamar-residente","interfon-voice-prueba"]){
  const s=r("supabase/functions/"+f+"/index.ts");
  assert.match(s,/"Polly\.Mia-Neural"/);
  assert.doesNotMatch(s,/voice="woman"|voice="Polly\.Mia"/);
  assert.match(s,/\^\(Polly\|Google\)\\\.\[A-Za-z0-9-\]\{2,60\}\$/);
 }
});
test("ia-voz exige sesión aprobada, limita uso y no guarda el texto",()=>{
 const s=r("supabase/functions/ia-voz/index.ts"),sql=r("database/ia_voz_natural_20261222.sql");
 assert.match(s,/auth\.getUser\(jwt\)/);
 assert.match(s,/estado_registro!=="aprobado"/);
 assert.match(s,/ia_voz_registrar/);
 assert.match(s,/fallback:true/);
 assert.match(s,/p\.rol==="residente"\?"coral"/);
 assert.doesNotMatch(s,/console\.(log|error)\([^)]*texto/);
 assert.match(sql,/revoke all on function public\.ia_voz_registrar\(uuid,int,int\) from public, anon, authenticated/);
 assert.doesNotMatch(sql,/\btexto\b\s+text/);
});
test("El asistente usa la voz natural y cae a la del dispositivo",()=>{
 const js=r("asistente-ia.js"),voces=r("asistente-ia-voces.js"),html=r("index.html");
 assert.match(js,/functions\.invoke\("ia-voz"/);
 assert.match(js,/hablarDispositivo\(texto\)/);
 assert.match(voces,/iaVozNatural/);
 assert.match(js,/if\(esResidenteIA\(\)\)return "coral"/);
 assert.match(voces,/establecida por la administración/);
 assert.match(html,/asistente-ia\.js\?v=2[0-2]/);
 new Function(js);new Function(voces);
});
