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
 // Los residentes ya no solicitan huellas: solo Administración las registra.
 assert.doesNotMatch(html,/solicitarHuellaResidente\(/);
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

test("Portón de 2 hojas: solo Administración, basura abre 2 hojas y firmware V8 en GPIO18",()=>{
 const sql2=leer("database/porton_dos_hojas_20261210.sql");
 const fw8=leer("firmware/ESP32_Residencial_V8_DOS_HOJAS.ino.txt");
 assert.match(sql2,/check \(target in \('peatonal','porton','porton_2hojas'\)\)/);
 assert.match(sql2,/Abrir las 2 hojas es solo para Administración/);
 assert.match(sql2,/c\.target='porton_2hojas' and not coalesce\(\(e->>'admin'\)::boolean,false\)/);
 assert.match(sql2,/'hojas',case when v_garbage is not null then 2 else 1 end/);
 assert.match(html,/id="digitalPortonOpciones"/);
 assert.match(html,/digitalPortonElegir\('porton_2hojas'\)/);
 assert.match(html,/if\(!isAdminProfileRole\(profile\?\.rol\)\)return requestDigitalAccess\('porton'\);/);
 assert.match(fw8,/const int PORTON2 = 18;/);
 assert.match(fw8,/FIRMWARE_VERSION_CODE = 8;/);
 assert.match(fw8,/strcmp\(target,"porton_2hojas"\)==0\) pin=PORTON2/);
 assert.match(fw8,/gpio_set_level\(GPIO_NUM_18, PORTON2_OFF\)/);
 assert.match(fw8,/startEventOpening\(key, cJSON_IsNumber\(hojas\) && hojas->valueint==2\)/);
 assert.ok(fw8.indexOf("digitalWrite(PORTON2,PORTON2_OFF);\n  pinMode(PORTON2,OUTPUT);")>0);
 for(const k of ["WIFI_SSID","WIFI_PASSWORD","PUBLISHABLE_KEY","DEVICE_TOKEN","OTA_DEVICE_TOKEN"])
  assert.match(fw8,new RegExp(k+' = "CAMBIA_'));
});

test("Pulgar derecho abre las 2 hojas y solo es para Administración",()=>{
 const p=leer("database/huella_pulgar_dos_hojas_20261210.sql");
 const lector=leer("huellas-lector.js");
 assert.match(p,/when 'pulgar_derecho' then 'porton_2hojas'/);
 assert.match(p,/when v_target='porton_2hojas' and not v_admin then/);
 assert.match(p,/create trigger huella_pulgar_solo_admin before insert or update/);
 assert.match(html,/huellaAdminRegistrar\('pulgar_derecho'\)/);
 assert.doesNotMatch(bio,/\.from\('solicitudes_huella'\)\.insert/);
 assert.match(lector,/El pulgar derecho \(2 hojas\) es solo para cuentas de Administración/);
});

test("Lector de huellas sin límites (servidor y firmware V8.0.1)",()=>{
 const sl=leer("database/huellas_sin_limites_20261211.sql");
 const fw8=leer("firmware/ESP32_Residencial_V8_DOS_HOJAS.ino.txt");
 const acceso=sl.slice(sl.indexOf("function public.huella_acceso"),sl.indexOf("function public.huella_persona_guardar"));
 assert.doesNotMatch(acceso,/interval '1 hour'|interval '3 seconds'/);
 assert.doesNotMatch(sl.slice(sl.indexOf("function public.huella_capturar"),sl.indexOf("function public.huella_acceso")),/Demasiados intentos/);
 assert.doesNotMatch(sl,/ya tiene 15 personas/);
 assert.match(sl,/check \(slot between 1 and 1499\)/);
 assert.doesNotMatch(fw8,/fingerLockUntil=now\+60000UL/);
 assert.match(fw8,/slot>1499/);
});
