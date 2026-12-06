// Pruebas locales de la ventana de registro del celular del residente (Portero Virtual).
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";

const js=readFileSync(new URL("../interfon-registro-residente.js",import.meta.url),"utf8");
const sql=readFileSync(new URL("../database/interfon_registro_residente_ventana_20261206.sql",import.meta.url),"utf8");
const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");

test("El script carga en index.html y se abre solo para residentes",()=>{
 new Function(js);
 assert.match(html,/interfon-registro-residente\.js\?v=\d+/);
 assert.match(html,/profile\.rol==='residente'\)window\.interfonRegistroResidenteIniciar\?\.\(\)/);
 assert.match(js,/profile\?\.rol==="residente"/);
 assert.match(js,/estado\.mostrar!==true/);
});

test("La ventana registra, envía SMS y verifica sin ver el número completo",()=>{
 assert.match(js,/interfon_residente_registro_estado/);
 assert.match(js,/interfon_residente_registrar/);
 assert.match(js,/accion:"enviar"/);
 assert.match(js,/accion:"comprobar"/);
 assert.match(js,/aviso-privacidad-interfon\.html/);
 assert.match(js,/Más tarde/);
 assert.doesNotMatch(js,/innerHTML/);
});

test("La base de datos oculta la ventana al verificar y activa la casa",()=>{
 assert.match(sql,/v_propio\.verificado_at is not null then\s+return jsonb_build_object\('ok',true,'mostrar',false/);
 assert.match(sql,/'mostrar',v_libre is not null/);
 assert.match(sql,/ya está verificado\. Para cambiarlo, contacta a Administración/);
 assert.match(sql,/insert into access_private\.interfon_llamadas_config\(casa_id,habilitado\) values\(v_casa,true\)/);
 assert.match(sql,/pgp_sym_encrypt/);
 assert.match(sql,/>=5 then/);
});

test("Permisos: residentes autenticados y aprobación solo del servidor",()=>{
 for(const f of ["interfon_residente_registro_estado\\(\\)","interfon_residente_registrar\\(text,boolean\\)"]){
  assert.match(sql,new RegExp("revoke all on function public\\."+f+" from public,anon,authenticated"));
  assert.match(sql,new RegExp("grant execute on function public\\."+f+" to authenticated"));
 }
 assert.match(sql,/grant execute on function public\.interfon_residente_sms_aprobar\(uuid,uuid,text\) to service_role/);
 assert.doesNotMatch(sql,/sms_aprobar\(uuid,uuid,text\) to authenticated/);
});
