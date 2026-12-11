// Pruebas locales del lector de huellas R503 Pro (sin hardware ni red).
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";

const leer=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const sql=leer("database/huellas_lector_r503_20261209.sql");
const js=leer("huellas-lector.js");
const bio=leer("biometrico.js");
const html=leer("index.html");
const fw=leer("firmware/ESP32_Residencial_V6_HUELLA.ino.txt");

test("La interfaz carga el control remoto del lector",()=>{
 new Function(js);new Function(bio);
 assert.match(html,/huellas-lector\.js\?v=\d+/);
 assert.match(html,/biometrico\.js\?v=\d+/);
 assert.match(html,/huellaAdminRegistrar\('indice_izquierdo'\)/);
 assert.match(bio,/huellaCapturar\('\$\{id\}'\)/);
 assert.match(bio,/huellaBorrar\('\$\{id\}'\)/);
 for(const f of ["huella_capturar","huella_borrar","huella_orden_estado","huella_lector_estado","huella_lector_configurar","huella_admin_registrar"])assert.match(js,new RegExp('"'+f+'"'));
});

test("Solo el ESP32 (con su credencial) usa las funciones anónimas",()=>{
 assert.match(sql,/grant execute on function public\.huella_dispositivo\(text,uuid,text,text,text,jsonb\) to anon,authenticated/);
 assert.match(sql,/grant execute on function public\.huella_acceso\(text,integer\) to anon,authenticated/);
 for(const f of ["huella_capturar\\(uuid\\)","huella_borrar\\(uuid\\)","huella_orden_estado\\(uuid\\)","huella_lector_estado\\(\\)","huella_lector_configurar\\(boolean\\)","huella_admin_registrar\\(uuid,text\\)"])
  assert.match(sql,new RegExp("grant execute on function public\\."+f+" to authenticated;"));
 assert.equal((sql.match(/huella_token_ok\(p_token\)/g)||[]).length,2);
 assert.match(sql,/token_hash=extensions\.digest\(p_token,'sha256'\)/);
});

test("La apertura con huella respeta las reglas del Control digital",()=>{
 assert.match(sql,/e:=access_private\.eligibility\(s\.residente_id\)/);
 for(const regla of ["Modo Evento activo","Control digital pausado","Equipo en pruebas de administración","interval '3 seconds'","pausadas por la administración"])assert.match(sql,new RegExp(regla));
 assert.match(sql,/insert into access_private\.commands\(actor_id,target,state,expires_at,dispatched_at\) values\(s\.residente_id,'porton','dispatched'/);
 assert.match(sql,/'borrar',true/);
});

test("Firmware V6: pines 16/17, sin secretos y sin bloquear el loop",()=>{
 assert.match(fw,/FINGER_RX = 16/);
 assert.match(fw,/FINGER_TX = 17/);
 assert.match(fw,/#include <Adafruit_Fingerprint\.h>/);
 assert.match(fw,/FIRMWARE_VERSION_CODE = 6;/);
 for(const s of ["WIFI_SSID","WIFI_PASSWORD","DEVICE_TOKEN","OTA_DEVICE_TOKEN","PUBLISHABLE_KEY"])assert.match(fw,new RegExp("const char\\* "+s+' = "CAMBIA_'));
 assert.match(fw,/rpc\/"\+fn/);
 assert.match(fw,/postRpc\("huella_acceso",b\)/);
 assert.match(fw,/beginPulse\(cmdId,cmdTarget\.c_str\(\)\)/);
 assert.match(fw,/fingerJob\.state==JOB_NONE &&/);
 assert.doesNotMatch(fw,/\.setInsecure\(/);
});

test("Huellas también para Sistema Admin y Administración",()=>{
 const sqlAdm=leer("database/huellas_admin_owner_20261209.sql");
 assert.match(sqlAdm,/alter column casa_id drop not null/);
 assert.match(sqlAdm,/Solo Sistema Admin puede registrar huellas de otras cuentas administrativas/);
 assert.match(sqlAdm,/when not v_admin and not d\.residents_enabled/);
 assert.match(sqlAdm,/e:=access_private\.eligibility\(s\.residente_id\)/);
 assert.match(html,/\['owner','admin'\]\.includes\(p\.rol\)/);
});
