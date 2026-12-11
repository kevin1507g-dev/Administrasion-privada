// Publicación de firmware OTA desde el Panel ESP32 (exclusivo de Sistema Admin).
// El navegador valida el .bin (imagen ESP32, marca de versión V9+, SHA-256), lo sube al
// bucket privado esp32-ota y lo registra con esp32_ota_publicar. El ESP32 lo instala solo.
(()=>{
 "use strict";
 const $=id=>document.getElementById(id);
 const MAX=4194304;
 const esOwner=()=>typeof profile!=="undefined"&&profile?.rol==="owner";
 const limpiar=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const fecha=s=>{const d=new Date(s||"");return isNaN(d)?"—":d.toLocaleString("es-MX",{dateStyle:"short",timeStyle:"short"});};
 const mb=n=>(Number(n)/1048576).toLocaleString("es-MX",{maximumFractionDigits:2})+" MB";
 let estado={device:null,releases:[]}, listo=null, ocupado=false;

 function minimo(){
  const instalada=Number.isInteger(estado.device?.version_code)?estado.device.version_code:0;
  const max=estado.releases.reduce((m,r)=>Math.max(m,Number(r.version_code)||0),0);
  return Math.max(instalada,max);
 }
 function pintar(){
  const d=estado.device;
  const pend=estado.releases.find(r=>r.enabled&&r.version_code>(d?.version_code||0));
  $("esp32OtaDevice").textContent="Instalada: "+(Number.isInteger(d?.version_code)?"V"+d.version_code:"sin reporte")
   +" · último informe: "+fecha(d?.last_seen_at)
   +(pend?" · ⏳ V"+pend.version_code+" pendiente de instalar (hasta 10 min)":"");
  const tb=$("esp32OtaTabla");
  if(!estado.releases.length){tb.innerHTML='<tr><td colspan="6" class="muted">Sin versiones registradas</td></tr>';return;}
  tb.innerHTML=estado.releases.map(r=>{
   const code=Number(r.version_code)|0;
   const instalada=d?.version_code===code;
   const st=instalada?"✅ Instalada":r.enabled?"🟢 Publicada":"⏸️ En pausa";
   const btn=instalada||code<(d?.version_code||0)?"":r.enabled
    ?`<button type="button" class="mini" onclick="esp32OtaActivar(${code},false)">⏸️ Pausar</button>`
    :`<button type="button" class="mini primary" onclick="esp32OtaActivar(${code},true)">▶️ Publicar</button>`;
   return `<tr><td>V${code}</td><td>${limpiar(r.version)}</td><td>${mb(r.size_bytes)}</td><td>${limpiar(fecha(r.created_at))}</td><td>${st}</td><td>${btn}</td></tr>`;
  }).join("");
 }
 async function cargar(){
  if(!esOwner()||!$("esp32OtaCard"))return;
  const {data,error}=await sb.rpc("esp32_ota_listar");
  if(error){$("esp32OtaStatus").textContent="No se pudo consultar OTA: "+error.message;return;}
  estado={device:data?.device||null,releases:Array.isArray(data?.releases)?data.releases:[]};
  pintar();
 }
 function aviso(txt,ok){
  $("esp32OtaInfo").innerHTML=txt;
  $("esp32OtaPublicarBtn").disabled=!ok;
 }
 async function revisarArchivo(){
  listo=null; aviso("",false);
  const f=$("esp32OtaFile").files?.[0];
  if(!f)return;
  if(!/\.bin$/i.test(f.name))return aviso("❌ Debe ser un archivo .bin.",false);
  if(/merged|bootloader|partitions/i.test(f.name))
   return aviso("❌ Ese archivo no es la aplicación. Usa el <code>.ino.bin</code> (sin merged/bootloader/partitions).",false);
  if(f.size<4096||f.size>MAX)return aviso("❌ Tamaño no válido ("+mb(f.size)+"). Máximo 4 MB.",false);
  const buf=new Uint8Array(await f.arrayBuffer());
  if(buf[0]!==0xE9)return aviso("❌ No es una imagen de firmware ESP32 válida.",false);
  const texto=new TextDecoder("latin1").decode(buf);
  const m=texto.match(/ESP32RES-OTA\|(\d{1,6})\|([0-9A-Za-z][0-9A-Za-z._-]{0,63})\|/);
  if(!m)return aviso("❌ El archivo no tiene la marca de versión OTA. Compílalo desde el firmware V9 o posterior (con <code>FW_CODE</code> y <code>FW_VERSION</code>).",false);
  const code=parseInt(m[1],10), version=m[2], min=minimo();
  if(code<=min)return aviso(`❌ Este firmware es V${code}; debe ser mayor que V${min}. Sube <code>FW_CODE</code> a ${min+1} y vuelve a exportar.`,false);
  const sha=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",buf)),b=>b.toString(16).padStart(2,"0")).join("");
  listo={file:f,code,version,sha,size:f.size,path:`panel/v${code}-${sha.slice(0,12)}.bin`};
  aviso(`✅ Firmware <b>V${code}</b> · ${limpiar(version)} · ${mb(f.size)}<br><span class="muted" style="font-size:12px">SHA-256: ${sha}</span>`,true);
 }
 async function publicar(){
  if(ocupado||!listo||!esOwner())return;
  const x=listo;
  if(!confirm(`¿Publicar el firmware V${x.code} (${x.version})?\n\nEl ESP32 lo descargará en los próximos 10 minutos y se reiniciará unos segundos. Hazlo cuando no se esté usando el portón.`))return;
  ocupado=true; $("esp32OtaPublicarBtn").disabled=true;
  const st=$("esp32OtaStatus");
  try{
   st.textContent="Subiendo archivo…";
   const up=await sb.storage.from("esp32-ota").upload(x.path,x.file,{contentType:"application/octet-stream",upsert:false});
   if(up.error&&!/exist|duplicate/i.test(up.error.message||""))throw up.error;
   st.textContent="Registrando versión…";
   const {error}=await sb.rpc("esp32_ota_publicar",{p_version:x.version,p_version_code:x.code,p_object_path:x.path,p_sha256:x.sha,p_size_bytes:x.size});
   if(error){await sb.storage.from("esp32-ota").remove([x.path]).catch(()=>{});throw error;}
   st.textContent=`✅ V${x.code} publicada. El ESP32 la instalará en ≤10 min.`;
   $("esp32OtaFile").value=""; listo=null; aviso("",false);
   await cargar();
  }catch(e){
   st.textContent="❌ "+(e?.message||"No se pudo publicar.");
   $("esp32OtaPublicarBtn").disabled=!listo;
  }finally{ocupado=false;}
 }
 window.esp32OtaActivar=async(code,on)=>{
  if(!esOwner())return;
  if(on&&!confirm(`¿Publicar de nuevo V${code}? El ESP32 la instalará si su versión es menor.`))return;
  const {error}=await sb.rpc("esp32_ota_activar",{p_version_code:code,p_enabled:on});
  $("esp32OtaStatus").textContent=error?"❌ "+error.message:(on?"▶️ V"+code+" publicada.":"⏸️ V"+code+" en pausa.");
  await cargar();
 };
 window.esp32OtaCargar=cargar;

 document.addEventListener("DOMContentLoaded",()=>{
  $("esp32OtaFile")?.addEventListener("change",()=>revisarArchivo().catch(e=>aviso("❌ "+limpiar(e?.message||e),false)));
  $("esp32OtaPublicarBtn")?.addEventListener("click",publicar);
  const original=window.refreshEsp32Panel;
  if(typeof original==="function"){
   window.refreshEsp32Panel=async function(...a){const r=await original.apply(this,a);cargar().catch(()=>{});return r;};
  }
 });
})();
