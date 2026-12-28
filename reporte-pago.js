// Reporte de pagos con comprobante.
// Residente: elige la cuenta y sube el comprobante. El servidor lo analiza (función escanear-comprobante:
// IA de visión + validaciones antifraude: CLABE, clave de rastreo SPEI, cuenta destino, fecha, duplicados)
// y llena el formulario. Solo si el escáner lo verificó, no se cambió nada y la cuenta coincide, el pago
// se aprueba solo (reportar_pago decide en el servidor): cubre la deuda (de la más antigua) y el
// excedente adelanta mensualidades. Si el escáner no está disponible, se lee en el teléfono (Tesseract)
// y el pago pasa a revisión. Un comprobante o folio repetido se rechaza solo.
// Administración: revisa los pendientes con el análisis del escáner; Owner puede rechazar (revertir)
// un pago ya aprobado.
(()=>{
 "use strict";
 const $=id=>document.getElementById(id);
 const h=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const pesos=n=>new Intl.NumberFormat("es-MX",{style:"currency",currency:"MXN"}).format(Number(n||0));
 const fecha=s=>{if(!s)return "—";const d=new Date(String(s).length===10?s+"T12:00:00":s);return isNaN(d)?"—":d.toLocaleDateString("es-MX",{day:"numeric",month:"short",year:"numeric"});};
 const mes=s=>{if(!s)return "—";const d=new Date(String(s).slice(0,10)+"T12:00:00");return isNaN(d)?"—":d.toLocaleDateString("es-MX",{month:"long",year:"numeric"});};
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
 const MAX_ADELANTO=24;
 const ESTADOS={pendiente:"⏳ En revisión",aprobado:"✅ Aprobado",rechazado:"❌ Rechazado",cancelado:"🚫 Cancelado"};
 const estadoTexto=r=>r.estado==="aprobado"&&r.aprobado_auto?"✅ Aprobado automáticamente"
  :r.estado==="rechazado"&&r.rechazo_auto?"🚫 Rechazado automáticamente"
  :r.estado==="rechazado"&&r.revertido_el?"↩️ Rechazado y revertido":(ESTADOS[r.estado]||r.estado);

 const ESCANER="escanear-comprobante?forceFunctionRegion=us-west-2";
 const ESCANER_MS=60000;
 const norm=s=>String(s??"").toLowerCase().replace(/[^a-z0-9]/g,"");
 const DECISION={auto:"✅ Verificado",revisar:"🔎 Por revisar",rechazar:"🚫 Repetido"};
 const MOTIVO_REVISION={
  sin_escaneo:"No pasó por el escáner del servidor (se leyó en el teléfono).",
  editado:"Se cambiaron datos leídos del comprobante.",
  escaner:"El escáner encontró detalles por revisar.",
  cuenta:"La cuenta elegida no coincide con la del comprobante."
 };
 const COLS_REP="id,casa_id,residente_id,cuota_ids,metodo_pago_id,metodo_nombre,folio,monto,terminacion,fecha_pago,comprobante_path,detectado,editado_manual,estado,motivo_rechazo,pago_ids,revisado_por,revisado_el,created_at,aprobado_auto,rechazo_auto,aplicacion,revertido_el";
 const COLS_ESC="id,creado_at,casa_id,reporte_id,decision,riesgo,hallazgos,vigente,duplicado_de,tipo_operacion,estado_operacion,monto,moneda,fecha_hora,fecha_operacion,banco_emisor,banco_receptor,cuenta_destino_clabe,cuenta_destino_terminacion,nombre_beneficiario,clave_rastreo,numero_referencia,folio_operacion,concepto,confianza,metodo_pago_id,modelo";

 let reportes=[], cargando=false, resumen=null, escaneos=[];
 // Estado del formulario del residente.
 let archivo=null, lectura=null, subido=null, enviando=false, leyendo=0;

 // ---------------- Datos ----------------
 function saldoCuota(q){
  const pagado=lista("pagos").filter(p=>String(p.cuota_id)===String(q.id)).reduce((s,p)=>s+Number(p.monto||0),0);
  return Math.max(0,Math.round((Number(q.monto||0)-pagado)*100)/100);
 }
 function cuotasPendientes(){
  return lista("cuotas")
   .filter(q=>q.estado!=="pagada"&&q.archivada!==true&&String(q.casa_id)===String(profile?.casa_id))
   .map(q=>({...q,saldo:saldoCuota(q)}))
   .filter(q=>q.saldo>0)
   .sort((a,b)=>String(a.vencimiento||"").localeCompare(String(b.vencimiento||""))||a.id-b.id);
 }
 const metodosConTerminacion=()=>lista("metodosPago").filter(m=>m.activo!==false&&Array.isArray(m.terminaciones)&&m.terminaciones.length);
 const todasTerminaciones=()=>[...new Set(metodosConTerminacion().flatMap(m=>m.terminaciones))];
 const deudaTotal=()=>resumen&&Number.isFinite(Number(resumen.deuda))?Number(resumen.deuda)
  :Math.round(cuotasPendientes().reduce((s,q)=>s+q.saldo,0)*100)/100;
 const cuotaMensual=()=>Number(resumen?.cuota_mensual)>0?Number(resumen.cuota_mensual):0;

 // Vista previa de cómo se aplicará el monto (el servidor hace el cálculo definitivo).
 function plan(monto){
  const deuda=deudaTotal(), cm=cuotaMensual();
  const aDeuda=Math.min(monto,deuda);
  let resto=Math.round((monto-aDeuda)*100)/100;
  const completos=cm?Math.min(MAX_ADELANTO,Math.floor((resto+0.009)/cm)):0;
  resto=Math.round((resto-completos*cm)*100)/100;
  const parcial=cm&&completos<MAX_ADELANTO&&resto>0.009?resto:0;
  const sobra=cm?Math.max(0,Math.round((resto-parcial)*100)/100):resto;
  return {deuda,aDeuda,completos,parcial,sobra,cm};
 }

 async function cargar(){
  if(cargando||!["residente","admin","owner"].includes(rol()))return;
  cargando=true;
  try{
   const [rep,res,esc]=await Promise.all([
    leerReportes(),
    rol()==="residente"?sb.rpc("reporte_pago_resumen"):Promise.resolve({data:null}),
    leerEscaneos()
   ]);
   if(rep.error)throw rep.error;
   reportes=rep.data||[];
   if(!res.error)resumen=res.data||null;
   escaneos=esc;
  }catch(e){
   const box=esAdmin()?$("reportesPagoAdmin"):$("rpMisReportes");
   if(box)box.innerHTML=`<p class="muted">No se pudieron cargar los reportes: ${h(e?.message||e)}</p>`;
   return;
  }finally{cargando=false;}
  pintar();
 }

 const consultaReportes=cols=>sb.from("reportes_pago").select(cols).order("created_at",{ascending:false}).limit(300);
 async function leerReportes(){
  const r=await consultaReportes(COLS_REP+",motivo_revision");
  // Mientras no se aplique la migración del escáner, la columna no existe.
  return r.error&&/motivo_revision/.test(String(r.error.message||""))?await consultaReportes(COLS_REP):r;
 }
 // Análisis del escáner (solo Administración y Sistema Admin los revisan aquí).
 async function leerEscaneos(){
  if(!esAdmin())return [];
  try{
   const {data,error}=await sb.from("comprobantes_transferencia").select(COLS_ESC).order("creado_at",{ascending:false}).limit(400);
   return error||!Array.isArray(data)?[]:data;
  }catch(_){return [];}
 }
 const escaneoDe=id=>escaneos.find(e=>e.reporte_id&&String(e.reporte_id)===String(id))||null;

 // Llama al escáner del servidor. Lanza error si no responde a tiempo o no está disponible.
 async function escanear(body){
  if(typeof sb==="undefined"||!sb?.functions?.invoke)throw new Error("El escáner no está disponible.");
  let reloj;
  const tiempo=new Promise((_,mal)=>{reloj=setTimeout(()=>mal(new Error("El escáner tardó demasiado.")),ESCANER_MS);});
  try{
   const {data,error}=await Promise.race([sb.functions.invoke(ESCANER,{body}),tiempo]);
   if(error){
    let msg=error.message||"No se pudo usar el escáner.";
    try{const j=await error.context?.clone?.().json();if(j?.error)msg=j.error;}catch(_){}
    throw new Error(msg);
   }
   if(!data?.ok)throw new Error(data?.error||"Respuesta inválida del escáner.");
   return data;
  }finally{clearTimeout(reloj);}
 }
 const listaHallazgos=hs=>{
  const malos=(Array.isArray(hs)?hs:[]).filter(x=>x&&x.nivel!=="ok");
  return malos.length?`<ul class="rp-hallazgos">${malos.map(x=>`<li class="rp-h-${h(x.nivel)}">${x.nivel==="error"?"❌":"⚠️"} ${h(x.mensaje)}</li>`).join("")}</ul>`:"";
 };
 const correctos=hs=>{
  const n=(Array.isArray(hs)?hs:[]).filter(x=>x?.nivel==="ok").length;
  return n?`<div class="muted">✓ ${n} verificaci${n>1?"ones correctas":"ón correcta"}</div>`:"";
 };
 const cuandoEsc=e=>e?.fecha_hora?fechaHora(e.fecha_hora):e?.fecha_operacion?fecha(e.fecha_operacion):"";
 // Resumen para el residente al subir su comprobante.
 function panelResidente(e){
  const d=e.datos||{};
  const filas=[["Banco",[d.banco_emisor,d.banco_receptor].filter(Boolean).join(" → ")],["Beneficiario",d.nombre_beneficiario],
   ["Fecha y hora",cuandoEsc(d)],["Clave de rastreo",d.clave_rastreo||d.folio_operacion],["Concepto",d.concepto]].filter(x=>x[1]);
  return `<div class="rp-escaner rp-esc-${h(e.decision)}">
   <div class="rp-fila"><b>🤖 Escáner</b><span class="badge">${h(DECISION[e.decision]||e.decision)}</span></div>
   ${filas.length?`<div class="rp-grid">${filas.map(([k,v])=>`<div><span class="muted">${h(k)}</span><br>${h(v)}</div>`).join("")}</div>`:""}
   ${listaHallazgos(e.hallazgos)}${correctos(e.hallazgos)}
  </div>`;
 }

 function textoAplicacion(a){
  if(!a)return "";
  const partes=[];
  const deuda=(a.pagos_deuda||[]);
  if(deuda.length)partes.push("Deuda pagada: "+deuda.map(x=>`${h(x.concepto||"Cuota")} ${pesos(x.monto)}`).join(", "));
  const ad=(a.adelantos||[]);
  if(ad.length)partes.push("Mensualidades adelantadas: "+ad.map(x=>h(mes(x.periodo))+(x.completo?"":` (abono ${pesos(x.monto)})`)).join(", "));
  if(a.pagado_hasta_nuevo&&a.pagado_hasta_nuevo!==a.pagado_hasta_anterior)partes.push("Cubierto hasta "+h(fecha(a.pagado_hasta_nuevo)));
  return partes.join("<br>");
 }

 // ---------------- Residente ----------------
 function pintarResidente(){
  if(rol()!=="residente"||!$("reportePagoForm"))return;
  const pend=cuotasPendientes();
  const deuda=deudaTotal(), cm=cuotaMensual();
  $("rpCuotas").innerHTML=`<div class="rp-deuda"><div><span class="muted">Tu deuda actual</span><br><b class="rp-total">${pesos(deuda)}</b></div>
   ${cm?`<div><span class="muted">Mensualidad</span><br><b>${pesos(cm)}</b></div>`:""}
   <div><span class="muted">Cubierto hasta</span><br><b>${resumen?.pagado_hasta?h(fecha(resumen.pagado_hasta)):"—"}</b></div></div>
   ${pend.length?`<ul class="rp-lista">${pend.map(q=>`<li>${h(q.concepto||"Cuota")} · ${pesos(q.saldo)}${q.vencimiento?` · vence ${h(fecha(q.vencimiento))}`:""}</li>`).join("")}</ul>`
    :'<p class="muted">No tienes cuotas pendientes. 🎉</p>'}
   <p class="muted">Tu pago se aplica primero a la deuda más antigua.${cm?` Si pagas de más, se adelantan mensualidades de ${pesos(cm)} automáticamente.`:""}</p>`;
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
    <div class="rp-fila"><b>${pesos(r.monto)}</b><span class="badge">${h(estadoTexto(r))}</span></div>
    <div class="muted">Folio ${h(r.folio)} · ${h(r.metodo_nombre)} ••••${h(r.terminacion)} · ${h(fecha(r.fecha_pago))} · enviado ${h(fechaHora(r.created_at))}</div>
    ${r.estado==="aprobado"&&r.aplicacion?`<div class="rp-lectura">${textoAplicacion(r.aplicacion)}</div>`:""}
    ${r.estado==="pendiente"?`<div class="rp-lectura">${h(r.motivo_revision?MOTIVO_REVISION[r.motivo_revision]||"":r.editado_manual?"Cambiaste datos leídos del comprobante.":"")} La administración lo revisará.</div>`:""}
    ${r.estado==="rechazado"&&r.motivo_rechazo?`<div class="rp-motivo">Motivo: ${h(r.motivo_rechazo)}</div>`:""}
    ${r.estado==="pendiente"&&String(r.residente_id)===String(user?.id)?`<button type="button" class="mini" onclick="reportePagoCancelar('${h(r.id)}')">Cancelar reporte</button>`:""}
   </div>`).join(""):'<p class="muted">Aún no has reportado pagos.</p>';
 }

 function estadoCampo(id,detectado){
  const el=$(id+"Nota");if(!el)return;
  const v=$(id).value.trim();
  if(!lectura){el.textContent="";return;}
  const igual=id==="rpMonto"?detectado!==""&&detectado!=null&&Math.abs(Number(detectado)-Number(v))<0.01:String(detectado)===v;
  if(detectado&&igual)el.textContent=lectura.escaneo?"✅ Leído por el escáner":"✅ Leído del comprobante";
  else if(detectado)el.textContent="✍️ Corregido a mano (el comprobante decía "+detectado+")";
  else el.textContent=v?"✍️ Escrito a mano":"⚠️ No se pudo leer: escríbelo";
 }
 // Misma comparación que hace reportar_pago en el servidor.
 function editadoAMano(){
  const d=lectura?.datos||{};
  const folio=$("rpFolio").value.trim(), term=$("rpTerminacion").value.trim(), monto=Number($("rpMonto").value), f=$("rpFecha").value;
  const mismoMonto=d.monto!=null&&Math.abs(Number(d.monto)-monto)<0.01;
  if(lectura?.escaneo){
   const x=lectura.escaneo.datos||{};
   const folios=[x.clave_rastreo,x.folio_operacion].map(norm).filter(Boolean);
   return !(folios.includes(norm(folio))&&d.terminacion&&d.terminacion===term&&mismoMonto&&(!f||!d.fecha||f===d.fecha));
  }
  return !(d.folio&&d.folio===folio&&d.terminacion&&d.terminacion===term&&mismoMonto);
 }
 function validar(){
  if(!$("rpEnviar"))return;
  const msgs=[];let ok=true;
  const m=metodosConTerminacion().find(x=>String(x.id)===$("rpMetodo").value);
  if(!m){ok=false;msgs.push("Selecciona la cuenta a la que pagaste.");}
  if(!archivo){ok=false;msgs.push("Sube tu comprobante.");}
  const term=$("rpTerminacion").value.trim();
  if(m&&/^\d{4}$/.test(term)){
   if(m.terminaciones.includes(term))msgs.push(`✅ La terminación ${term} coincide con la cuenta de la administración.`);
   else{ok=false;msgs.push(`❌ La terminación ${term} no es de la cuenta "${m.nombre}" (termina en ${m.terminaciones.join(" / ")}). Revisa que hayas pagado a la cuenta correcta.`);}
  }else if(archivo&&lectura){ok=false;msgs.push("Escribe los últimos 4 dígitos de la cuenta o tarjeta a la que pagaste.");}
  if(lectura?.datos?.terminacionAproximada)msgs.push("⚠️ La terminación se leyó con poca claridad; confirma que sea la correcta.");
  if(lectura?.datos?.folioDudoso&&lectura.datos.folio===$("rpFolio").value.trim())
   msgs.push("⚠️ El folio se leyó con poca claridad (el símbolo # suele confundirse con un número); compáralo con tu comprobante.");
  const monto=Number($("rpMonto").value);
  if(archivo&&lectura){
   if(!(monto>0)){ok=false;msgs.push("Escribe el monto pagado.");}
   else{
    const p=plan(monto);
    if(p.sobra>0.009){
     ok=false;
     msgs.push(p.cm?`❌ El monto supera tu deuda más ${MAX_ADELANTO} mensualidades adelantadas.`
      :`❌ El monto (${pesos(monto)}) es mayor que tu deuda (${pesos(p.deuda)}) y no hay mensualidad configurada para adelantar.`);
    }else{
     const partes=[];
     if(p.aDeuda>0)partes.push(p.aDeuda>=p.deuda-0.009?`liquidas tu deuda (${pesos(p.aDeuda)})`:`abonas ${pesos(p.aDeuda)} de tu deuda de ${pesos(p.deuda)}`);
     if(p.completos)partes.push(`adelantas ${p.completos} mensualidad${p.completos>1?"es":""}`);
     if(p.parcial)partes.push(`abonas ${pesos(p.parcial)} a la siguiente`);
     msgs.push(`💡 Con ${pesos(monto)} ${partes.join(", ")||"no hay nada que pagar"}.`);
    }
   }
   if($("rpFolio").value.trim().replace(/[^A-Za-z0-9]/g,"").length<4){ok=false;msgs.push("Escribe el folio, clave de rastreo o número de operación.");}
   const esc=lectura.escaneo;
   if(esc?.decision==="rechazar"){
    ok=false;msgs.push("🚫 Este comprobante ya se usó en otro pago y no se puede volver a enviar. Si crees que es un error, acude a la administración.");
   }else if(esc){
    if(editadoAMano())msgs.push("✍️ Cambiaste datos leídos por el escáner: el pago pasará a revisión de la administración.");
    else if(esc.decision!=="auto")msgs.push("🔎 El escáner encontró detalles: la administración revisará el pago antes de registrarlo.");
    else if(String(esc.metodo_pago_id||"")!==$("rpMetodo").value)msgs.push("⚠️ La cuenta elegida no es la del comprobante: el pago pasará a revisión.");
    else msgs.push("🤖 Verificado por el escáner: el pago se aprobará automáticamente.");
   }else{
    msgs.push(editadoAMano()
     ?"✍️ Cambiaste o escribiste datos a mano: el pago pasará a revisión de la administración."
     :"📱 Datos leídos en tu teléfono (sin el escáner del servidor): la administración revisará el pago.");
   }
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
  $("rpDatos").hidden=true;$("rpVista").innerHTML="";if($("rpEscaner"))$("rpEscaner").innerHTML="";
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
  const aviso=t=>{if(turno===leyendo)$("rpEscaneo").textContent=t;};
  let res=null, sinEscaner="";
  // 1) Escáner del servidor: sube el comprobante y lo analiza (IA + validaciones).
  try{
   aviso("📤 Subiendo el comprobante…");
   const path=await subirComprobante();
   if(turno!==leyendo)return;
   aviso("🤖 Analizando el comprobante… (unos segundos)");
   const esc=await escanear({path});
   if(turno!==leyendo)return;
   const fm=esc.formulario||{};
   res={escaneo:esc,texto:"",datos:{folio:fm.folio||"",monto:fm.monto??null,terminacion:fm.terminacion||"",fecha:fm.fecha||""}};
  }catch(e){
   if(turno!==leyendo)return;
   sinEscaner=String(e?.message||e).slice(0,160);
  }
  // 2) Respaldo: se lee en el teléfono y el pago pasa a revisión.
  if(!res){
   aviso("🔍 Leyendo el comprobante en tu teléfono… (la primera vez tarda un poco más)");
   try{
    const deuda=deudaTotal(),cm=cuotaMensual();
    res=await window.comprobanteLeer(f,{terminaciones:todasTerminaciones(),
     montos:[deuda,...cuotasPendientes().map(q=>q.saldo),...(cm?[1,2,3,6,12].map(n=>deuda+n*cm):[])]},
     p=>aviso(`🔍 Leyendo el comprobante en tu teléfono… ${p}%`));
   }catch(e){
    res={texto:"",datos:{folio:"",monto:null,terminacion:"",fecha:""}};
    aviso("⚠️ No se pudo leer automáticamente ("+(e?.message||e)+"). Escribe los datos a mano (el pago pasará a revisión).");
   }
  }
  if(turno!==leyendo)return;
  lectura=res;
  const d=res.datos;
  $("rpFolio").value=d.folio||"";
  $("rpMonto").value=d.monto!=null?Number(d.monto).toFixed(2):"";
  $("rpTerminacion").value=d.terminacion||"";
  $("rpFecha").value=d.fecha||"";
  // La cuenta: la que el escáner reconoció o, si no, la de la terminación leída.
  const ms=metodosConTerminacion();
  const m=ms.find(x=>res.escaneo?.metodo_pago_id&&String(x.id)===String(res.escaneo.metodo_pago_id))
   ||ms.find(x=>x.terminaciones.includes(d.terminacion));
  if(m)$("rpMetodo").value=String(m.id);
  const leidos=[d.folio,d.monto!=null,d.terminacion,d.fecha].filter(Boolean).length;
  if(res.escaneo){
   const dec=res.escaneo.decision;
   aviso(dec==="auto"?"✅ El escáner verificó tu comprobante. Revisa los datos y envíalo."
    :dec==="rechazar"?"🚫 Este comprobante ya se usó en otro pago."
    :"🔎 El escáner leyó tu comprobante y encontró detalles por revisar.");
   if($("rpEscaner"))$("rpEscaner").innerHTML=panelResidente(res.escaneo);
  }else if(res.texto){
   aviso((sinEscaner?"ℹ️ El escáner del servidor no respondió ("+sinEscaner+"). ":"")
    +(leidos===4?"Se leyeron todos los datos en tu teléfono. Revísalos antes de enviar."
     :`Se leyeron ${leidos} de 4 datos. Completa los que falten mirando tu comprobante.`));
  }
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

 function mensajeResultado(data){
  if(data?.estado==="rechazado")return "🚫 Pago rechazado automáticamente: "+(data.motivo||"folio repetido")+"\n\nSi crees que es un error, acude a la administración.";
  if(data?.estado==="pendiente")return "📥 Reporte enviado. La administración lo revisará antes de registrarlo."
   +(MOTIVO_REVISION[data.motivo_revision]?"\n\nMotivo: "+MOTIVO_REVISION[data.motivo_revision]:"");
  const a=data?.aplicacion||{};
  const partes=[];
  if((a.pagos_deuda||[]).length)partes.push("se pagó tu deuda pendiente");
  const ad=(a.adelantos||[]);
  const completos=ad.filter(x=>x.completo).length;
  if(completos)partes.push(`se adelantaron ${completos} mensualidad${completos>1?"es":""}`);
  if(ad.some(x=>!x.completo))partes.push("se abonó a la siguiente mensualidad");
  return "✅ ¡Pago aprobado y registrado!"+(partes.length?"\n\n"+partes.join(", ")+".":"")
   +(a.pagado_hasta_nuevo&&a.pagado_hasta_nuevo!==a.pagado_hasta_anterior?"\nTu casa queda cubierta hasta "+fecha(a.pagado_hasta_nuevo)+".":"");
 }

 async function enviar(){
  if(enviando)return;
  validar();
  if($("rpEnviar").disabled)return;
  enviando=true;$("rpEnviar").disabled=true;$("rpEnviar").textContent="Enviando…";
  try{
   const path=await subirComprobante();
   const d=lectura?.datos||{};
   const args={
    p_cuota_ids:[],p_metodo_pago_id:Number($("rpMetodo").value),
    p_folio:$("rpFolio").value.trim(),p_monto:Math.round(Number($("rpMonto").value)*100)/100,
    p_terminacion:$("rpTerminacion").value.trim(),p_fecha:$("rpFecha").value||null,
    p_comprobante_path:path,p_texto_ocr:String(lectura?.texto||"").slice(0,8000),
    p_detectado:{folio:d.folio||"",monto:d.monto!=null?String(d.monto):"",terminacion:d.terminacion||"",fecha:d.fecha||""}
   };
   // El análisis del servidor solo se manda si existe (así también funciona antes de la migración).
   if(lectura?.escaneo?.id)args.p_comprobante_id=lectura.escaneo.id;
   const {data,error}=await sb.rpc("reportar_pago",args);
   if(error)throw error;
   if(!data?.ok)throw new Error("No se pudo enviar el reporte.");
   limpiarFormulario();
   alert(mensajeResultado(data));
   if(data.estado==="aprobado"&&typeof loadAll==="function")await loadAll();
   await cargar();
  }catch(e){
   alert("❌ "+(e?.message||e));
  }finally{
   enviando=false;$("rpEnviar").textContent="📤 Enviar pago";validar();
  }
 }
 function limpiarFormulario(){
  archivo=null;lectura=null;subido=null;leyendo++;
  $("rpArchivo").value="";$("rpVista").innerHTML="";$("rpEscaneo").textContent="";$("rpDatos").hidden=true;
  if($("rpEscaner"))$("rpEscaner").innerHTML="";
  ["rpFolio","rpMonto","rpTerminacion","rpFecha"].forEach(id=>$(id).value="");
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
 const CEP="https://www.banxico.org.mx/cep/";
 const RUTA_COMPROBANTE=/^comprobantes\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp|pdf)$/;
 // Análisis del escáner dentro de la tarjeta del reporte.
 function panelAdmin(e,r){
  const term=e.cuenta_destino_terminacion||(e.cuenta_destino_clabe?String(e.cuenta_destino_clabe).slice(-4):"");
  const cuenta=e.cuenta_destino_clabe?String(e.cuenta_destino_clabe):term?"••••"+term:"";
  const otroMonto=r&&e.monto!=null&&Math.abs(Number(e.monto)-Number(r.monto))>=0.01;
  const filas=[
   ["Monto leído",e.monto!=null?pesos(e.monto)+(e.moneda&&e.moneda!=="MXN"?" "+e.moneda:"")+(otroMonto?" ⚠️ distinto al reportado":""):"—"],
   ["Fecha y hora",cuandoEsc(e)||"—"],
   ["Clave de rastreo",e.clave_rastreo||"—"],
   ["Folio / referencia",[e.folio_operacion,e.numero_referencia].filter(Boolean).join(" · ")||"—"],
   ["Banco",(e.banco_emisor||"?")+" → "+(e.banco_receptor||"?")],
   ["Cuenta destino",cuenta||"—"],
   ["Beneficiario",e.nombre_beneficiario||"—"],
   ["Concepto",e.concepto||"—"]];
  // Banxico no tiene API pública del CEP: se deja a la mano lo que pide su formulario.
  const cep=e.clave_rastreo&&e.tipo_operacion!=="mismo_banco"?`<div class="rp-cep"><a href="${CEP}" target="_blank" rel="noopener">🏦 Verificar en Banxico (CEP)</a>
    <span class="muted">Datos para el formulario: fecha ${h(e.fecha_operacion||"—")} · clave de rastreo ${h(e.clave_rastreo)} · emisor ${h(e.banco_emisor||"—")} · receptor ${h(e.banco_receptor||"—")} · cuenta ${h(cuenta||"—")} · monto ${h(e.monto!=null?Number(e.monto).toFixed(2):"—")}</span></div>`:"";
  return `<div class="rp-escaner rp-esc-${h(e.decision)} rp-riesgo-${h(e.riesgo)}">
   <div class="rp-fila"><b>🤖 Escáner IA</b><span class="badge">${h(DECISION[e.decision]||e.decision)} · riesgo ${h(e.riesgo)}</span></div>
   <div class="rp-grid">${filas.map(([k,v])=>`<div><span class="muted">${h(k)}</span><br>${h(v)}</div>`).join("")}</div>
   ${listaHallazgos(e.hallazgos)}${correctos(e.hallazgos)}${cep}
  </div>`;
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
  const pend=r.estado==="pendiente", aprobado=r.estado==="aprobado";
  const puedeRevertir=aprobado&&rol()==="owner";
  const esc=escaneoDe(r.id);
  const puedeAnalizar=!esc&&(pend||aprobado)&&RUTA_COMPROBANTE.test(String(r.comprobante_path||""));
  const lecturaTxt=r.editado_manual?`✍️ El residente corrigió datos a mano (${dif.join(" · ")||"revisar"}). Compáralos con el comprobante.`
   :r.motivo_revision==="cuenta"?"⚠️ "+MOTIVO_REVISION.cuenta
   :MOTIVO_REVISION[r.motivo_revision]?(r.motivo_revision==="sin_escaneo"?"📱 ":"🔎 ")+MOTIVO_REVISION[r.motivo_revision]
   :d.fuente==="servidor"?"🤖 Verificado por el escáner del servidor."
   :"🤖 Datos leídos automáticamente del comprobante.";
  return `<div class="rp-item rp-${h(r.estado)}" id="rp-${h(r.id)}">
   <div class="rp-fila"><b>Casa ${h(numeroCasa(r.casa_id))} · ${pesos(r.monto)}</b><span class="badge">${h(estadoTexto(r))}</span></div>
   <div class="rp-grid">
    <div><span class="muted">Residente</span><br>${h(nombreResidente(r.residente_id))}</div>
    <div><span class="muted">Folio</span><br><b>${h(r.folio)}</b></div>
    <div><span class="muted">Cuenta</span><br>${h(r.metodo_nombre)} ••••${h(r.terminacion)} ${coincide?"✅":"⚠️"}</div>
    <div><span class="muted">Fecha del pago</span><br>${h(fecha(r.fecha_pago))}</div>
   </div>
   ${aprobado&&r.aplicacion?`<div class="rp-aplicacion">${textoAplicacion(r.aplicacion)}</div>`:""}
   ${r.rechazo_auto?"":`<div class="rp-lectura">${lecturaTxt}</div>`}
   <div id="rpe-${h(r.id)}">${esc?panelAdmin(esc,r):""}</div>
   ${r.estado==="rechazado"&&r.motivo_rechazo?`<div class="rp-motivo">Motivo: ${h(r.motivo_rechazo)}</div>`:""}
   <div class="muted">Enviado ${h(fechaHora(r.created_at))}${r.revisado_el&&!pend?` · ${r.aprobado_auto||r.rechazo_auto?"resuelto":"revisado"} ${h(fechaHora(r.revisado_el))}`:""}${r.revertido_el?` · revertido ${h(fechaHora(r.revertido_el))}`:""}</div>
   <div class="rp-vista" id="rpv-${h(r.id)}"></div>
   <div class="actions" style="margin-top:10px">
    <button type="button" class="mini" onclick="reportePagoVer('${h(r.id)}')">📄 Ver comprobante</button>
    ${puedeAnalizar?`<button type="button" class="mini" onclick="reportePagoAnalizar('${h(r.id)}')">🤖 Analizar con IA</button>`:""}
    ${pend?`<button type="button" class="mini primary" onclick="reportePagoResolver('${h(r.id)}',true)">✅ Aprobar y registrar pago</button>
    <button type="button" class="mini danger" onclick="reportePagoResolver('${h(r.id)}',false)">❌ Rechazar</button>`:""}
    ${puedeRevertir?`<button type="button" class="mini danger" onclick="reportePagoResolver('${h(r.id)}',false)">↩️ Rechazar y revertir pago</button>`:""}
   </div>
   ${aprobado&&!puedeRevertir?'<div class="muted rp-nota">Si el dinero no llegó, pide a Sistema Admin que lo rechace (revierte el pago).</div>':""}
   </div>`;
 }
 function pintarAdmin(){
  if(!esAdmin()||!$("reportesPagoAdmin"))return;
  const pend=reportes.filter(r=>r.estado==="pendiente");
  const aprob=reportes.filter(r=>r.estado==="aprobado").slice(0,60);
  const resto=reportes.filter(r=>!["pendiente","aprobado"].includes(r.estado)).slice(0,60);
  $("reportesPagoAdmin").innerHTML=pend.length?pend.map(tarjetaAdmin).join(""):'<p class="muted">No hay pagos por revisar. Los que el escáner verifica sin cambios se aprueban solos.</p>';
  $("reportesPagoAprobados").innerHTML=aprob.length?aprob.map(tarjetaAdmin).join(""):'<p class="muted">Sin pagos aprobados.</p>';
  $("reportesPagoAprobadosN").textContent=aprob.length?`(${aprob.length})`:"";
  $("reportesPagoHistorial").innerHTML=resto.length?resto.map(tarjetaAdmin).join(""):'<p class="muted">Sin reportes rechazados o cancelados.</p>';
  $("reportesPagoHistorialN").textContent=resto.length?`(${resto.length})`:"";
  const sinTerm=lista("metodosPago").filter(m=>m.activo!==false&&!(m.terminaciones||[]).length).length;
  const ok=metodosConTerminacion().length;
  const sinClabe=metodosConTerminacion().filter(m=>String(m.numero_cuenta||"").replace(/\D/g,"").length!==18).length;
  $("reportesPagoAviso").innerHTML=(!ok?'⚠️ Para que los residentes puedan reportar pagos, registra la terminación de tu tarjeta o cuenta en <b>💵 Métodos de pago</b>.'
   :sinTerm?`ℹ️ ${sinTerm} método(s) de pago activos no tienen terminación registrada y no aparecen para reportar.`:"")
   +(ok&&sinClabe?`${sinTerm?"<br>":""}💡 Escribe la CLABE completa (18 dígitos) en el número de cuenta de ${sinClabe} método(s): el escáner la compara dígito por dígito con la del comprobante.`:"");
  pintarRepetidos();
  window.cuotasSeccionesContador?.("reportados",pend.length);
 }
 // Intentos de usar un comprobante que ya se usó (el residente no pudo enviarlos).
 function pintarRepetidos(){
  const box=$("reportesPagoRepetidos");if(!box)return;
  const desde=Date.now()-30*86400000;
  const rep=escaneos.filter(e=>e.duplicado_de&&!e.reporte_id&&new Date(e.creado_at).getTime()>=desde);
  if($("reportesPagoRepetidosN"))$("reportesPagoRepetidosN").textContent=rep.length?`(${rep.length})`:"";
  box.innerHTML=rep.length?rep.map(e=>{
   const o=escaneos.find(x=>x.id===e.duplicado_de);
   return `<div class="rp-item rp-rechazado"><div class="rp-fila"><b>Casa ${h(numeroCasa(e.casa_id))} · ${e.monto!=null?pesos(e.monto):"—"}</b><span class="badge">🚫 Repetido</span></div>
    <div class="muted">Clave ${h(e.clave_rastreo||e.folio_operacion||"—")} · operación ${h(cuandoEsc(e)||"—")} · intento ${h(fechaHora(e.creado_at))}${o?` · ya lo había usado la casa ${h(numeroCasa(o.casa_id))}`:""}</div></div>`;
  }).join(""):'<p class="muted">Sin intentos en los últimos 30 días.</p>';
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
 window.reportePagoAnalizar=async id=>{
  const box=$("rpe-"+id);
  if(box)box.innerHTML='<div class="muted">🤖 Analizando con IA… (unos segundos)</div>';
  try{await escanear({reporte_id:id});await cargar();}
  catch(e){if(box)box.innerHTML=`<div class="rp-motivo">❌ ${h(e?.message||e)}</div>`;}
 };
 window.reportePagoResolver=async(id,aprobar)=>{
  const r=reportes.find(x=>x.id===id);if(!r)return;
  let motivo=null;
  if(aprobar){
   if(!confirm(`¿Aprobar el pago de ${pesos(r.monto)} (folio ${r.folio}) de la casa ${numeroCasa(r.casa_id)}?\n\nVerifica en tu banco que el dinero llegó. Se pagará la deuda y el excedente adelantará mensualidades.`))return;
  }else{
   const revertir=r.estado==="aprobado";
   motivo=prompt(revertir
    ?"Rechazar y REVERTIR este pago ya registrado: se eliminan sus pagos, las mensualidades adelantadas y se restaura \"cubierto hasta\".\n\nMotivo (el residente lo verá):"
    :"Motivo del rechazo (el residente lo verá):","No se encontró el depósito en la cuenta");
   if(motivo===null)return;
   if(motivo.trim().length<3)return alert("Escribe el motivo del rechazo.");
  }
  const {error}=await sb.rpc("resolver_reporte_pago",{p_id:id,p_aprobar:aprobar,p_motivo:motivo});
  if(error)return alert("❌ "+error.message);
  if((aprobar||r.estado==="aprobado")&&typeof loadAll==="function")await loadAll();
  await cargar();
 };

 // ---------------- Probar el lector (Administración) ----------------
 // Analiza un comprobante como si lo subiera un residente, sin guardar nada (escanear-comprobante, prueba).
 let probando=false;
 const leerBase64=blob=>new Promise((ok,mal)=>{const r=new FileReader();
  r.onload=()=>ok(String(r.result).replace(/^data:[^,]*,/,""));r.onerror=()=>mal(new Error("No se pudo leer el archivo."));r.readAsDataURL(blob);});
 const VEREDICTO={
  auto:["✅ Se aprobaría solo","Si un residente sube este comprobante y no cambia ningún dato, el pago se aprueba automáticamente."],
  revisar:["🔎 Quedaría por revisar","El pago llegaría a “Por revisar” para que lo apruebes o lo rechaces."],
  rechazar:["🚫 Se rechazaría solo","Este comprobante ya se usó en otro pago."]};
 const TIPO_OP={spei:"SPEI",mismo_banco:"Mismo banco",deposito:"Depósito",tarjeta:"Tarjeta",codi_dimo:"CoDi / DiMo",otro:"Otro",desconocido:"No identificado"};
 const ESTADO_OP={liquidada:"Liquidada",en_proceso:"En proceso",programada:"Programada",rechazada:"Rechazada",devuelta:"Devuelta",desconocido:"No indicado"};
 const CAMPO_TXT={monto:"monto",moneda:"moneda",fecha_hora:"fecha y hora",banco_emisor:"banco emisor",banco_receptor:"banco receptor",
  cuenta_destino_clabe:"CLABE destino",cuenta_destino_terminacion:"terminación de la cuenta",nombre_beneficiario:"beneficiario",
  clave_rastreo:"clave de rastreo",numero_referencia:"referencia",folio_operacion:"folio de operación",concepto:"concepto"};
 const metodosActivos=()=>lista("metodosPago").filter(m=>m&&m.activo!==false);
 function pintarPruebaCuentas(){
  const el=$("rpPruebaCuentasTxt");if(!el)return;
  const n=metodosActivos().length;
  el.textContent=n?`Si lo dejas vacío, se compara con ${n===1?"la cuenta registrada":`las ${n} cuentas registradas`} en Métodos de pago.`
   :"Aún no hay métodos de pago registrados: escribe aquí tu CLABE para probar la comparación de la cuenta destino.";
 }
 function resultadoPrueba(d,nombre){
  const x=d.extraccion||{}, n=d.normalizado||{}, fo=d.forense||{};
  const [titulo,expl]=VEREDICTO[d.decision]||[d.decision,""];
  const val=v=>v==null||v===""?'<span class="rp-falta">no se leyó</span>':h(v);
  const term=n.cuenta_destino_terminacion||(n.cuenta_destino_clabe?String(n.cuenta_destino_clabe).slice(-4):"");
  const filas=[
   ["Tipo de operación",TIPO_OP[x.tipo_operacion]||x.tipo_operacion],["Estado",ESTADO_OP[x.estado_operacion]||x.estado_operacion],
   ["Monto",n.monto!=null?pesos(n.monto)+(n.moneda&&n.moneda!=="MXN"?" "+n.moneda:""):null],
   ["Fecha y hora",n.fecha_hora?fechaHora(n.fecha_hora):n.fecha_operacion?fecha(n.fecha_operacion):null],
   ["Banco emisor",n.banco_emisor],["Banco receptor",n.banco_receptor],
   ["Cuenta destino",n.cuenta_destino_clabe||(term?"••••"+term:null)],["Beneficiario",n.nombre_beneficiario],
   ["Clave de rastreo",n.clave_rastreo],["Referencia",n.numero_referencia],["Folio de operación",n.folio_operacion],["Concepto",n.concepto],
   ["Confianza de la IA",x.confianza!=null?Math.round(Number(x.confianza)*100)+"%":null]];
  const hs=Array.isArray(d.hallazgos)?d.hallazgos:[];
  const orden={error:0,aviso:1,ok:2};
  const hall=hs.length?`<ul class="rp-hallazgos">${[...hs].sort((a,b)=>(orden[a.nivel]??3)-(orden[b.nivel]??3)).map(y=>
   `<li class="rp-h-${h(y.nivel)}">${y.nivel==="error"?"❌":y.nivel==="aviso"?"⚠️":"✓"} ${h(y.mensaje)}</li>`).join("")}</ul>`:"";
  const dudosos=(x.campos_dudosos||[]).map(c=>CAMPO_TXT[c]||c);
  const alter=(x.senales_alteracion||[]).filter(Boolean);
  const m=d.metodo_pago_id===0?"la cuenta de prueba":metodosActivos().find(y=>String(y.id)===String(d.metodo_pago_id))?.nombre;
  const cuentaTxt=d.comparado_con==="cuenta_prueba"?"Se comparó con la cuenta de prueba que escribiste."
   :d.cuentas?`Se comparó con ${d.cuentas===1?"la cuenta registrada":`las ${d.cuentas} cuentas registradas`}.`
   :"No hay cuentas registradas: la cuenta destino no se pudo comparar.";
  const pdf=fo.pdf;
  const archivoTxt=[fo.tipo?({"image/jpeg":"Imagen JPG","image/png":"Imagen PNG","image/webp":"Imagen WEBP","application/pdf":"PDF"})[fo.tipo]||fo.tipo:"Tipo no reconocido",
   fo.bytes?Math.max(1,Math.round(fo.bytes/1024))+" KB":"",fo.editor?"editado con "+fo.editor:"",
   pdf?.productor?"generado por "+pdf.productor:"",pdf&&pdf.actualizaciones>0?`${pdf.actualizaciones} guardado(s) encima`:"",
   pdf?.texto_agregado?"con texto agregado":""].filter(Boolean).join(" · ");
  const cep=n.clave_rastreo&&x.tipo_operacion!=="mismo_banco"?`<div class="rp-cep"><a href="${CEP}" target="_blank" rel="noopener">🏦 Verificar en Banxico (CEP)</a>
   <span class="muted">Datos para el formulario: fecha ${h(n.fecha_operacion||"—")} · clave de rastreo ${h(n.clave_rastreo)} · emisor ${h(n.banco_emisor||"—")} · receptor ${h(n.banco_receptor||"—")} · cuenta ${h(n.cuenta_destino_clabe||(term?"••••"+term:"—"))} · monto ${h(n.monto!=null?Number(n.monto).toFixed(2):"—")}</span></div>`:"";
  return `<div class="rp-escaner rp-esc-${h(d.decision)} rp-riesgo-${h(d.riesgo)}">
   <div class="rp-fila"><span class="rp-veredicto">${h(titulo)}</span><span class="badge">riesgo ${h(d.riesgo)}</span></div>
   <div class="muted">${h(expl)}${x.es_comprobante===false?" La IA no lo reconoció como un comprobante de pago.":""}</div>
   <div class="rp-prueba-sec">📄 Lo que leyó de “${h(nombre)}”</div>
   <div class="rp-grid">${filas.map(([k,v])=>`<div><span class="muted">${h(k)}</span><br>${val(v)}</div>`).join("")}</div>
   ${dudosos.length?`<div class="rp-h-aviso">⚠️ Dudas al leer: ${h(dudosos.join(", "))}.</div>`:""}
   ${alter.length?`<div class="rp-h-aviso">⚠️ Señales de edición que vio la IA: ${h(alter.join("; "))}</div>`:""}
   <div class="rp-prueba-sec">🛡️ Validaciones</div>
   ${hall||'<p class="muted">Sin validaciones.</p>'}
   <div class="muted">🏦 ${h(cuentaTxt)}${m?` Coincide con ${h(m)}.`:""}</div>
   <div class="muted">🗂️ Archivo: ${h(archivoTxt)}</div>
   ${cep}
   <details style="margin-top:8px"><summary>Ver detalle técnico</summary>
    <div class="muted">Modelo ${h(d.modelo||"—")} · ${h(((Number(d.ms)||0)/1000).toFixed(1))} s · ${h(d.tokens??"—")} tokens · SHA-256 ${h(String(d.sha256||"").slice(0,16))}…</div>
    <pre class="rp-json">${h(JSON.stringify(x,null,2))}</pre>
   </details>
   <div class="muted" style="margin-top:6px">🧪 Prueba: no se guardó nada ni se registró ningún pago.</div>
  </div>`;
 }
 async function probarLector(){
  if(probando)return;
  const out=$("rpPruebaResultado"),btn=$("rpPruebaBtn"),f=$("rpPruebaArchivo")?.files?.[0];
  const error=m=>{if(out)out.innerHTML=`<div class="rp-motivo">❌ ${h(m)}</div>`;};
  if(!f)return error("Elige un comprobante (foto, captura o PDF).");
  const pdf=f.type==="application/pdf"||/\.pdf$/i.test(f.name);
  if(!pdf&&!/^image\//.test(f.type||""))return error("Sube una imagen JPG, PNG o WEBP, o un PDF.");
  if(f.size>MAX_BYTES)return error("El comprobante debe pesar menos de 10 MB.");
  const clabe=String($("rpPruebaClabe")?.value||"").replace(/\D/g,""), term=String($("rpPruebaTerm")?.value||"").replace(/\D/g,"");
  if(clabe&&clabe.length!==18)return error("La CLABE debe tener 18 dígitos.");
  if(!clabe&&term&&term.length!==4)return error("La terminación debe tener 4 dígitos.");
  const cuenta=clabe||term?{clabe,terminacion:term,beneficiario:$("rpPruebaTitular")?.value||"",banco:$("rpPruebaBanco")?.value||""}:null;
  probando=true;if(btn)btn.disabled=true;
  if(out)out.innerHTML='<div class="muted">🤖 Analizando con IA… (unos segundos)</div>';
  try{
   // Igual que con los residentes: las fotos se recomprimen antes de enviarse.
   let blob=f,tipo=pdf?"application/pdf":f.type;
   if(!pdf&&typeof window.comprobanteComprimir==="function"){
    const c=await window.comprobanteComprimir(f).catch(()=>null);
    if(c){blob=c;tipo=c.type||"image/jpeg";}
   }
   const d=await escanear({prueba:true,archivo_base64:await leerBase64(blob),tipo,...(cuenta?{cuenta}:{})});
   if(out)out.innerHTML=resultadoPrueba(d,f.name);
  }catch(e){error(e?.message||e);}
  finally{probando=false;if(btn)btn.disabled=false;}
 }
 window.reportePagoProbar=probarLector;

 function pintar(){pintarResidente();pintarAdmin();pintarPruebaCuentas();}

 window.reportePagoCargar=cargar;
 window.reportePagoPintar=pintar;
 window.reportePagoEstado=()=>({reportes,archivo,lectura,resumen,escaneos});
 window.reportePagoPlan=plan;

 function iniciar(){
  $("rpArchivo")?.addEventListener("change",()=>elegirArchivo());
  $("rpEnviar")?.addEventListener("click",enviar);
  $("rpPruebaBtn")?.addEventListener("click",probarLector);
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
