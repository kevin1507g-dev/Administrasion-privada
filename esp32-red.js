// Tarjeta "📶 Conexión WiFi" del Panel ESP32 (firmware V12+): señal, caídas y reinicios.
(()=>{
 "use strict";
 const $=id=>document.getElementById(id);
 const esAdmin=()=>typeof profile!=="undefined"&&["admin","owner"].includes(profile?.rol);
 const limpiar=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const fecha=s=>{const d=new Date(s||"");return isNaN(d)?"—":d.toLocaleString("es-MX",{dateStyle:"short",timeStyle:"short"});};
 function duracion(seg){
  seg=Math.max(0,Number(seg)||0);
  if(seg<60)return seg+" s";
  const m=Math.floor(seg/60), s=seg%60;
  if(m<60)return m+" min"+(s?" "+s+" s":"");
  const h=Math.floor(m/60);
  if(h<48)return h+" h "+(m%60)+" min";
  return Math.floor(h/24)+" días "+(h%24)+" h";
 }
 function calidad(rssi){
  if(!Number.isFinite(rssi))return {txt:"—",ico:"",nota:""};
  if(rssi>=-60)return {txt:"Excelente",ico:"🟢",nota:"Señal fuerte."};
  if(rssi>=-70)return {txt:"Buena",ico:"🟢",nota:"Señal suficiente."};
  if(rssi>=-80)return {txt:"Débil",ico:"🟠",nota:"Puede cortarse. Acerca el router o pon un repetidor."};
  return {txt:"Muy débil",ico:"🔴",nota:"Se va a desconectar seguido. Necesita repetidor o antena externa."};
 }
 const MOTIVOS={"2":"Sesión WiFi expiró","3":"El router lo desconectó","4":"Inactividad","8":"Se reconectó (reinicio de WiFi)",
  "15":"Contraseña / saludo con el router falló","200":"Señal perdida (no escucha al router)","201":"No encuentra la red WiFi",
  "202":"Contraseña rechazada","203":"Asociación fallida","204":"Contraseña / saludo con el router falló","205":"Conexión fallida","0":""};
 const REINICIOS={encendido:"Se fue la luz / se conectó",software:"Reinicio por actualización o programa",error:"Falla del programa",
  watchdog:"Se trabó y se reinició solo",bajo_voltaje:"Bajo voltaje (fuente débil)",externo:"Botón de reinicio",otro:"Otro motivo"};
 function pintar(d){
  const e=d?.estado||null;
  const rssi=Number.isFinite(e?.rssi)?e.rssi:NaN, q=calidad(rssi);
  $("esp32RedSenal").textContent=e&&Number.isFinite(rssi)?q.ico+" "+q.txt:"Sin reporte";
  const red=e?.red==="repetidor"?"Conectado al repetidor · ":e?.red==="principal"?"Conectado al router principal · ":"";
  $("esp32RedSenalMeta").textContent=e?red+(Number.isFinite(rssi)?rssi+" dBm · ":"")+q.nota+" Informe: "+fecha(e.rssi_at||e.updated_at)
   :"Instala el firmware V12 para ver la señal.";
  const n=Number(d?.caidas_24h)||0;
  $("esp32RedCaidas").textContent=e?String(n):"—";
  $("esp32RedCaidasMeta").textContent=e?(n?"Desconectado "+duracion(d.segundos_24h)+" en total":"Sin caídas en 24 h")
   +(e.reinicios_wifi?" · WiFi reiniciado "+e.reinicios_wifi+" vez(es) desde el arranque":""):"Sin datos";
  $("esp32RedReinicio").textContent=e?.boot_at?fecha(e.boot_at):"—";
  $("esp32RedReinicioMeta").textContent=e?.reset_reason?(REINICIOS[e.reset_reason]||e.reset_reason)
   +(e.uptime_s!=null?" · encendido hace "+duracion(e.uptime_s):""):"Sin datos";
  const ev=Array.isArray(d?.eventos)?d.eventos:[];
  $("esp32RedTabla").innerHTML=ev.length?ev.map(x=>{
   const que=x.tipo==="wifi"?"📶 Sin WiFi":x.tipo==="internet"?"🌐 Sin internet (WiFi conectado)":"🔄 ESP32 reiniciado";
   const causa=x.tipo==="reinicio"?(REINICIOS[x.motivo]||x.motivo||""):x.tipo==="internet"?"Router sin internet o servidor sin respuesta":(MOTIVOS[x.motivo]??("Código "+x.motivo));
   return `<tr><td>${limpiar(fecha(x.inicio))}</td><td>${que}</td><td>${x.tipo==="reinicio"?"—":limpiar(duracion(x.segundos))}</td><td>${limpiar(causa)}</td><td>${Number.isFinite(x.rssi)?x.rssi+" dBm":"—"}</td></tr>`;
  }).join(""):'<tr><td colspan="5" class="muted">Sin caídas registradas</td></tr>';
 }
 async function cargar(){
  if(!esAdmin()||!$("esp32RedCard"))return;
  const {data,error}=await sb.rpc("esp32_red_estado");
  if(error){$("esp32RedStatus").textContent="No se pudo consultar la conexión: "+error.message;return;}
  $("esp32RedStatus").textContent="";
  pintar(data);
 }
 window.esp32RedPintar=pintar;
 window.esp32RedCargar=cargar;
 document.addEventListener("DOMContentLoaded",()=>{
  const original=window.refreshEsp32Panel;
  if(typeof original==="function"){
   window.refreshEsp32Panel=async function(...a){const r=await original.apply(this,a);cargar().catch(()=>{});return r;};
  }
 });
})();
