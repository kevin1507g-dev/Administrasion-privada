// Pruebas locales: dedos → destino, puerta peatonal «próximamente», mantenimiento y firmware V7.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";

const leer=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const sql=leer("database/control_digital_peatonal_mantenimiento_20261209.sql");
const html=leer("index.html");
const bio=leer("biometrico.js");
const fw=leer("firmware/ESP32_Residencial_V7_PEATONAL.ino.txt");

test("Índice derecho abre el portón e índice izquierdo la puerta peatonal",()=>{
 assert.match(sql,/check \(dedo in \('indice_derecho','indice_izquierdo'\)\)/);
 assert.match(sql,/v_target:=case when s\.dedo='indice_izquierdo' then 'peatonal' else 'porton' end/);
 assert.match(html,/huellaAdminRegistrar\('indice_derecho'\)/);
 assert.match(html,/solicitarHuellaResidente\('indice_derecho'\)/);
 assert.doesNotMatch(html+bio,/pulgar_derecho/);
});

test("La puerta peatonal queda como «Próximamente» hasta que Sistema Admin la habilite",()=>{
 assert.match(sql,/peatonal_habilitado boolean not null default false/);
 assert.match(sql,/raise exception 'Puerta peatonal: próximamente\.'/);
 assert.match(sql,/c\.target='peatonal' and not coalesce/);
 assert.match(sql,/Solo Sistema Admin puede habilitar la puerta peatonal/);
 assert.match(html,/id="digitalPeatonalEtiqueta"[^>]*>Próximamente</);
 assert.match(html,/digitalLastStatus\?\.peatonal_habilitado!==true/);
});

test("Mantenimiento bloquea a residentes y deja operar a Administración",()=>{
 const elig=sql.slice(sql.indexOf("function access_private.eligibility"));
 assert.ok(elig.indexOf("if p.rol IN ('admin','owner')")<elig.indexOf("cfg.mantenimiento"));
 assert.match(sql,/Control digital en mantenimiento/);
 assert.match(sql,/grant execute on function public\.control_digital_configurar\(text,text\) to authenticated;/);
 assert.match(html,/id="digitalMantenimientoBtn"/);
 assert.match(html,/id="digitalMantenimientoNotice"/);
 assert.match(html,/sb\.rpc\('control_digital_configurar'/);
});

test("Firmware V7: relevador peatonal en GPIO33, sin secretos",()=>{
 assert.match(fw,/const int PEATONAL = 33;/);
 assert.match(fw,/FIRMWARE_VERSION_CODE = 7;/);
 assert.match(fw,/gpio_set_level\(GPIO_NUM_33, PEATONAL_OFF\)/);
 assert.match(fw,/const bool PEATONAL_ACTIVO_EN_ALTO = false;/);
 assert.match(fw,/strcmp\(target,"peatonal"\)==0\) pin=PEATONAL/);
 assert.ok(fw.indexOf("digitalWrite(PEATONAL,PEATONAL_OFF);")<fw.indexOf("pinMode(PEATONAL,OUTPUT);"));
 for(const k of ["WIFI_SSID","WIFI_PASSWORD","PUBLISHABLE_KEY","DEVICE_TOKEN","OTA_DEVICE_TOKEN"])
  assert.match(fw,new RegExp(k+' = "CAMBIA_'));
});

test("Mantenimiento: aviso encima del panel y Camión de basura deshabilitado",()=>{
 const basura=leer("database/basura_mantenimiento_20261209.sql");
 assert.match(basura,/and not coalesce\(mantenimiento,false\)/);
 assert.match(basura,/Camión de basura deshabilitado/);
 assert.ok(html.indexOf('id="digitalMantenimientoNotice"')<html.indexOf("<h2>📲 Control digital</h2>"));
 assert.match(html,/#controlDigital\.digitalEnMantenimiento > :not\(\.digitalMantenimientoNotice\)/);
 assert.match(html,/\['digitalPortonBtn','digitalPeatonalProximamenteBtn','basuraStartBtn','paqueteriaStartBtn'\]/);
});
