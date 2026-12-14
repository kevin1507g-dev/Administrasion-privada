// Reporte de pagos con comprobante.
// Residente: elige cuotas y cuenta, sube el comprobante; el navegador lo lee (folio, monto,
// terminación, fecha) y lo envía con reportar_pago. Administración: revisa y aprueba/rechaza.
(()=>{
 "use strict";
 const $=id=>document.getElementById(id);
 const h=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const pesos=n=>new Intl.NumberFormat("es-MX",{style:"currency",currency:"MXN"}).format(Number(n||0));
 const fecha=s=>{if(!s)return "—";const d=new Date(String(s).length===10?s+"T12:00:00":s);return isNaN(d)?"—":d.toLocaleDateString("es-MX",{day:"numeric",month:"short",year:"numeric"});};
 const fechaHora=s=>{const d=new Date(s||"");return isNaN(d)?"—":d.toLocaleString("es-MX",{dateStyle:"short",timeStyle:"short"});};
 const rol=()=>typeof profile!=="undefined"?profile?.rol:null;
 const esAdmin=()=>["admin","owner"].includes(rol());
 // Listas globales de la app (declaradas con let en index.html).
 const LISTAS={
  cuotas:()=>typeof cuotas!=="undefined"?cuotas:[],
  cuotasArchivadas:()=>typeof cuotasArchivadas!=="undefined"?cuotasArchivadas:[],
  pagos:()=>typeof pagos!=="undefined"?pagos:[],
  metodosPago:()=>typeof metodosPago!=="undefined"?metodosPago:[],
  profiles:()=>typeof profiles!=="undefined"?profiles:[]
 };
 const lista=n=>{const v=LISTAS[n]?.();return Array.isArray(v)?v:[];};
 const MAX_BYTES=10*1024*1024;
 const ESTADOS={pendiente:"⏳ En revisión",aprobado:"✅ Aprobado",rechazado:"❌ Rechazado",cancelado:"🚫 Cancelado"};

 let reportes=[], cargando=false;
 // Estado del formulario del residente.
 let archivo=null, lectura=null, subido=null, enviando=false, leyendo=0;

 // ---------------- Datos ----------------
 function saldoCuota(q){
  const pagado=lista("pagos").filter(p=>String(p.cuota_id)===String(q.id)).reduce((s,p)=>s+Number(p.monto||0),0);
  return Math.max(0,Math.round((Number(q.monto||0)-pagado)*100)/100);
 }
 function cuotasPendientes(){
  const enRevision=new Set(reportes.filter(r=>r.estado==="pendiente").flatMap(r=>(r.cuota_ids||[]).map(String)));
  return lista("cuotas")
   .filter(q=>q.estado!=="pagada"&&q.archivada!==true&&String(q.casa_id)===String(profile?.casa_id))
   .map(q=>({...q,saldo:saldoCuota(q),enRevision:enRevision.has(String(q.id))}))
   .filter(q=>q.saldo>0)
   .sort((a,b)=>String(a.vencimiento||"").localeCompare(String(b.vencimiento||""))||a.id-b.id);
 }
 const metodosConTerminacion=()=>lista("metodosPago").filter(m=>m.activo!==false&&Array.isArray(m.terminaciones)&&m.terminaciones.length);
 const todasTerminaciones=()=>[...new Set(metodosConTerminacion().flatMap(m=>m.terminaciones))];
 function seleccionadas(){
  return [...document.querySelectorAll("#rpCuotas input[type=checkbox]:checked")].map(x=>Number(x.value));
 }
 function saldoSeleccionado(){
  const ids=new Set(seleccionadas().map(String));
  return Math.round(cuotasPendientes().filter(q=>ids.has(String(q.id))).reduce((s,q)=>s+q.saldo,0)*100)/100;
 }

 async function cargar(){
  if(cargando||!["residente","admin","owner"].includes(rol()))return;
  cargando=true;
  try{
   const {data,error}=await sb.from("reportes_pago")
    .select("id,casa_id,residente_id,cuota_ids,metodo_pago_id,metodo_nombre,folio,monto,terminacion,fecha_pago,comprobante_path,detectado,editado_manual,estado,motivo_rechazo,pago_ids,revisado_por,revisado_el,created_at")
    .order("created_at",{ascending:false}).limit(300);
   if(error)throw error;
   reportes=data||[];
  }catch(e){
   const box=esAdmin()?$("reportesPagoAdmin"):$("rpMisReportes");
   if(box)box.innerHTML=`<p class="muted">No se pudieron cargar los reportes: ${h(e?.message||e)}</p>`;
   return;
  }finally{cargando=false;}
  pintar();
 }

 // ---------------- Residente ----------------
 function pintarResidente(){
  if(rol()!=="residente"||!$("reportePagoForm"))return;
  const pend=cuotasPendientes();
  const marcadas=new Set(seleccionadas().map(String));
  $("rpCuotas").innerHTML=pend.length?pend.map(q=>`<label class="rp-cuota${q.enRevision?" rp-bloq":""}">
    <input type="checkbox" value="${Number(q.id)}" ${q.enRevision?"disabled":""} ${marcadas.has(String(q.id))?"checked":""}>
    <span><b>${h(q.concepto||"Cuota")}</b> · ${pesos(q.saldo)}${q.vencimiento?` · vence ${h(fecha(q.vencimiento))}`:""}${q.enRevision?" · <em>ya reportada, en revisión</em>":""}</span></label>`).join("")
   :'<p class="muted">No tienes cuotas pendientes. 🎉</p>';
  const ms=metodosConTerminacion();
  const previo=$("rpMetodo").value;
  $("rpMetodo").innerHTML=ms.length?'<option value="">Selecciona la cuenta…</option>'+ms.map(m=>
   `<option value="${Number(m.id)}">${h(m.nombre)}${m.banco?" · "+h(m.banco):""} · termina en ${m.terminaciones.map(h).join(" / ")}</option>`).join("")
   :'<option value="">La administración aún no registra sus cuentas</option>';
  if(ms.some(m=>String(m.id)===previo))$("rpMetodo").value=previo;
  else if(ms.length===1)$("rpMetodo").value=String(ms[0].id);
  $("rpSinCuentas").hidden=!!ms.length;
  validar();
  const mios=reportes.filter(r=>String(r.casa_id)===String(profile?.casa_id));
  $("rpMisReportes").innerHTML=mios.length?mios.map(r=>`<div class="rp-item rp-${h(r.estado)}">
    <div class="rp-fila"><b>${pesos(r.monto)}</b><span class="badge">${ESTADOS[r.estado]||h(r.estado)}</span></div>
    <div class="muted">Folio ${h(r.folio)} · ${h(r.metodo_nombre)} ••••${h(r.terminacion)} · ${h(fecha(r.fecha_pago))} · enviado ${h(fechaHora(r.created_at))}</div>
    ${r.estado==="rechazado"&&r.motivo_rechazo?`<div class="rp-motivo">Motivo: ${h(r.motivo_rechazo)}</div>`:""}
    ${r.estado==="pendiente"&&String(r.residente_id)===String(user?.id)?`<button type="button" class="mini" onclick="reportePagoCancelar('${h(r.id)}')">Cancelar reporte</button>`:""}
   </div>`).join(""):'<p class="muted">Aún no has reportado pagos.</p>';
 }

 function estadoCampo(id,detectado){
  const el=$(id+"Nota");if(!el)return;
  const v=$(id).value.trim();
  if(!lectura){el.textContent="";return;}
  const igual=id==="rpMonto"?detectado!==""&&detectado!=null&&Math.abs(Number(detectado)-Number(v))<0.01:String(detectado)===v;
  if(detectado&&igual)el.textContent="✅ Leído del comprobante";
  else if(detectado)el.textContent="✍️ Corregido a mano (el comprobante decía "+detectado+")";
  else el.textContent=v?"✍️ Escrito a mano":"⚠️ No se pudo leer: escríbelo";
 }
 function validar(){
  if(!$("rpEnviar"))return;
  const msgs=[];let ok=true;
  const ids=seleccionadas();
  if(!ids.length){ok=false;msgs.push("Selecciona las cuotas que pagaste.");}
  const m=metodosConTerminacion().find(x=>String(x.id)===$("rpMetodo").value);
  if(!m){ok=false;msgs.push("Selecciona la cuenta a la que pagaste.");}
  if(!archivo){ok=false;msgs.push("Sube tu comprobante.");}
  const term=$("rpTerminacion").value.trim();
  if(m&&/^\d{4}$/.test(term)){
   if(m.terminaciones.includes(term))msgs.push(`✅ La terminación ${term} coincide con la cuenta de la administración.`);
   else{ok=false;msgs.push(`❌ La terminación ${term} no es de la cuenta "${m.nombre}" (termina en ${m.terminaciones.join(" / ")}). Revisa que hayas pagado a la cuenta correcta.`);}
  }else if(archivo&&lectura){ok=false;msgs.push("Escribe los últimos 4 dígitos de la cuenta o tarjeta a la que pagaste.");}
  if(lectura?.datos?.terminacionAproximada)msgs.push("⚠️ La terminación se leyó con poca claridad; confirma que sea la correcta.");
  const monto=Number($("rpMonto").value);
  const saldo=saldoSeleccionado();
  if(archivo&&lectura){
   if(!(monto>0)){ok=false;msgs.push("Escribe el monto pagado.");}
   else if(ids.length&&monto>saldo+0.009){ok=false;msgs.push(`❌ El monto (${pesos(monto)}) es mayor que el saldo de las cuotas seleccionadas (${pesos(saldo)}). Selecciona más cuotas.`);}
   else if(ids.length&&Math.abs(monto-saldo)<0.01)msgs.push(`✅ El monto cubre las cuotas seleccionadas.`);
   else if(ids.length)msgs.push(`⚠️ Pago parcial: ${pesos(monto)} de ${pesos(saldo)}.`);
   if($("rpFolio").value.trim().replace(/[^A-Za-z0-9]/g,"").length<4){ok=false;msgs.push("Escribe el folio, clave de rastreo o número de operación.");}
  }
  $("rpValidacion").innerHTML=msgs.map(x=>`<div>${h(x)}</div>`).join("");
  $("rpEnviar").disabled=!ok||enviando||!lectura;
  const d=lectura?.datos||{};
  estadoCampo("rpFolio",d.folio);estadoCampo("rpMonto",d.monto!=null?String(d.monto):"");
  estadoCampo("rpTerminacion",d.terminacion);estadoCampo("rpFecha",d.fecha);
 }

 async function elegirArchivo(){
  const f=$("rpArchivo").files?.[0];
  archivo=null;lectura=null;subido=null;
  $("rpDatos").hidden=true;$("rpVista").innerHTML="";
  if(!f){validar();return;}
  const pdf=f.type==="application/pdf"||/\.pdf$/i.test(f.name);
  if(!pdf&&!/^image\//.test(f.type)){$("rpEscaneo").textContent="❌ Sube una foto, captura de pantalla o PDF.";validar();return;}
  if(f.size>MAX_BYTES){$("rpEscaneo").textContent="❌ El archivo pesa más de 10 MB.";validar();return;}
  archivo=f;
  if(!pdf){
   const url=URL.createObjectURL(f);
   $("rpVista").innerHTML=`<img src="${url}" alt="Comprobante" class="rp-img">`;
  }else $("rpVista").innerHTML=`<div class="muted">📄 ${h(f.name)}</div>`;
  const turno=++leyendo;
  $("rpEscaneo").textContent="🔍 Leyendo el comprobante… (la primera vez tarda un poco más)";
  let res;
  try{
   res=await window.comprobanteLeer(f,{terminaciones:todasTerminaciones(),montos:[saldoSeleccionado(),...cuotasPendientes().map(q=>q.saldo)]},
    p=>{if(turno===leyendo)$("rpEscaneo").textContent=`🔍 Leyendo el comprobante… ${p}%`;});
  }catch(e){
   res={texto:"",datos:{folio:"",monto:null,terminacion:"",fecha:""}};
   if(turno===leyendo)$("rpEscaneo").textContent="⚠️ No se pudo leer automáticamente ("+(e?.message||e)+"). Escribe los datos a mano.";
  }
  if(turno!==leyendo)return;
  lectura=res;
  const d=res.datos;
  $("rpFolio").value=d.folio||"";
  $("rpMonto").value=d.monto!=null?Number(d.monto).toFixed(2):"";
  $("rpTerminacion").value=d.terminacion||"";
  $("rpFecha").value=d.fecha||"";
  // Si la terminación leída es de otra cuenta registrada, seleccionarla.
  const m=metodosConTerminacion().find(x=>x.terminaciones.includes(d.terminacion));
  if(m)$("rpMetodo").value=String(m.id);
  const leidos=[d.folio,d.monto!=null,d.terminacion,d.fecha].filter(Boolean).length;
  if(res.texto)$("rpEscaneo").textContent=leidos===4?"✅ Se leyeron todos los datos. Revísalos antes de enviar."
   :`Se leyeron ${leidos} de 4 datos. Completa los que falten mirando tu comprobante.`;
  $("rpDatos").hidden=false;
  validar();
 }

 async function subirComprobante(){
  const pdf=archivo.type==="application/pdf"||/\.pdf$/i.test(archivo.name);
  if(subido&&subido.archivo===archivo)return subido.path;
  let blob=archivo,ext="pdf",tipo="application/pdf";
  if(!pdf){
   blob=await window.comprobanteComprimir(archivo).catch(()=>null);
   if(blob){ext="jpg";tipo="image/jpeg";}
   else{blob=archivo;tipo=archivo.type;ext=({"image/png":"png","image/webp":"webp","image/jpeg":"jpg"})[tipo];
    if(!ext)throw new Error("Formato de imagen no compatible. Usa JPG o PNG.");}
  }
  const path=`comprobantes/${user.id}/${crypto.randomUUID()}.${ext}`;
  const {error}=await sb.storage.from("condominio-media").upload(path,blob,{contentType:tipo,upsert:false});
  if(error)throw new Error("No se pudo subir el comprobante: "+error.message);
  subido={archivo,path};
  return path;
 }

 async function enviar(){
  if(enviando)return;
  validar();
  if($("rpEnviar").disabled)return;
  enviando=true;$("rpEnviar").disabled=true;$("rpEnviar").textContent="Enviando…";
  try{
   const path=await subirComprobante();
   const d=lectura?.datos||{};
   const {data,error}=await sb.rpc("reportar_pago",{
    p_cuota_ids:seleccionadas(),p_metodo_pago_id:Number($("rpMetodo").value),
    p_folio:$("rpFolio").value.trim(),p_monto:Math.round(Number($("rpMonto").value)*100)/100,
    p_terminacion:$("rpTerminacion").value.trim(),p_fecha:$("rpFecha").value||null,
    p_comprobante_path:path,p_texto_ocr:String(lectura?.texto||"").slice(0,8000),
    p_detectado:{folio:d.folio||"",monto:d.monto!=null?String(d.monto):"",terminacion:d.terminacion||"",fecha:d.fecha||""}
   });
   if(error)throw error;
   if(!data?.ok)throw new Error("No se pudo enviar el reporte.");
   alert("✅ Reporte enviado. La administración lo revisará y tu cuota quedará pagada al aprobarlo.");
   limpiarFormulario();
   await cargar();
  }catch(e){
   alert("❌ "+(e?.message||e));
  }finally{
   enviando=false;$("rpEnviar").textContent="📤 Enviar reporte";validar();
  }
 }
 function limpiarFormulario(){
  archivo=null;lectura=null;subido=null;leyendo++;
  $("rpArchivo").value="";$("rpVista").innerHTML="";$("rpEscaneo").textContent="";$("rpDatos").hidden=true;
  ["rpFolio","rpMonto","rpTerminacion","rpFecha"].forEach(id=>$(id).value="");
  document.querySelectorAll("#rpCuotas input:checked").forEach(x=>x.checked=false);
 }

 window.reportePagoCancelar=async id=>{
  if(!confirm("¿Cancelar este reporte de pago?"))return;
  const {error}=await sb.rpc("cancelar_reporte_pago",{p_id:id});
  if(error)return alert("❌ "+error.message);
  await cargar();
 };

 // ---------------- Administración ----------------
 function nombreResidente(id){return lista("profiles").find(p=>String(p.id)===String(id))?.nombre||"Residente";}
 function numeroCasa(id){try{return casaNumero(id)||"?";}catch(_){return "?";}}
 function cuotasTexto(ids){
  const qs=lista("cuotas").concat(lista("cuotasArchivadas"));
  return (ids||[]).map(i=>{const q=qs.find(x=>String(x.id)===String(i));return q?`${h(q.concepto||"Cuota")} (${pesos(q.monto)})`:"Cuota #"+Number(i);}).join("<br>");
 }
 function tarjetaAdmin(r){
  const m=lista("metodosPago").find(x=>String(x.id)===String(r.metodo_pago_id));
  const coincide=m&&Array.isArray(m.terminaciones)&&m.terminaciones.includes(r.terminacion);
  const d=r.detectado||{};
  const dif=[];
  if(r.editado_manual){
   if((d.folio||"")!==r.folio)dif.push(`folio leído: ${d.folio?h(d.folio):"—"}`);
   if(!(d.monto&&Math.abs(Number(d.monto)-Number(r.monto))<0.01))dif.push(`monto leído: ${d.monto?h(pesos(d.monto)):"—"}`);
   if((d.terminacion||"")!==r.terminacion)dif.push(`terminación leída: ${d.terminacion?h(d.terminacion):"—"}`);
  }
  const pend=r.estado==="pendiente";
  return `<div class="rp-item rp-${h(r.estado)}" id="rp-${h(r.id)}">
   <div class="rp-fila"><b>Casa ${h(numeroCasa(r.casa_id))} · ${pesos(r.monto)}</b><span class="badge">${ESTADOS[r.estado]||h(r.estado)}</span></div>
   <div class="rp-grid">
    <div><span class="muted">Residente</span><br>${h(nombreResidente(r.residente_id))}</div>
    <div><span class="muted">Folio</span><br><b>${h(r.folio)}</b></div>
    <div><span class="muted">Cuenta</span><br>${h(r.metodo_nombre)} ••••${h(r.terminacion)} ${coincide?"✅":"⚠️"}</div>
    <div><span class="muted">Fecha del pago</span><br>${h(fecha(r.fecha_pago))}</div>
    <div class="full"><span class="muted">Cuotas</span><br>${cuotasTexto(r.cuota_ids)}</div>
   </div>
   <div class="rp-lectura">${r.editado_manual?`✍️ El residente corrigió datos a mano (${dif.join(" · ")||"revisar"}). Compáralos con el comprobante.`:"🤖 Datos leídos automáticamente del comprobante."}</div>
   ${r.estado==="rechazado"&&r.motivo_rechazo?`<div class="rp-motivo">Motivo: ${h(r.motivo_rechazo)}</div>`:""}
   <div class="muted">Enviado ${h(fechaHora(r.created_at))}${r.revisado_el&&!pend?` · revisado ${h(fechaHora(r.revisado_el))}`:""}</div>
   <div class="rp-vista" id="rpv-${h(r.id)}"></div>
   <div class="actions" style="margin-top:10px">
    <button type="button" class="mini" onclick="reportePagoVer('${h(r.id)}')">📄 Ver comprobante</button>
    ${pend?`<button type="button" class="mini primary" onclick="reportePagoResolver('${h(r.id)}',true)">✅ Aprobar y registrar pago</button>
    <button type="button" class="mini danger" onclick="reportePagoResolver('${h(r.id)}',false)">❌ Rechazar</button>`:""}
   </div></div>`;
 }
 function pintarAdmin(){
  if(!esAdmin()||!$("reportesPagoAdmin"))return;
  const pend=reportes.filter(r=>r.estado==="pendiente");
  const resto=reportes.filter(r=>r.estado!=="pendiente").slice(0,60);
  $("reportesPagoAdmin").innerHTML=pend.length?pend.map(tarjetaAdmin).join(""):'<p class="muted">No hay pagos reportados pendientes de revisión.</p>';
  $("reportesPagoHistorial").innerHTML=resto.length?resto.map(tarjetaAdmin).join(""):'<p class="muted">Sin reportes revisados.</p>';
  $("reportesPagoHistorialN").textContent=resto.length?`(${resto.length})`:"";
  const sinTerm=lista("metodosPago").filter(m=>m.activo!==false&&!(m.terminaciones||[]).length).length;
  const ok=metodosConTerminacion().length;
  $("reportesPagoAviso").innerHTML=!ok?'⚠️ Para que los residentes puedan reportar pagos, registra la terminación de tu tarjeta o cuenta en <b>💵 Métodos de pago</b>.'
   :sinTerm?`ℹ️ ${sinTerm} método(s) de pago activos no tienen terminación registrada y no aparecen para reportar.`:"";
  window.cuotasSeccionesContador?.("reportados",pend.length);
 }
 window.reportePagoVer=async id=>{
  const r=reportes.find(x=>x.id===id);const box=$("rpv-"+id);
  if(!r||!box)return;
  if(box.innerHTML){box.innerHTML="";return;}
  box.textContent="Cargando…";
  const {data,error}=await sb.storage.from("condominio-media").createSignedUrl(r.comprobante_path,300);
  if(error||!data?.signedUrl){box.textContent="No se pudo abrir el comprobante: "+(error?.message||"");return;}
  box.innerHTML=/\.pdf$/i.test(r.comprobante_path)
   ?`<a href="${h(data.signedUrl)}" target="_blank" rel="noopener">📄 Abrir PDF del comprobante</a>`
   :`<a href="${h(data.signedUrl)}" target="_blank" rel="noopener"><img src="${h(data.signedUrl)}" alt="Comprobante" class="rp-img"></a>`;
 };
 window.reportePagoResolver=async(id,aprobar)=>{
  const r=reportes.find(x=>x.id===id);if(!r)return;
  let motivo=null;
  if(aprobar){
   if(!confirm(`¿Aprobar el pago de ${pesos(r.monto)} (folio ${r.folio}) de la casa ${numeroCasa(r.casa_id)}?\n\nVerifica en tu banco que el dinero llegó. Se registrará el pago y la cuota quedará pagada.`))return;
  }else{
   motivo=prompt("Motivo del rechazo (el residente lo verá):","No se encontró el depósito en la cuenta");
   if(motivo===null)return;
   if(motivo.trim().length<3)return alert("Escribe el motivo del rechazo.");
  }
  const {error}=await sb.rpc("resolver_reporte_pago",{p_id:id,p_aprobar:aprobar,p_motivo:motivo});
  if(error)return alert("❌ "+error.message);
  if(aprobar&&typeof loadAll==="function")await loadAll();
  await cargar();
 };

 function pintar(){pintarResidente();pintarAdmin();}

 window.reportePagoCargar=cargar;
 window.reportePagoPintar=pintar;
 window.reportePagoEstado=()=>({reportes,archivo,lectura});

 function iniciar(){
  $("rpArchivo")?.addEventListener("change",()=>elegirArchivo());
  $("rpEnviar")?.addEventListener("click",enviar);
  $("rpCuotas")?.addEventListener("change",validar);
  $("rpMetodo")?.addEventListener("change",validar);
  ["rpFolio","rpMonto","rpTerminacion","rpFecha"].forEach(id=>$(id)?.addEventListener("input",validar));
  // Recargar reportes cada vez que la app recarga sus datos.
  const original=window.loadAll;
  if(typeof original==="function"){
   window.loadAll=async function(...a){const r=await original.apply(this,a);cargar().catch(()=>{});return r;};
  }
 }
 if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",iniciar,{once:true});
 else iniciar();
})();
