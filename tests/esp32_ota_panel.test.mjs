// Pruebas locales: publicación de firmware OTA desde el Panel ESP32 (Sistema Admin).
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createHash, webcrypto} from "node:crypto";
import vm from "node:vm";
import test from "node:test";

const leer=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const sql=leer("database/esp32_ota_panel_20261211.sql");
const js=leer("esp32-ota.js");
const html=leer("index.html");
const fw=leer("firmware/ESP32_Residencial_V9_OTA_PANEL.ino.txt");

function binario(marca,{primero=0xE9,tam=8192}={}){
 const b=Buffer.alloc(tam,0x20);b[0]=primero;
 if(marca)Buffer.from(marca,"latin1").copy(b,1000);
 return b;
}
function entorno({rol="owner",device=8,releases=[{version_code:5,version:"5",enabled:true,size_bytes:1,created_at:null}]}={}){
 const els={};
 const el=id=>els[id]??=({id,value:"",textContent:"",innerHTML:"",disabled:false,files:[],handlers:{},
  addEventListener(t,f){this.handlers[t]=f;}});
 ["esp32OtaCard","esp32OtaFile","esp32OtaInfo","esp32OtaPublicarBtn","esp32OtaStatus","esp32OtaDevice","esp32OtaTabla"].forEach(el);
 const llamadas=[];let listo;
 const sb={
  rpc:async(f,a)=>{llamadas.push([f,a]);
   if(f==="esp32_ota_listar")return{data:{device:{version_code:device,last_seen_at:null},releases}};
   return{data:{ok:true},error:null};},
  storage:{from:b=>({upload:async(p,file,o)=>{llamadas.push(["upload",b,p,o]);return{error:null};},
   remove:async p=>{llamadas.push(["remove",p]);return{};}})}
 };
 const ctx={console,TextDecoder,crypto:webcrypto,Uint8Array,Array,Number,String,Math,Date,Promise,
  confirm:()=>true,profile:{rol},sb,
  document:{getElementById:id=>els[id]??null,addEventListener:(t,f)=>{if(t==="DOMContentLoaded")listo=f;}},
  refreshEsp32Panel:async()=>"orig"};
 ctx.window=ctx;
 vm.createContext(ctx);vm.runInContext(js,ctx);listo();
 const elegir=async(buf,name="ESP32_Residencial_V9_OTA_PANEL.ino.bin")=>{
  els.esp32OtaFile.files=[{name,size:buf.length,arrayBuffer:async()=>buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.length)}];
  await els.esp32OtaFile.handlers.change();await new Promise(r=>setTimeout(r,5));
 };
 return {ctx,els,llamadas,elegir};
}

test("Tarjeta OTA solo para Sistema Admin y script cargado",()=>{
 assert.match(html,/id="esp32OtaCard" class="card ownerOnly hidden"/);
 assert.match(html,/esp32-ota\.js\?v=\d+/);
 new Function(js);
});

test("Firmware V9 incluye la marca de versión que lee el panel",()=>{
 assert.match(fw,/#define FW_CODE 9\n/);
 assert.match(fw,/OTA_BIN_MARKER\[\] = "ESP32RES-OTA\|" FW_STR\(FW_CODE\) "\|" FW_VERSION "\|"/);
 assert.match(fw,/Serial\.println\(OTA_BIN_MARKER\)/);
 assert.match(fw,/CAMBIA_TOKEN_OTA/);
 assert.doesNotMatch(fw,/sb_publishable_|WIFI_PASS\s*=\s*"(?!CAMBIA)/);
});

test("Acepta un .bin V9 válido, lo sube y lo publica con su SHA-256",async()=>{
 const {els,llamadas,elegir,ctx}=entorno();
 await ctx.refreshEsp32Panel();await new Promise(r=>setTimeout(r,5));
 const buf=binario("ESP32RES-OTA|9|9.0.0-ota-panel|");
 await elegir(buf);
 assert.equal(els.esp32OtaPublicarBtn.disabled,false,els.esp32OtaInfo.innerHTML);
 const sha=createHash("sha256").update(buf).digest("hex");
 await els.esp32OtaPublicarBtn.handlers.click();
 const up=llamadas.find(l=>l[0]==="upload");
 assert.equal(up[1],"esp32-ota");assert.equal(up[2],`panel/v9-${sha.slice(0,12)}.bin`);
 assert.equal(up[3].upsert,false);
 const pub=llamadas.find(l=>l[0]==="esp32_ota_publicar");
 assert.deepEqual({...pub[1]},{p_version:"9.0.0-ota-panel",p_version_code:9,p_object_path:up[2],p_sha256:sha,p_size_bytes:8192});
 assert.match(els.esp32OtaStatus.textContent,/V9 publicada/);
});

test("Rechaza binarios sin marca, con versión vieja, merged o que no son ESP32",async()=>{
 const casos=[
  [binario(null),"x.ino.bin",/marca de versión/],
  [binario("ESP32RES-OTA|8|8.0.2|"),"x.ino.bin",/mayor que V8/],
  [binario("ESP32RES-OTA|9|9.0.0|",{primero:0xFF}),"x.ino.bin",/no es una imagen/i],
  [binario("ESP32RES-OTA|9|9.0.0|"),"x.ino.merged.bin",/no es la aplicación/],
  [binario("ESP32RES-OTA|9|9.0.0|",{tam:4194305}),"x.ino.bin",/Tamaño no válido/],
 ];
 for(const [buf,name,re] of casos){
  const {els,elegir,ctx}=entorno();
  await ctx.refreshEsp32Panel();await new Promise(r=>setTimeout(r,5));
  await elegir(buf,name);
  assert.match(els.esp32OtaInfo.innerHTML,re,name);
  assert.equal(els.esp32OtaPublicarBtn.disabled,true);
 }
});

test("No-owner no consulta ni publica",async()=>{
 const {llamadas,ctx}=entorno({rol:"admin"});
 await ctx.refreshEsp32Panel();await new Promise(r=>setTimeout(r,5));
 assert.equal(llamadas.length,0);
});

test("SQL: solo owner, nada para anon, ruta y versión controladas",()=>{
 assert.match(sql,/p\.rol='owner'/);
 for(const f of ["esp32_ota_listar\\(\\)","esp32_ota_publicar\\(text,integer,text,text,integer\\)","esp32_ota_activar\\(integer,boolean\\)"]){
  assert.match(sql,new RegExp("revoke all on function public\\."+f+" from public, anon;"));
  assert.match(sql,new RegExp("grant execute on function public\\."+f+" to authenticated;"));
 }
 assert.match(sql,/\^panel\/v\[0-9\]\{1,6\}-\[0-9a-f\]\{12\}\[\.\]bin\$/);
 assert.match(sql,/debe ser mayor que/);
 assert.doesNotMatch(sql,/grant usage on schema access_private/);
});
