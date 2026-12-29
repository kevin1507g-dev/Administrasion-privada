/* Tema "Beteles": iconos de línea en el menú y tarjeta de saldo del residente en Inicio.
   Solo presentación: reutiliza resumenDeudaCasa() y las secciones existentes. */
(function(){
"use strict";
const P={
 inicio:'<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
 personas:'<circle cx="9" cy="8" r="3"/><path d="M3 20a6 6 0 0 1 12 0M16 4a3 3 0 0 1 0 6M21 20a6 6 0 0 0-4-5.6"/>',
 tarjeta:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18"/>',
 grafica:'<path d="M4 19V5M4 19h16M8 15l4-4 3 3 5-6"/>',
 moneda:'<circle cx="12" cy="12" r="9"/><path d="M12 7v10M15 9.5c0-1.4-1.3-2-3-2s-3 .8-3 2 1.3 1.8 3 2.2 3 1 3 2.3-1.3 2-3 2-3-.7-3-2"/>',
 recibo:'<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6"/>',
 control:'<rect x="5" y="3" width="14" height="18" rx="2"/><circle cx="12" cy="14" r="2"/>',
 candado:'<rect x="4" y="10" width="16" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0"/>',
 telefono:'<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>',
 lista:'<path d="M4 6h16M4 12h16M4 18h10"/>',
 aviso:'<path d="M4 10v4h3l6 4V6L7 10zM17 9a4 4 0 0 1 0 6"/>',
 caja:'<path d="M3 7l9-4 9 4-9 4zM3 7v10l9 4 9-4V7"/>',
 campana:'<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0"/>',
 herramienta:'<path d="M14.5 6.5a4 4 0 0 0-5 5L4 17l3 3 5.5-5.5a4 4 0 0 0 5-5l-2.5 2.5-2.5-.5-.5-2.5z"/>',
 alerta:'<path d="M12 4l9 16H3zM12 10v4M12 17v.5"/>',
 auto:'<path d="M5 16l1.5-5h11L19 16M4 16h16v3H4zM7 19v1M17 19v1"/>',
 calendario:'<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>',
 documento:'<path d="M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5"/>',
 historial:'<path d="M4 12a8 8 0 1 0 2.3-5.6M4 4v4h4M12 8v4l3 2"/>',
 huella:'<path d="M8 11a4 4 0 0 1 8 0c0 3-.5 6-2 8M12 11c0 3-1 6-3 8M5 9a8 8 0 0 1 14 0M6 16c.6-1.5 1-3 1-5"/>',
 chip:'<rect x="7" y="7" width="10" height="10" rx="1"/><path d="M10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4"/>',
 escudo:'<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/>',
 descarga:'<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
 idea:'<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9V16h7v-2.1A6 6 0 0 0 12 3"/>',
 chat:'<path d="M4 5h16v11H9l-5 4z"/>',
 camara:'<rect x="3" y="7" width="13" height="10" rx="2"/><path d="M16 10l5-3v10l-5-3"/>',
 mas:'<path d="M12 5v14M5 12h14"/>',
 rayo:'<path d="M13 3L5 14h6l-1 7 8-11h-6z"/>',
 casa:'<path d="M4 20V10l8-6 8 6v10zM10 20v-5h4v5"/>',
 balanza:'<path d="M12 4v16M6 20h12M5 8h14M7 8l-3 6h6zM17 8l-3 6h6z"/>',
 llave:'<circle cx="8" cy="15" r="4"/><path d="M11 12l8-8M16 7l2 2"/>',
 corona:'<path d="M4 18h16M5 16L4 7l5 4 3-6 3 6 5-4-1 9z"/>',
};
const POR_SECCION={
 inicio:"inicio",ownerResidentPreview:"casa",miembrosCasa:"personas",comunicacion:"chat",camaras:"camara",
 residentes:"personas",ownerPanel:"corona",conocimientosIA:"idea",fechasEspeciales:"calendario",solicitudes:"documento",casas:"casa",
 porton:"control",controlDigital:"candado",esp32Panel:"chip",biometrico:"huella",
 cuotas:"tarjeta",pagos:"recibo",metodosPago:"moneda",gastos:"recibo",deudas:"moneda",finanzas:"grafica",
 eventos:"calendario",avisos:"aviso",mantenimiento:"herramienta",incidentes:"alerta",visitas:"auto",
 entregas:"caja",interfonTelefonos:"telefono",reservaciones:"rayo",documentos:"documento",
 historialCasa:"historial",accesos:"lista",disciplina:"balanza",notificaciones:"campana",
};
const POR_FUNCION={instalarAplicacion:"descarga",activarNotificaciones:"campana",
 enviarNotificacionGeneral:"aviso",abrirAgregarCasa:"mas",solicitudesIr:"calendario"};
const EMOJI=/^\s*(?:\p{Extended_Pictographic}|\p{Regional_Indicator})(?:[\uFE0F\u200D\u20E3]|\p{Extended_Pictographic}|\p{Emoji_Modifier})*\s*/u;

function svg(nombre){
 return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+P[nombre]+'</svg>';
}
function iconoPara(boton){
 const on=boton.getAttribute("onclick")||"";
 const s=on.match(/show\('([^']+)'\)/);
 if(s&&POR_SECCION[s[1]])return POR_SECCION[s[1]];
 const f=on.match(/^\s*([A-Za-z_]\w*)\(/);
 return f&&POR_FUNCION[f[1]]||null;
}
function iconosMenu(){
 for(const b of document.querySelectorAll("#sideMenu .nav button")){
  if(b.dataset.btIcono)continue;
  const nombre=iconoPara(b);
  if(!nombre)continue;
  const nodo=[...b.childNodes].find(n=>n.nodeType===3&&n.textContent.trim());
  if(!nodo||!EMOJI.test(nodo.textContent))continue;
  nodo.textContent=nodo.textContent.replace(EMOJI,"");
  const span=document.createElement("span");
  span.className="bt-ico";span.innerHTML=svg(nombre);
  b.insertBefore(span,b.firstChild);
  b.dataset.btIcono=nombre;
 }
}

// ---- Tarjeta de saldo (residente) ----
const MESES=["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"];
function sumarDias(iso,n){const d=new Date(iso+"T12:00:00");d.setDate(d.getDate()+n);return d.toISOString().slice(0,10);}
function diasEntre(a,b){return Math.round((new Date(b+"T12:00:00")-new Date(a+"T12:00:00"))/864e5);}
function fechaLarga(iso){const [y,m,d]=iso.split("-").map(Number);return d+" de "+MESES[m-1];}
function hoyMx(){
 try{return new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City"}).format(new Date());}
 catch(_){return new Date().toISOString().slice(0,10);}
}
// Fecha de corte = vencimiento + dias_gracia (misma regla que la suspensión automática):
// la cuota mensual automática vence el último día del mes con 1 día de gracia; las demás, 10 días.
function modeloSaldo(detalle,hoy){
 const pend=(detalle||[]).filter(q=>Number(q.saldo)>0.009);
 const saldo=pend.reduce((a,q)=>a+Number(q.saldo),0);
 if(saldo<=0.009)return {estado:"al_corriente",saldo:0};
 const cortes=pend.filter(q=>q.vencimiento).map(q=>sumarDias(String(q.vencimiento).slice(0,10),Number.isFinite(Number(q.dias_gracia))&&q.dias_gracia!==null?Number(q.dias_gracia):10)).sort();
 const pasado=cortes.find(c=>c<=hoy);
 if(pasado)return {estado:"suspendido",saldo,corte:pasado,cuotas:pend.length};
 const corte=cortes[0];
 return {estado:corte?"pendiente":"sin_fecha",saldo,corte,dias:corte?diasEntre(hoy,corte):null,cuotas:pend.length};
}
const money=n=>new Intl.NumberFormat("es-MX",{style:"currency",currency:"MXN"}).format(Number(n||0));
function tarjetaSaldo(seccion,conPorton){
 const inicio=document.getElementById(seccion);
 if(!inicio)return;
 let card=document.getElementById("btSaldo-"+seccion);
 const esRes=typeof profile!=="undefined"&&profile?.rol==="residente"&&profile?.casa_id&&typeof resumenDeudaCasa==="function";
 if(!esRes){card?.remove();return;}
 if(typeof ownerAnalyticsFinanceError!=="undefined"&&ownerAnalyticsFinanceError===true){card?.remove();return;}
 const m=modeloSaldo(resumenDeudaCasa(profile.casa_id).detalle,hoyMx());
 if(!card){
  card=document.createElement("section");
  card.id="btSaldo-"+seccion;card.className="bt-saldo";card.setAttribute("aria-label","Saldo de mi casa");
  const hero=inicio.querySelector(":scope > .dashboardHero, :scope > h2");
  hero?hero.after(card):inicio.prepend(card);
 }
 const chip=m.estado==="al_corriente"?["bt-chip-ok","Al corriente"]:
  m.estado==="suspendido"?["bt-chip-mal","Acceso suspendido por adeudo"]:
  m.estado==="pendiente"?[m.dias<=3?"bt-chip-aviso":"bt-chip-ok",m.dias===1?"Hoy es el último día para pagar":"Quedan "+m.dias+" días para pagar"]:
  ["bt-chip-aviso","Saldo pendiente"];
 const det=m.estado==="al_corriente"?"No tienes cuotas pendientes. ¡Gracias por tu pago!":
  m.estado==="suspendido"?"Tu fecha límite de pago fue el "+fechaLarga(sumarDias(m.corte,-1))+". Envía tu comprobante para reactivar el acceso.":
  m.estado==="pendiente"?m.cuotas+(m.cuotas===1?" cuota pendiente":" cuotas pendientes")+" · paga a más tardar el "+fechaLarga(sumarDias(m.corte,-1)):
  "Tienes saldo pendiente.";
 card.replaceChildren();
 const info=document.createElement("div");info.className="bt-saldo-info";
 const add=(tag,cls,txt,p)=>{const e=document.createElement(tag);e.className=cls;e.textContent=txt;p.append(e);return e;};
 add("span","bt-saldo-label",m.estado==="al_corriente"?"Estado de mi casa":"Saldo pendiente",info);
 add("strong","bt-saldo-monto",money(m.saldo),info);
 add("span","bt-chip "+chip[0],chip[1],info);
 add("span","bt-saldo-det",det,info);
 const acc=document.createElement("div");acc.className="bt-saldo-acciones";
 if(m.estado!=="al_corriente"){
  const pagar=add("button","primary","Ver mis cuotas",acc);pagar.type="button";
  pagar.onclick=()=>{show("cuotas");};
  const comp=add("button","bt-btn-oro","Enviar comprobante",acc);comp.type="button";
  comp.onclick=()=>{show("cuotas");window.cuotasSeccionesIr?.("reportar");};
 }else{
  const ver=add("button","","Ver mis pagos",acc);ver.type="button";ver.onclick=()=>show("pagos");
 }
 card.append(info,acc);
 const puedePorton=document.querySelector("#sideMenu .controlAccessOnly:not(.hidden)");
 if(conPorton&&puedePorton&&m.estado!=="suspendido"){
  const b=document.createElement("button");
  b.type="button";b.className="bt-porton";b.innerHTML=svg("candado");
  b.append(" Abrir portón");b.querySelector("svg").style.cssText="width:22px;height:22px";
  b.onclick=()=>show("controlDigital");
  card.append(b);
 }
}

function actualizar(){
 try{iconosMenu();}catch(e){console.error("Tema: iconos",e);}
 try{tarjetaSaldo("inicio",true);tarjetaSaldo("controlDigital",false);}catch(e){console.error("Tema: saldo",e);}
}
if(typeof window!=="undefined"){
 window.temaBetelesActualizar=actualizar;
 if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",iconosMenu,{once:true});
 else iconosMenu();
}
if(typeof module!=="undefined")module.exports={modeloSaldo,iconoPara,EMOJI};
})();
