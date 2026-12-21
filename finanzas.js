// 💹 Finanzas (solo Sistema Admin).
// Resumen: ingresos, egresos, balance y por cobrar, desglosados por categoría, método, mes y casa.
// Movimientos: todo el dinero (+ pagos, − gastos, ± ajustes) con corrección del monto (queda auditada).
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
    <button type="button" class="mini" id="finCsv">⬇️ Descargar CSV</button>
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
  $("finCsv").onclick=()=>descargarCsv(lista);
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
 function descargarCsv(lista){
  const fila=a=>a.map(x=>'"'+String(x??"").replace(/"/g,'""')+'"').join(",");
  const csv=[fila(["Fecha","Tipo","Origen","Concepto","Categoría","Casa","Método/Proveedor","Referencia","Monto"]),
   ...lista.map(m=>fila([m.fecha,m.tipo,m.origen,m.concepto,m.categoria,m.casa||"",m.metodo,m.referencia,(m.tipo==="ingreso"?"":"-")+Number(m.monto).toFixed(2)]))].join("\n");
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob(["\ufeff"+csv],{type:"text/csv;charset=utf-8"}));
  a.download="finanzas-"+iso(new Date())+".csv";document.body.appendChild(a);a.click();a.remove();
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

 const api={rango,totales,agrupar,porMes,plan};
 if(typeof window!=="undefined"){window.finanzasCargar=()=>{if(!esOwner())return;cargar();};window.finanzasCalculo=api;}
 if(typeof module!=="undefined"&&module.exports)module.exports=api;
})();
