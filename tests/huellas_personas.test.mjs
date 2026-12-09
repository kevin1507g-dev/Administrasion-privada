// Pruebas locales: personas sin cuenta con huella vinculadas a una casa.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";

const leer=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const sql=leer("database/huellas_personas_sin_cuenta_20261209.sql");
const js=leer("huellas-personas.js");
const lector=leer("huellas-lector.js");
const bio=leer("biometrico.js");
const html=leer("index.html");

test("Tabla de personas sin cuenta en el panel de huellas",()=>{
 new Function(js);new Function(lector);
 assert.match(html,/id="huellaPersonasTabla"/);
 assert.match(html,/id="huellaPersonaCasa"/);
 assert.match(html,/huellas-personas\.js\?v=\d+/);
 for(const f of ["huella_personas_listar","huella_persona_guardar","huella_persona_baja"])assert.match(js,new RegExp('"'+f+'"'));
 assert.match(lector,/"huella_persona_registrar"/);
 assert.match(bio,/\.is\('persona_id',null\)/);
});

test("Solo Administración y Sistema Admin gestionan personas; nada para anon",()=>{
 assert.match(sql,/rol in \('admin','owner'\)/);
 for(const f of ["huella_persona_guardar\\(uuid,text,text,uuid\\)","huella_persona_baja\\(uuid\\)","huella_persona_registrar\\(uuid,text\\)","huella_personas_listar\\(\\)"]){
  assert.match(sql,new RegExp("revoke all on function public\\."+f+" from public, anon;"));
  assert.match(sql,new RegExp("grant execute on function public\\."+f+" to authenticated;"));
 }
});

test("Las huellas de personas siguen las reglas de su casa",()=>{
 assert.match(sql,/num_nonnulls\(residente_id,persona_id\)=1/);
 assert.match(sql,/else access_private\.eligibility_casa\(per\.casa_id\) end/);
 assert.match(sql,/return access_private\.eligibility_casa\(p\.casa_id\);/);
 assert.match(sql,/'Persona dada de baja\.'/);
});
