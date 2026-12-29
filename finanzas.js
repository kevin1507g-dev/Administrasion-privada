// 💹 Finanzas (solo Sistema Admin).
// Resumen: ingresos, egresos, balance y por cobrar, desglosados por categoría, método, mes y casa.
// Movimientos: todo el dinero (+ pagos, − gastos, ± ajustes) con corrección del monto (queda auditada).
// Descargas: PDF y Excel del periodo con marca de agua, sello oficial y folio verificable (documentos-oficiales.js).
// Ajustes: entradas/salidas manuales con motivo, anulación e historial de cambios.
// Financiar: controles o servicios en parcialidades; crea cuotas normales en la casa del residente.
(()=>{
 "use strict";
 const $=id=>document.getElementById(id);
 const h=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const pesos=n=>new Intl.NumberFormat("es-MX",{style:"currency",currency:"MXN"}).format(Number(n||0));
 const fecha=s=>{if(!s)return "—";const d=new Date(String(s).slice(0,10)+"T12:00:00");return isNaN(d)?"—":d.toLocaleDateString("es-MX",{day:"numeric",month:"short",year:"numeric"});};
 const mesTxt=k=>{const d=new Date(k+"-15T12:00:00");return d.toLocaleDateString("es-MX",{month:"short",year:"numeric"});};
 const iso=d=>d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");
 const esOwner=()=>typeof profile!=="undefined"&&profile?.rol==="owner";
 const TIPOS_FIN={control:"🎛️ Control",servicio:"🛠️ Servicio",otro:"📦 Otro"};
 const SUGERENCIA={control:"Control de portón",servicio:"Servicio",otro:""};

 let datos=null,tab="resumen",periodo="mes",cargando=false,editando=null,filtro={tipo:"todos",q:""};

 // ---------- Cálculos puros (probados en tests/finanzas.test.mjs) ----------
 function rango(p,desde,hasta,hoy=new Date()){
  const y=hoy.getFullYear(),m=hoy.getMonth();
  if(p==="mes")return [iso(new Date(y,m,1)),iso(new Date(y,m+1,0))];
  if(p==="anterior")return [iso(new Date(y,m-1,1)),iso(new Date(y,m,0))];
  if(p==="anio")return [y+"-01-01",y+"-12-31"];
  if(p==="rango")return [desde||null,hasta||null];
  return [null,null];
 }
 function totales(movs){
  const t={ingresos:0,egresos:0,ajustesMas:0,ajustesMenos:0};
  for(const m of movs){
   const v=Number(m.monto||0);
   if(m.origen==="ajuste"){if(m.tipo==="ingreso")t.ajustesMas+=v;else t.ajustesMenos+=v;}
   else if(m.tipo==="ingreso")t.ingresos+=v;else t.egresos+=v;
  }
  const r=x=>Math.round(x*100)/100;
  return {ingresos:r(t.ingresos),egresos:r(t.egresos),ajustes:r(t.ajustesMas-t.ajustesMenos),
   balance:r(t.ingresos+t.ajustesMas-t.egresos-t.ajustesMenos)};
 }
 function agrupar(movs,clave,tipo){
  const g=new Map();
  for(const m of movs){
   if(tipo&&m.tipo!==tipo)continue;
   const k=clave(m)||"—";g.set(k,(g.get(k)||0)+Number(m.monto||0));
  }
  return [...g.entries()].map(([k,v])=>({k,v:Math.round(v*100)/100})).sort((a,b)=>b.v-a.v);
 }
 function porMes(movs){
  const g=new Map();
  for(const m of movs){
   const k=String(m.fecha).slice(0,7);
   const x=g.get(k)||{ingresos:0,egresos:0};
   if(m.tipo==="ingreso")x.ingresos+=Number(m.monto);else x.egresos+=Number(m.monto);
   g.set(k,x);
  }
  return [...g.entries()].sort((a,b)=>b[0].localeCompare(a[0]))
   .map(([k,x])=>({mes:k,ingresos:Math.round(x.ingresos*100)/100,egresos:Math.round(x.egresos*100)/100,balance:Math.round((x.ingresos-x.egresos)*100)/100}));
 }
 // Igual que en el servidor: parcialidades iguales, la última absorbe los centavos.
 function plan(total,enganche,n,frecuencia,primer){
  total=Number(total);enganche=Number(enganche||0);n=Math.floor(Number(n));
  if(!(total>0)||enganche<0||enganche>=total||!(n>=1&&n<=48)||!primer)return null;
  const resto=Math.round((total-enganche)*100)/100;
  const parte=Math.floor(resto/n*100)/100;
  const p=new Date(primer+"T12:00:00");
  const out=[];
  for(let i=1;i<=n;i++){
   let d;
   if(frecuencia==="mensual"){
    d=new Date(p.getFullYear(),p.getMonth()+i-1,1,12);
    const ultimo=new Date(d.getFullYear(),d.getMonth()+1,0).getDate();
    d.setDate(Math.min(p.getDate(),ultimo));
   }else d=new Date(p.getTime()+(frecuencia==="quincenal"?15:7)*(i-1)*86400000);
   out.push({n:i,monto:i===n?Math.round((resto-parte*(n-1))*100)/100:parte,fecha:iso(d)});
  }
  return {enganche,parte,pagos:out};
 }

 // ---------- Datos ----------
 async function cargar(){
  if(!esOwner()||cargando)return;
  const root=$("finanzasRoot");if(!root)return;
  cargando=true;
  if(!datos)root.innerHTML='<p class="muted">Cargando finanzas…</p>';
  try{
   const [d,hh]=rango(periodo,$("finDesde")?.value,$("finHasta")?.value);
   const {data,error}=await sb.rpc("finanzas_resumen",{p_desde:d,p_hasta:hh});
   if(error)throw error;
   datos=data;
  }catch(e){
   root.innerHTML=`<p class="muted">No se pudieron cargar las finanzas: ${h(e?.message||e)}</p>`;return;
  }finally{cargando=false;}
  pintar();
 }
 async function rpc(nombre,args,ok){
  const {data,error}=await sb.rpc(nombre,args);
  if(error){alert("No se pudo guardar: "+(error.message||error));return null;}
  if(ok)aviso(ok);
  await cargar();
  return data;
 }
 function aviso(t){const el=$("finAviso");if(el){el.textContent=t;el.hidden=false;clearTimeout(aviso.t);aviso.t=setTimeout(()=>el.hidden=true,5000);}}

 // ---------- Pantallas ----------
 function pintar(){
  const root=$("finanzasRoot");if(!root||!datos)return;
  const [d,hh]=rango(periodo,$("finDesde")?.value,$("finHasta")?.value);
  root.innerHTML=`
   <div class="fin-barra">
    <label>Periodo <select id="finPeriodo">
     <option value="mes">Este mes</option><option value="anterior">Mes anterior</option>
     <option value="anio">Este año</option><option value="todo">Todo</option><option value="rango">Elegir fechas</option></select></label>
    <span id="finRango" ${periodo==="rango"?"":"hidden"}><input type="date" id="finDesde" value="${h(d||"")}"> a <input type="date" id="finHasta" value="${h(hh||"")}"></span>
    <button type="button" class="mini" id="finActualizar">↻ Actualizar</button>
    <span class="fin-descargas"><button type="button" class="mini" id="finPdf">📄 Descargar PDF</button><button type="button" class="mini" id="finExcel">📊 Descargar Excel</button></span>
   </div>
   <div id="finAviso" class="fin-aviso" hidden></div>
   <div class="fin-tabs" role="tablist">
    ${[["resumen","📊 Resumen"],["movimientos","💸 Movimientos"],["ajustes","✏️ Ajustes"],["financiar","🤝 Financiar"]]
     .map(([k,t])=>`<button type="button" role="tab" data-fin-tab="${k}" aria-selected="${tab===k}" class="${tab===k?"fin-sel":""}">${t}</button>`).join("")}
   </div>
   <div id="finContenido"></div>`;
  $("finPeriodo").value=periodo;
  $("finPeriodo").onchange=e=>{periodo=e.target.value;if(periodo==="rango"){$("finRango").hidden=false;return;}cargar();};
  $("finActualizar").onclick=()=>cargar();
  $("finPdf").onclick=e=>descargar("pdf",e.currentTarget);
  $("finExcel").onclick=e=>descargar("excel",e.currentTarget);
  ["finDesde","finHasta"].forEach(id=>$(id).onchange=()=>{if(periodo==="rango"&&$("finDesde").value&&$("finHasta").value)cargar();});
  root.querySelectorAll("[data-fin-tab]").forEach(b=>b.onclick=()=>{tab=b.dataset.finTab;editando=null;pintar();});
  ({resumen:pintarResumen,movimientos:pintarMovimientos,ajustes:pintarAjustes,financiar:pintarFinanciar})[tab]();
 }
 const tabla=(titulo,filas,col="Monto",signo="")=>`<div class="fin-card"><h4>${titulo}</h4>${filas.length?`<table class="fin-tabla"><tbody>
   ${filas.map(f=>`<tr><td>${h(f.k)}</td><td class="fin-num">${signo}${pesos(f.v)}</td></tr>`).join("")}</tbody></table>`:'<p class="muted">Sin movimientos.</p>'}</div>`;

 function pintarResumen(){
  const movs=datos.movimientos||[],t=totales(movs),pc=datos.por_cobrar||{};
  const ingresos=movs.filter(m=>m.origen!=="ajuste");
  $("finContenido").innerHTML=`
   <div class="fin-kpis">
    <div class="fin-kpi fin-mas"><span>Ingresos</span><b>${pesos(t.ingresos)}</b></div>
    <div class="fin-kpi fin-menos"><span>Egresos</span><b>${pesos(t.egresos)}</b></div>
    <div class="fin-kpi"><span>Ajustes</span><b>${t.ajustes>=0?"+":""}${pesos(t.ajustes)}</b></div>
    <div class="fin-kpi ${t.balance>=0?"fin-mas":"fin-menos"}"><span>Balance del periodo</span><b>${pesos(t.balance)}</b></div>
    <div class="fin-kpi"><span>Por cobrar</span><b>${pesos(pc.total)}</b><small>Vencido ${pesos(pc.vencido)}</small></div>
   </div>
   <div class="fin-grid">
    ${tabla("💰 Ingresos por tipo",agrupar(ingresos,m=>m.categoria,"ingreso"),"","+")}
    ${tabla("🧾 Egresos por categoría",agrupar(ingresos,m=>m.categoria,"egreso"),"","−")}
    ${tabla("🏦 Ingresos por método",agrupar(ingresos,m=>m.metodo||"Sin método","ingreso"),"","+")}
    <div class="fin-card"><h4>📅 Por mes</h4>${porMes(movs).length?`<table class="fin-tabla"><thead><tr><th>Mes</th><th>Entra</th><th>Sale</th><th>Balance</th></tr></thead><tbody>
     ${porMes(movs).map(x=>`<tr><td>${h(mesTxt(x.mes))}</td><td class="fin-num fin-mas">${pesos(x.ingresos)}</td><td class="fin-num fin-menos">${pesos(x.egresos)}</td><td class="fin-num"><b>${pesos(x.balance)}</b></td></tr>`).join("")}
     </tbody></table>`:'<p class="muted">Sin movimientos.</p>'}</div>
    <div class="fin-card"><h4>⏳ Por cobrar</h4><table class="fin-tabla"><tbody>
     <tr><td>Mensualidades</td><td class="fin-num">${pesos(pc.mensualidades)}</td></tr>
     <tr><td>Financiamientos</td><td class="fin-num">${pesos(pc.financiamientos)}</td></tr>
     <tr><td>Otras cuotas</td><td class="fin-num">${pesos(Number(pc.total||0)-Number(pc.mensualidades||0)-Number(pc.financiamientos||0))}</td></tr>
     <tr><td><b>Total</b></td><td class="fin-num"><b>${pesos(pc.total)}</b></td></tr></tbody></table></div>
    <div class="fin-card"><h4>🏠 Casas con saldo</h4>${(pc.casas||[]).length?`<table class="fin-tabla"><thead><tr><th>Casa</th><th>Saldo</th><th>Vencido</th></tr></thead><tbody>
     ${pc.casas.slice(0,30).map(c=>`<tr><td>Casa ${h(c.casa)}</td><td class="fin-num">${pesos(c.saldo)}</td><td class="fin-num fin-menos">${c.vencido?pesos(c.vencido):"—"}</td></tr>`).join("")}
     </tbody></table>`:'<p class="muted">Ninguna casa debe. 🎉</p>'}</div>
   </div>`;
 }

 function filtrar(movs){
  const q=filtro.q.trim().toLowerCase();
  return movs.filter(m=>(filtro.tipo==="todos"||(filtro.tipo==="ajuste"?m.origen==="ajuste":m.tipo===filtro.tipo&&m.origen!=="ajuste"))
   &&(!q||[m.concepto,m.categoria,m.metodo,m.referencia,m.casa&&"casa "+m.casa].join(" ").toLowerCase().includes(q)));
 }
 function pintarMovimientos(){
  const lista=filtrar(datos.movimientos||[]);
  $("finContenido").innerHTML=`
   <div class="fin-barra">
    <select id="finTipo"><option value="todos">Todos</option><option value="ingreso">➕ Ingresos (pagos)</option><option value="egreso">➖ Egresos (gastos)</option><option value="ajuste">✏️ Ajustes</option></select>
    <input id="finBuscar" type="search" placeholder="Buscar concepto, casa, referencia…" value="${h(filtro.q)}">
   </div>
   <p class="muted">${lista.length} movimiento${lista.length===1?"":"s"} · Entra ${pesos(lista.filter(m=>m.tipo==="ingreso").reduce((s,m)=>s+Number(m.monto),0))} · Sale ${pesos(lista.filter(m=>m.tipo==="egreso").reduce((s,m)=>s+Number(m.monto),0))}</p>
   <div class="fin-movs">${lista.length?lista.map(m=>{
    const clave=m.origen+":"+m.origen_id;
    const icono=m.origen==="pago"?"💰":m.origen==="gasto"?"🧾":"✏️";
    return `<div class="fin-mov ${m.tipo==="ingreso"?"fin-mov-mas":"fin-mov-menos"}">
     <div class="fin-mov-info"><b>${icono} ${h(m.concepto)}</b>
      <small>${h(fecha(m.fecha))} · ${h(m.categoria)}${m.casa?" · Casa "+h(m.casa):""}${m.metodo?" · "+h(m.metodo):""}${m.referencia?" · Ref. "+h(m.referencia):""}</small></div>
     <div class="fin-mov-monto">${m.tipo==="ingreso"?"+":"−"}${pesos(m.monto)}</div>
     <button type="button" class="mini" data-fin-editar="${h(clave)}">✏️ Ajustar</button>
     ${editando===clave?`<div class="fin-editar">
      <label>Monto correcto <input type="number" id="finNuevoMonto" min="0.01" step="0.01" value="${h(m.monto)}"></label>
      <label>Motivo <input id="finMotivo" maxlength="300" placeholder="Ej. se capturó mal el monto"></label>
      <button type="button" class="primary mini" data-fin-guardar="${h(clave)}">Guardar corrección</button>
      <button type="button" class="mini" data-fin-cancelar>Cancelar</button>
      ${m.origen==="pago"?'<small class="muted">Al corregir un pago se recalcula el saldo de su cuota.</small>':""}</div>`:""}
    </div>`;}).join(""):'<p class="muted">No hay movimientos en este periodo.</p>'}</div>`;
  $("finTipo").value=filtro.tipo;
  $("finTipo").onchange=e=>{filtro.tipo=e.target.value;pintarMovimientos();};
  $("finBuscar").oninput=e=>{filtro.q=e.target.value;clearTimeout(pintarMovimientos.t);pintarMovimientos.t=setTimeout(()=>{pintarMovimientos();const b=$("finBuscar");b.focus();b.setSelectionRange(b.value.length,b.value.length);},250);};
  document.querySelectorAll("[data-fin-editar]").forEach(b=>b.onclick=()=>{editando=editando===b.dataset.finEditar?null:b.dataset.finEditar;pintarMovimientos();$("finNuevoMonto")?.focus();});
  document.querySelector("[data-fin-cancelar]")?.addEventListener("click",()=>{editando=null;pintarMovimientos();});
  document.querySelector("[data-fin-guardar]")?.addEventListener("click",async e=>{
   const [origen,...resto]=e.target.dataset.finGuardar.split(":");const id=resto.join(":");
   const monto=Number($("finNuevoMonto").value),motivo=$("finMotivo").value.trim();
   if(!(monto>0)){alert("Escribe un monto mayor a cero.");return;}
   if(motivo.length<3){alert("Escribe el motivo de la corrección.");return;}
   e.target.disabled=true;
   const r=await rpc("finanzas_corregir",{p_origen:origen,p_id:id,p_monto:monto,p_motivo:motivo},"✅ Corrección guardada");
   if(r){editando=null;if(origen==="pago")window.loadAll?.().catch?.(()=>{});}
   else e.target.disabled=false;
  });
 }
 // ---------- Descarga oficial (PDF y Excel con marca de agua, sello y folio verificable) ----------
 const ORIGEN={pago:"Pago",gasto:"Gasto",ajuste:"Ajuste"};
 function periodoTexto(d,hh){
  const f=x=>x?new Date(x+"T12:00:00").toLocaleDateString("es-MX",{day:"2-digit",month:"short",year:"numeric"}):"";
  if(!d&&!hh)return "Todo el historial";
  return (d?f(d):"Inicio")+" – "+(hh?f(hh):"Hoy");
 }
 // Todo lo que va en el documento, ya calculado (la huella del sello se saca de esto).
 function reporte(){
  const movs=datos.movimientos||[],t=totales(movs),pc=datos.por_cobrar||{};
  const [d,hh]=rango(periodo,$("finDesde")?.value,$("finHasta")?.value);
  const reales=movs.filter(m=>m.origen!=="ajuste");
  return {periodo:periodoTexto(d,hh),desde:d,hasta:hh,totales:t,
   por_cobrar:{total:Number(pc.total||0),vencido:Number(pc.vencido||0),mensualidades:Number(pc.mensualidades||0),financiamientos:Number(pc.financiamientos||0),
    otras:Math.round((Number(pc.total||0)-Number(pc.mensualidades||0)-Number(pc.financiamientos||0))*100)/100},
   casas:(pc.casas||[]).map(c=>({casa:String(c.casa),saldo:Number(c.saldo||0),vencido:Number(c.vencido||0)})),
   ingresosTipo:agrupar(reales,m=>m.categoria,"ingreso"),egresosCategoria:agrupar(reales,m=>m.categoria,"egreso"),
   ingresosMetodo:agrupar(reales,m=>m.metodo||"Sin método","ingreso"),meses:porMes(movs),
   movimientos:movs.map(m=>({fecha:String(m.fecha||"").slice(0,10),tipo:m.tipo,origen:m.origen,concepto:m.concepto||"",categoria:m.categoria||"",
    casa:m.casa?String(m.casa):"",metodo:m.metodo||"",referencia:m.referencia||"",monto:Number(m.monto||0)})),
   financiamientos:(datos.financiamientos||[]).map(f=>({folio:"F"+f.folio,casa:String(f.casa),concepto:f.concepto||"",estado:f.estado,total:Number(f.monto_total||0),pagado:Number(f.pagado||0),cargado:Number(f.cargado||0)}))};
 }
 async function descargar(formato,boton){
  if(!esOwner()||!datos)return;
  const D=window.DocOficial;
  if(!D){alert("No se cargó el generador de documentos. Actualiza la página.");return;}
  const txt=boton.textContent;boton.disabled=true;boton.textContent="⏳ Preparando…";
  try{
   const r=reporte(),titulo="Reporte de finanzas";
   const e=await D.emitir({tipo:"finanzas",titulo:titulo+" · "+r.periodo,contenido:r,
    resumen:{"Periodo":r.periodo,"Ingresos":pesos(r.totales.ingresos),"Egresos":pesos(r.totales.egresos),"Balance":pesos(r.totales.balance),
     "Por cobrar":pesos(r.por_cobrar.total),"Movimientos":r.movimientos.length,"Formato":formato==="pdf"?"PDF":"Excel"}});
   const archivo="Finanzas_Beteles_"+(r.desde||"inicio")+"_"+(r.hasta||iso(new Date()))+"_"+e.folio;
   if(formato==="pdf")await finanzasPdf(D,r,e,archivo);else await finanzasExcel(D,r,e,archivo);
   aviso(e.registrado?`✅ Documento ${e.folio} descargado con sello verificable.`:"⚠️ Se descargó sin registro en línea: el folio no se podrá verificar.");
  }catch(err){alert("No se pudo generar el documento: "+(err?.message||err));}
  finally{boton.disabled=false;boton.textContent=txt;}
 }
 // En el PDF se usa el guion normal: la fuente estándar del PDF no tiene el signo "−".
 const signo=m=>m.tipo==="ingreso"?"+"+pesos(m.monto):"-"+pesos(m.monto);
 async function finanzasPdf(D,r,e,archivo){
  const p=await D.pdfReporte({titulo:"Reporte de finanzas",subtitulo:r.periodo}).iniciar();
  const t=r.totales;
  p.texto("Periodo: "+r.periodo+"   ·   Emitido: "+new Date(e.fecha).toLocaleString("es-MX",{dateStyle:"long",timeStyle:"short"}),{tam:8.6,color:[96,110,104]});p.y+=2;
  p.kpis([{t:"Ingresos",v:pesos(t.ingresos),color:[31,122,74]},{t:"Egresos",v:pesos(t.egresos),color:[180,35,24]},{t:"Ajustes",v:(t.ajustes>=0?"+":"")+pesos(t.ajustes),color:[96,110,104]},
   {t:"Balance",v:pesos(t.balance),color:t.balance>=0?[12,57,36]:[180,35,24]},{t:"Por cobrar",v:pesos(r.por_cobrar.total),color:[181,150,79],nota:"Vencido "+pesos(r.por_cobrar.vencido)}]);
  const dos=[{t:"Concepto",w:3},{t:"Monto",w:1.4,a:"r"}];
  p.seccion("Ingresos por tipo");p.tabla(dos,r.ingresosTipo.map(x=>[x.k,pesos(x.v)]),{total:r.ingresosTipo.length?["Total",pesos(r.ingresosTipo.reduce((s,x)=>s+x.v,0))]:null,vacio:"Sin ingresos en el periodo."});
  p.seccion("Egresos por categoría");p.tabla(dos,r.egresosCategoria.map(x=>[x.k,pesos(x.v)]),{total:r.egresosCategoria.length?["Total",pesos(r.egresosCategoria.reduce((s,x)=>s+x.v,0))]:null,vacio:"Sin egresos en el periodo."});
  p.seccion("Ingresos por método de pago");p.tabla(dos,r.ingresosMetodo.map(x=>[x.k,pesos(x.v)]),{vacio:"Sin ingresos en el periodo."});
  p.seccion("Balance por mes");p.tabla([{t:"Mes",w:2},{t:"Entra",w:1.4,a:"r"},{t:"Sale",w:1.4,a:"r"},{t:"Balance",w:1.4,a:"r"}],r.meses.map(x=>[mesTxt(x.mes),pesos(x.ingresos),pesos(x.egresos),pesos(x.balance)]),{vacio:"Sin movimientos."});
  p.seccion("Por cobrar");p.tabla(dos,[["Mensualidades",pesos(r.por_cobrar.mensualidades)],["Financiamientos",pesos(r.por_cobrar.financiamientos)],["Otras cuotas",pesos(r.por_cobrar.otras)],["Vencido",pesos(r.por_cobrar.vencido)]],{total:["Total por cobrar",pesos(r.por_cobrar.total)]});
  p.seccion("Casas con saldo");p.tabla([{t:"Casa",w:1.4},{t:"Saldo",w:1.4,a:"r"},{t:"Vencido",w:1.4,a:"r"}],r.casas.map(c=>["Casa "+c.casa,pesos(c.saldo),c.vencido?pesos(c.vencido):"—"]),{vacio:"Ninguna casa tiene saldo pendiente."});
  if(r.financiamientos.length){p.seccion("Financiamientos");p.tabla([{t:"Folio",w:.8},{t:"Casa",w:.8},{t:"Concepto",w:2.4},{t:"Estado",w:1},{t:"Total",w:1.2,a:"r"},{t:"Pagado",w:1.2,a:"r"}],
   r.financiamientos.map(f=>[f.folio,"Casa "+f.casa,f.concepto,f.estado,pesos(f.total),pesos(f.pagado)]));}
  p.seccion("Movimientos del periodo ("+r.movimientos.length+")");
  p.tabla([{t:"Fecha",w:1.1},{t:"Origen",w:.8},{t:"Concepto",w:2.6},{t:"Categoría",w:1.4},{t:"Casa",w:.7,a:"c"},{t:"Método / Ref.",w:1.7},{t:"Monto",w:1.3,a:"r"}],
   r.movimientos.map(m=>[fecha(m.fecha),ORIGEN[m.origen]||m.origen,m.concepto,m.categoria,m.casa||"—",[m.metodo,m.referencia&&"Ref. "+m.referencia].filter(Boolean).join(" · ")||"—",signo(m)]),
   {total:r.movimientos.length?["","","","","","Balance",pesos(t.balance)]:null,vacio:"No hay movimientos en este periodo."});
  p.cerrar(e,{firma:"Sistema Admin · Administración Residencial"}).save(archivo+".pdf");
 }
 async function finanzasExcel(D,r,e,archivo){
  const t=r.totales,m2=[{t:"Concepto",ancho:36},{t:"Monto",ancho:18,tipo:"moneda"}];
  await D.excel({archivo,titulo:"Reporte de finanzas",subtitulo:"Periodo: "+r.periodo,emision:e,hojas:[
   {nombre:"Resumen",columnas:[{t:"Indicador",ancho:34},{t:"Monto",ancho:20,tipo:"moneda"},{t:"",ancho:16},{t:"",ancho:16},{t:"",ancho:18}],
    datos:[["Ingresos",t.ingresos,"moneda"],["Egresos",t.egresos,"moneda"],["Ajustes",t.ajustes,"moneda"],["Balance del periodo",t.balance,"moneda"],
     ["Por cobrar",r.por_cobrar.total,"moneda"],["Vencido",r.por_cobrar.vencido,"moneda"],["Mensualidades por cobrar",r.por_cobrar.mensualidades,"moneda"],
     ["Financiamientos por cobrar",r.por_cobrar.financiamientos,"moneda"],["Otras cuotas por cobrar",r.por_cobrar.otras,"moneda"],["Movimientos",r.movimientos.length,"numero"],["Casas con saldo",r.casas.length,"numero"]]},
   {nombre:"Movimientos",columnas:[{t:"Fecha",ancho:13,tipo:"fecha"},{t:"Tipo",ancho:10},{t:"Origen",ancho:10},{t:"Concepto",ancho:34},{t:"Categoría",ancho:20},{t:"Casa",ancho:8},{t:"Método / Proveedor",ancho:22},{t:"Referencia",ancho:18},{t:"Monto",ancho:15,tipo:"moneda"}],
    filas:r.movimientos.map(m=>[m.fecha,m.tipo==="ingreso"?"Entrada":"Salida",ORIGEN[m.origen]||m.origen,m.concepto,m.categoria,m.casa||"",m.metodo,m.referencia,m.tipo==="ingreso"?m.monto:-m.monto]),total:true,vacio:"No hay movimientos en este periodo."},
   {nombre:"Por mes",columnas:[{t:"Mes",ancho:16},{t:"Entra",ancho:16,tipo:"moneda"},{t:"Sale",ancho:16,tipo:"moneda"},{t:"Balance",ancho:16,tipo:"moneda"}],filas:r.meses.map(x=>[mesTxt(x.mes),x.ingresos,x.egresos,x.balance]),total:true},
   {nombre:"Ingresos por tipo",columnas:m2,filas:r.ingresosTipo.map(x=>[x.k,x.v]),total:true},
   {nombre:"Egresos por categoría",columnas:m2,filas:r.egresosCategoria.map(x=>[x.k,x.v]),total:true},
   {nombre:"Ingresos por método",columnas:m2,filas:r.ingresosMetodo.map(x=>[x.k,x.v]),total:true},
   {nombre:"Casas con saldo",columnas:[{t:"Casa",ancho:12},{t:"Saldo",ancho:16,tipo:"moneda"},{t:"Vencido",ancho:16,tipo:"moneda"}],filas:r.casas.map(c=>["Casa "+c.casa,c.saldo,c.vencido]),total:true,vacio:"Ninguna casa tiene saldo pendiente."},
   {nombre:"Financiamientos",columnas:[{t:"Folio",ancho:10},{t:"Casa",ancho:10},{t:"Concepto",ancho:32},{t:"Estado",ancho:12},{t:"Total",ancho:15,tipo:"moneda"},{t:"Cargado",ancho:15,tipo:"moneda"},{t:"Pagado",ancho:15,tipo:"moneda"}],
    filas:r.financiamientos.map(f=>[f.folio,"Casa "+f.casa,f.concepto,f.estado,f.total,f.cargado,f.pagado]),total:true,vacio:"Aún no hay financiamientos."}
  ]});
 }

 function opcionesCasas(){return (datos.casas||[]).map(c=>`<option value="${h(c.id)}">Casa ${h(c.numero)}</option>`).join("");}
 function pintarAjustes(){
  const ajustes=(datos.movimientos||[]).filter(m=>m.origen==="ajuste");
  const acc={crear:"➕ Ajuste creado",anular:"🚫 Ajuste anulado",corregir:"✏️ Monto corregido",financiar:"🤝 Financiamiento",cancelar:"❌ Financiamiento cancelado"};
  const org={pago:"pago",gasto:"gasto",ajuste:"ajuste",financiamiento:"financiamiento"};
  $("finContenido").innerHTML=`
   <div class="fin-card"><h4>➕ Nuevo ajuste</h4>
    <p class="muted">Para dinero que entra o sale sin pago ni gasto registrado: sobrante o faltante de caja, comisiones bancarias, donativos, intereses…</p>
    <div class="fin-form">
     <label>Tipo <select id="ajTipo"><option value="ingreso">➕ Entrada de dinero</option><option value="egreso">➖ Salida de dinero</option></select></label>
     <label>Monto <input type="number" id="ajMonto" min="0.01" step="0.01" placeholder="0.00"></label>
     <label>Fecha <input type="date" id="ajFecha" value="${iso(new Date())}"></label>
     <label>Concepto <input id="ajConcepto" maxlength="160" placeholder="Ej. Comisión bancaria"></label>
     <label>Casa (opcional) <select id="ajCasa"><option value="">— Ninguna —</option>${opcionesCasas()}</select></label>
     <label class="fin-ancho">Motivo <input id="ajMotivo" maxlength="300" placeholder="¿Por qué se hace el ajuste?"></label>
    </div>
    <button type="button" class="primary" id="ajGuardar">Guardar ajuste</button>
   </div>
   <div class="fin-card"><h4>✏️ Ajustes del periodo</h4>${ajustes.length?ajustes.map(a=>`<div class="fin-mov ${a.tipo==="ingreso"?"fin-mov-mas":"fin-mov-menos"}">
     <div class="fin-mov-info"><b>${h(a.concepto)}</b><small>${h(fecha(a.fecha))}${a.casa?" · Casa "+h(a.casa):""} · Motivo: ${h(a.metodo)}</small></div>
     <div class="fin-mov-monto">${a.tipo==="ingreso"?"+":"−"}${pesos(a.monto)}</div>
     <button type="button" class="mini danger" data-fin-anular="${h(a.origen_id)}">Anular</button></div>`).join(""):'<p class="muted">Sin ajustes en este periodo.</p>'}</div>
   <div class="fin-card"><h4>📜 Historial de cambios</h4>${(datos.auditoria||[]).length?`<div class="fin-audit">${datos.auditoria.map(a=>{
     const antes=a.antes?.monto!=null?pesos(a.antes.monto):null,despues=a.despues?.monto!=null?pesos(a.despues.monto):(a.despues?.monto_total!=null?pesos(a.despues.monto_total):null);
     return `<div><b>${h(acc[a.accion]||a.accion)}</b> · ${h(org[a.origen]||a.origen)}${a.accion==="corregir"&&antes?` · ${antes} → <b>${despues}</b>`:despues&&a.accion!=="anular"?` · ${despues}`:""}
      <small>${h(new Date(a.created_at).toLocaleString("es-MX",{dateStyle:"short",timeStyle:"short"}))} · ${h(a.actor||"Sistema Admin")}${a.motivo?" · "+h(a.motivo):""}</small></div>`;}).join("")}</div>`:'<p class="muted">Aún no hay cambios.</p>'}</div>`;
  $("ajGuardar").onclick=async e=>{
   const monto=Number($("ajMonto").value),concepto=$("ajConcepto").value.trim(),motivo=$("ajMotivo").value.trim();
   if(!(monto>0))return alert("Escribe un monto mayor a cero.");
   if(concepto.length<2)return alert("Escribe el concepto.");
   if(motivo.length<3)return alert("Escribe el motivo del ajuste.");
   e.target.disabled=true;
   const r=await rpc("finanzas_ajuste_crear",{p_tipo:$("ajTipo").value,p_monto:monto,p_fecha:$("ajFecha").value||null,
    p_concepto:concepto,p_motivo:motivo,p_casa:$("ajCasa").value||null},"✅ Ajuste guardado");
   if(!r)e.target.disabled=false;
  };
  document.querySelectorAll("[data-fin-anular]").forEach(b=>b.onclick=async()=>{
   const motivo=prompt("¿Por qué anulas este ajuste?");
   if(motivo==null)return;
   if(motivo.trim().length<3)return alert("Escribe el motivo.");
   await rpc("finanzas_ajuste_anular",{p_id:b.dataset.finAnular,p_motivo:motivo.trim()},"🚫 Ajuste anulado");
  });
 }

 function pintarFinanciar(){
  const lista=datos.financiamientos||[];
  const primer=new Date();primer.setMonth(primer.getMonth()+1,1);
  $("finContenido").innerHTML=`
   <div class="fin-card"><h4>🤝 Financiar un control o servicio</h4>
    <p class="muted">Se crean las cuotas en la casa (enganche + parcialidades). El residente recibe un aviso, las ve en Cuotas y las paga como siempre.</p>
    <div class="fin-form">
     <label>Casa <select id="fiCasa"><option value="">Selecciona…</option>${opcionesCasas()}</select></label>
     <label>¿Qué se financia? <select id="fiTipo"><option value="control">🎛️ Control de portón</option><option value="servicio">🛠️ Servicio</option><option value="otro">📦 Otro</option></select></label>
     <label class="fin-ancho">Concepto <input id="fiConcepto" maxlength="120" value="${h(SUGERENCIA.control)}"></label>
     <label>Precio total <input type="number" id="fiTotal" min="1" step="0.01" placeholder="0.00"></label>
     <label>Enganche <input type="number" id="fiEnganche" min="0" step="0.01" value="0"></label>
     <label>Número de pagos <input type="number" id="fiPagos" min="1" max="48" step="1" value="3"></label>
     <label>Cada <select id="fiFrecuencia"><option value="mensual">Mes</option><option value="quincenal">Quincena (15 días)</option><option value="semanal">Semana</option></select></label>
     <label>Primer pago <input type="date" id="fiPrimer" value="${iso(primer)}"></label>
     <label class="fin-ancho">Nota (opcional) <input id="fiNota" maxlength="300" placeholder="Ej. control #12, incluye programación"></label>
    </div>
    <div id="fiPlan" class="fin-plan"></div>
    <button type="button" class="primary" id="fiCrear" disabled>Crear financiamiento</button>
   </div>
   <div class="fin-card"><h4>📋 Financiamientos</h4>${lista.length?lista.map(f=>{
    const pct=f.cargado>0?Math.min(100,Math.round(Number(f.pagado)/Number(f.cargado)*100)):0;
    const est={activo:"🟢 Activo",liquidado:"✅ Liquidado",cancelado:"❌ Cancelado"}[f.estado]||f.estado;
    return `<div class="fin-fin">
     <div class="fin-fila"><b>F${h(f.folio)} · ${h(f.concepto)}</b><span class="badge">${est}</span></div>
     <small class="muted">Casa ${h(f.casa)} · ${h(TIPOS_FIN[f.tipo]||f.tipo)} · ${pesos(f.monto_total)}${Number(f.enganche)>0?" (enganche "+pesos(f.enganche)+")":""} · ${h(f.num_pagos)} pago${f.num_pagos>1?"s":""} ${h(f.frecuencia==="mensual"?"mensuales":f.frecuencia==="quincenal"?"quincenales":"semanales")}${f.nota?" · "+h(f.nota):""}</small>
     <div class="fin-barra-prog" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div>
     <small>Pagado ${pesos(f.pagado)} de ${pesos(f.cargado)} · ${h(f.cuotas_pagadas)}/${h(f.cuotas_total)} cuotas${f.proximo&&f.estado==="activo"?" · Próximo vencimiento "+h(fecha(f.proximo)):""}</small>
     ${f.estado==="activo"?`<button type="button" class="mini danger" data-fin-cancelar-fin="${h(f.id)}">Cancelar financiamiento</button>`:""}
    </div>`;}).join(""):'<p class="muted">Aún no hay financiamientos.</p>'}</div>`;
  const leer=()=>({casa:$("fiCasa").value,tipo:$("fiTipo").value,concepto:$("fiConcepto").value.trim(),total:Number($("fiTotal").value),
   enganche:Number($("fiEnganche").value||0),pagos:Number($("fiPagos").value),frecuencia:$("fiFrecuencia").value,primer:$("fiPrimer").value,nota:$("fiNota").value.trim()});
  const vista=()=>{
   const f=leer(),p=plan(f.total,f.enganche,f.pagos,f.frecuencia,f.primer);
   const ok=!!(p&&f.casa&&f.concepto.length>=2);
   $("fiCrear").disabled=!ok;
   $("fiPlan").innerHTML=p?`<table class="fin-tabla"><thead><tr><th>Pago</th><th>Vence</th><th>Monto</th></tr></thead><tbody>
    ${p.enganche>0?`<tr><td>Enganche</td><td>Hoy</td><td class="fin-num">${pesos(p.enganche)}</td></tr>`:""}
    ${p.pagos.map(x=>`<tr><td>${x.n} de ${p.pagos.length}</td><td>${h(fecha(x.fecha))}</td><td class="fin-num">${pesos(x.monto)}</td></tr>`).join("")}
    <tr><td colspan="2"><b>Total</b></td><td class="fin-num"><b>${pesos(f.total)}</b></td></tr></tbody></table>`
    :(f.total>0&&f.enganche>=f.total?'<p class="muted">El enganche debe ser menor al precio total.</p>':'<p class="muted">Escribe el precio y el número de pagos para ver el plan.</p>');
  };
  $("fiTipo").onchange=e=>{const c=$("fiConcepto");if(!c.value||Object.values(SUGERENCIA).includes(c.value))c.value=SUGERENCIA[e.target.value];vista();};
  ["fiCasa","fiConcepto","fiTotal","fiEnganche","fiPagos","fiFrecuencia","fiPrimer"].forEach(id=>$(id).addEventListener("input",vista));
  vista();
  $("fiCrear").onclick=async e=>{
   const f=leer(),p=plan(f.total,f.enganche,f.pagos,f.frecuencia,f.primer);if(!p)return;
   const casa=$("fiCasa").selectedOptions[0]?.textContent||"";
   if(!confirm(`¿Financiar "${f.concepto}" a ${casa}?\n\nTotal ${pesos(f.total)}${f.enganche>0?` · Enganche ${pesos(f.enganche)}`:""}\n${p.pagos.length} pago(s) de ${pesos(p.parte)}\n\nSe crearán las cuotas y se avisará al residente.`))return;
   e.target.disabled=true;
   const r=await rpc("finanzas_financiar",{p_casa:f.casa,p_tipo:f.tipo,p_concepto:f.concepto,p_total:f.total,p_enganche:f.enganche,
    p_pagos:f.pagos,p_frecuencia:f.frecuencia,p_primer:f.primer,p_nota:f.nota||null},"✅ Financiamiento creado");
   if(r){aviso(`✅ Financiamiento F${r.folio} creado con ${r.cuotas} cuota(s).`);window.loadAll?.().catch?.(()=>{});}
   else e.target.disabled=false;
  };
  document.querySelectorAll("[data-fin-cancelar-fin]").forEach(b=>b.onclick=async()=>{
   const motivo=prompt("¿Por qué se cancela? Las cuotas sin pagos se archivan; lo ya pagado se conserva.");
   if(motivo==null)return;
   if(motivo.trim().length<3)return alert("Escribe el motivo.");
   const r=await rpc("finanzas_financiamiento_cancelar",{p_id:b.dataset.finCancelarFin,p_motivo:motivo.trim()},"❌ Financiamiento cancelado");
   if(r)window.loadAll?.().catch?.(()=>{});
  });
 }

 const api={rango,totales,agrupar,porMes,plan,periodoTexto};
 if(typeof window!=="undefined"){window.finanzasCargar=()=>{if(!esOwner())return;cargar();};window.finanzasCalculo=api;}
 if(typeof module!=="undefined"&&module.exports)module.exports=api;
})();
