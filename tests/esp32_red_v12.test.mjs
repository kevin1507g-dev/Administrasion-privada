// Pruebas locales: diagnóstico de red V12 (firmware, SQL y tarjeta del Panel ESP32).
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import test from "node:test";

const leer=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const sql=leer("database/esp32_red_diagnostico_20261212.sql");
const js=leer("esp32-red.js");
const html=leer("index.html");
const fw=leer("firmware/ESP32_Residencial_V12_DIAGNOSTICO_RED.ino.txt");

function entorno({rol="admin",data=null,error=null}={}){
 const els={};
 ["esp32RedCard","esp32RedSenal","esp32RedSenalMeta","esp32RedCaidas","esp32RedCaidasMeta","esp32RedReinicio",
  "esp32RedReinicioMeta","esp32RedTabla","esp32RedStatus"].forEach(id=>els[id]={id,textContent:"",innerHTML:""});
 const llamadas=[];let listo;
 const ctx={console,Number,String,Math,Date,Array,Promise,profile:{rol},
  sb:{rpc:async f=>{llamadas.push(f);return{data,error};}},
  document:{getElementById:id=>els[id]??null,addEventListener:(t,f)=>{if(t==="DOMContentLoaded")listo=f;}},
  refreshEsp32Panel:async()=>"orig"};
 ctx.window=ctx;vm.createContext(ctx);vm.runInContext(js,ctx);listo();
 return {ctx,els,llamadas};
}
const datos={estado:{rssi:-78,rssi_at:"2026-12-12T17:00:00Z",reset_reason:"bajo_voltaje",boot_at:"2026-12-12T16:00:00Z",reinicios_wifi:1,uptime_s:3700},
 caidas_24h:2,segundos_24h:135,reinicios_24h:1,
 eventos:[{tipo:"internet",inicio:"2026-12-12T17:19:00Z",segundos:40,motivo:"0",rssi:-70},
  {tipo:"wifi",inicio:"2026-12-12T17:10:00Z",segundos:95,motivo:"200",rssi:-82},
  {tipo:"reinicio",inicio:"2026-12-12T16:00:00Z",segundos:0,motivo:"bajo_voltaje",rssi:null}]};

test("firmware V12: versión, diagnóstico y reinicio solo del WiFi",()=>{
 assert.match(fw,/#define FW_CODE 12\b/);
 assert.match(fw,/ESP32RES-OTA\|/);
 assert.match(fw,/WIFI_REINICIO_MS\s*=?\s*120000/);
 assert.match(fw,/NET_REINICIO_MS\s*=?\s*300000/);
 assert.match(fw,/"esp32_red_reportar"/);
 assert.match(fw,/esp_reset_reason\(\)/);
 assert.match(fw,/WiFi\.disconnect\(true,false\)/);
 assert.doesNotMatch(fw,/ESP\.restart\(\);\s*\/\/\s*red/i);
 assert.match(fw,/CAMBIA_/,"la plantilla no debe llevar secretos");
});

test("SQL: token del equipo, límites, 30 días y solo administración lee",()=>{
 assert.match(sql,/access_private\.huella_token_ok\(p_token\)/);
 assert.match(sql,/limit 20/);
 assert.match(sql,/interval '30 days'/);
 assert.match(sql,/security definer set search_path = ''/);
 assert.match(sql,/not in \('admin','owner'\)/);
 assert.match(sql,/revoke all on function public\.esp32_red_estado\(\) from public, anon/);
 assert.doesNotMatch(sql,/grant usage on schema access_private/i);
});

test("tarjeta presente en el Panel ESP32 y script cargado",()=>{
 assert.match(html,/id="esp32RedCard"/);
 assert.match(html,/esp32-red\.js\?v=\d+/);
});

test("pinta señal, caídas, reinicio y causas en español",async()=>{
 const {ctx,els,llamadas}=entorno({data:datos});
 assert.equal(await ctx.refreshEsp32Panel(),"orig");
 await new Promise(r=>setTimeout(r,5));
 assert.deepEqual(llamadas,["esp32_red_estado"]);
 assert.match(els.esp32RedSenal.textContent,/Débil/);
 assert.match(els.esp32RedSenalMeta.textContent,/-78 dBm/);
 assert.equal(els.esp32RedCaidas.textContent,"2");
 assert.match(els.esp32RedCaidasMeta.textContent,/2 min 15 s/);
 assert.match(els.esp32RedReinicioMeta.textContent,/Bajo voltaje/);
 assert.match(els.esp32RedTabla.innerHTML,/Señal perdida/);
 assert.match(els.esp32RedTabla.innerHTML,/Sin internet/);
 assert.match(els.esp32RedTabla.innerHTML,/ESP32 reiniciado/);
});

test("sin reporte (firmware anterior) y residente no consulta",async()=>{
 const a=entorno({data:{estado:null,eventos:[],caidas_24h:0}});
 await a.ctx.esp32RedCargar();
 assert.equal(a.els.esp32RedSenal.textContent,"Sin reporte");
 assert.match(a.els.esp32RedSenalMeta.textContent,/V12/);
 const b=entorno({rol:"residente",data:datos});
 await b.ctx.esp32RedCargar();
 assert.equal(b.llamadas.length,0);
});

test("escapa HTML de la base",()=>{
 const {ctx,els}=entorno();
 ctx.esp32RedPintar({estado:{rssi:-50},eventos:[{tipo:"reinicio",inicio:null,motivo:"<img src=x>"}]});
 assert.doesNotMatch(els.esp32RedTabla.innerHTML,/<img/);
});

test("V13: dos redes, red del repetidor ignorada si no se configuró, y panel muestra la red",async()=>{
 const fw13=leer("firmware/ESP32_Residencial_V13_DOS_REDES.ino.txt");
 const sql13=leer("database/esp32_red_dos_redes_20261214.sql");
 assert.match(fw13,/#define FW_CODE 13\b/);
 assert.match(fw13,/WIFI_SSID_2 = "CAMBIA_NOMBRE_REPETIDOR"/);
 assert.match(fw13,/strncmp\(WIFI_SSID_2,"CAMBIA_",7\)!=0/);
 assert.match(fw13,/scanNetworks/);
 assert.match(fw13,/"p_red"/);
 assert.match(sql13,/p_red text default null/);
 assert.match(sql13,/drop function if exists public\.esp32_red_reportar\(text,int,int,bigint,text,jsonb\)/);
 const {ctx,els}=entorno();
 ctx.esp32RedPintar({estado:{rssi:-58,red:"repetidor"},eventos:[]});
 assert.match(els.esp32RedSenalMeta.textContent,/repetidor/);
 assert.match(els.esp32RedSenal.textContent,/Excelente/);
});
