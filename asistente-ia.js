/* Coral · asistente residencial con IA, interfaz accesible y móvil. Requiere sesión Supabase. */
(function(){
"use strict";
let mount=null,opened=false,busy=false,conversationId=null,voiceEnabled=false,recognizer=null,chatOriginalParent=null,chatOriginalNext=null,chatSelected=false,chatLoading=false;
const refs={};
let openRevision=0,chatRevision=0;
function node(tag,opts={},parent){
 const n=document.createElement(tag);
 if(opts.className)n.className=opts.className;
 if(opts.text)n.textContent=opts.text;
 if(opts.title)n.title=opts.title;
 if(opts.type)n.type=opts.type;
 if(opts.aria)n.setAttribute("aria-label",opts.aria);
 if(parent)parent.appendChild(n);
 return n;
}
function clear(el){el.replaceChildren();}
function status(t){if(refs.status)refs.status.textContent=t;}
function viewport(){
 if(!mount||!opened||!window.visualViewport)return;
 const v=window.visualViewport;
 mount.style.setProperty('--ia-visual-height',Math.round(v.height)+'px');
 mount.style.setProperty('--ia-visual-top',Math.max(0,Math.round(v.offsetTop))+'px');
}

function unreadChat(){
 try{return typeof contarChatNoLeidos==="function"?Math.max(0,Number(contarChatNoLeidos())||0):0;}catch{return 0;}
}
function refreshChatTab(){
 if(!refs.chatTab)return;
 const n=unreadChat();
 if(refs.chatBadge){refs.chatBadge.hidden=!n;refs.chatBadge.textContent=n?(n>99?"99+":String(n)):"";}
 refs.chatTab.setAttribute("aria-label","Conversaciones privadas"+(n?", "+n+" mensajes sin leer":""));
}
/* Iconos de línea (SVG) para la interfaz; no dependen de emojis del dispositivo. */
const iaIconos={
 sparkle:'<path d="M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9L12 17.5l-1.9-5.1L5 10.5l5.1-1.9L12 3.5Z"/><path d="M18.5 15.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8.8-2Z"/>',
 chat:'<path d="M5 5.5h14a1.5 1.5 0 0 1 1.5 1.5v8.5A1.5 1.5 0 0 1 19 17H10l-4.5 3.5V17H5a1.5 1.5 0 0 1-1.5-1.5V7A1.5 1.5 0 0 1 5 5.5Z"/><path d="M8 10h8M8 13h5"/>',
 plus:'<path d="M12 5v14M5 12h14"/>',
 bell:'<path d="M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.5 1.5H5l1.5-1.5Z"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0"/>',
 gear:'<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7"/>',
 history:'<path d="M4 12a8 8 0 1 0 2.4-5.7L4 8.6"/><path d="M4 4.5v4.1h4.1M12 8v4.3l3 1.8"/>',
 close:'<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>'
};
function nombreCoral(nombre){
 const n=String(nombre||"").trim();
 return !n||/^asistente residencial ia$/i.test(n)?"Coral":n.replace(/\s+AI$/i,"");
}
function iconoIA(nombre){
 const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
 svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("fill","none");svg.setAttribute("stroke","currentColor");
 svg.setAttribute("stroke-width","1.8");svg.setAttribute("stroke-linecap","round");svg.setAttribute("stroke-linejoin","round");
 svg.setAttribute("aria-hidden","true");svg.setAttribute("focusable","false");svg.classList.add("ia-icon");
 svg.innerHTML=iaIconos[nombre]||"";
 return svg;
}
function restoreChat(){
 const panel=document.getElementById("chatPanel");
 if(!panel||!chatOriginalParent)return;
 if(typeof cerrarChatFlotante==="function")cerrarChatFlotante();
 panel.classList.remove("ia-embedded-chat");
 try{
  if(chatOriginalNext?.parentNode===chatOriginalParent)chatOriginalParent.insertBefore(panel,chatOriginalNext);
  else chatOriginalParent.appendChild(panel);
 }finally{chatOriginalParent=null;chatOriginalNext=null;}
}
async function switchTab(target,conversationToOpen=null,destinoPreferido=null){
 if(!opened||!refs.chatHost)return false;
 const chat=target==="chat";
 if(chat&&chatLoading&&chatSelected)return true;
 const revision=++chatRevision;
 if(!chat)chatLoading=false;
 chatSelected=chat;
 refs.aiTab.setAttribute("aria-selected",String(!chat));
 refs.chatTab.setAttribute("aria-selected",String(chat));
 refs.panel.dataset.tab=chat?"chat":"ia";
 refs.aiToolbar.hidden=chat;
 refs.status.hidden=chat;
 refs.messages.hidden=chat;
 refs.compose.hidden=chat;
 refs.chatHost.hidden=!chat;
 if(chat){
  if(typeof abrirChatFlotante!=="function"||typeof cerrarChatFlotante!=="function"){
   refs.chatHost.textContent="El chat privado no está disponible en esta sesión.";
   return false;
  }
  const panel=document.getElementById("chatPanel");
  if(!panel){refs.chatHost.textContent="No se encontró el módulo de mensajes.";return false;}
  if(!chatOriginalParent){chatOriginalParent=panel.parentNode;chatOriginalNext=panel.nextSibling;}
  refs.chatHost.querySelectorAll(".ia-chat-error").forEach(el=>el.remove());
  refs.chatHost.appendChild(panel);
  panel.classList.add("ia-embedded-chat");
  chatLoading=true;
  let timeout;
  try{
   const request=abrirChatFlotante(conversationToOpen,destinoPreferido);
   await Promise.race([request,new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error("La conexión tardó demasiado. Puedes reintentar.")),10000);})]);
   return opened&&chatSelected&&revision===chatRevision;
  }catch(err){
   if(opened&&chatSelected&&revision===chatRevision){
    const feedback=node("div",{className:"ia-chat-error"},refs.chatHost);
    node("p",{text:"No se pudieron cargar los mensajes: "+String(err?.message||"inténtalo de nuevo.")},feedback);
    const retry=node("button",{type:"button",text:"Reintentar"},feedback);
    retry.onclick=()=>switchTab("chat",conversationToOpen,destinoPreferido);
   }
   return false;
  }finally{clearTimeout(timeout);if(revision===chatRevision)chatLoading=false;refreshChatTab();}
 }
 restoreChat();
 if(typeof cerrarChatFlotante==="function")cerrarChatFlotante();
 refreshChatTab();
 return true;
}

function starters(){
 const welcome=node('section',{className:'ia-welcome'},refs.messages);
 welcome.setAttribute('aria-label','Bienvenida al asistente');
 node('span',{className:'ia-welcome-icon',text:'✦'},welcome).setAttribute('aria-hidden','true');
 const copy=node('div',{className:'ia-welcome-text'},welcome);
 node('h3',{className:'ia-welcome-title',text:'Hola, soy Coral. ¿En qué te ayudo hoy?'},copy);
 node('p',{className:'ia-welcome-description',
  text:'Consulta información de la privada y tus solicitudes, respetando los permisos de tu cuenta.'},copy);
 const wrap=node('div',{className:'ia-starters'},refs.messages);
 node('p',{className:'ia-starters-heading',text:'CONSULTAS RÁPIDAS'},wrap);
 const own=typeof profile!=='undefined'&&profile?.rol==='residente';
 const staff=typeof profile!=='undefined'&&['admin','owner'].includes(profile?.rol);
 const owner=typeof profile!=='undefined'&&profile?.rol==='owner';
 const questions=own?[
  ['💰 ¿Cuánto debo y hasta cuándo?','¿Cuánto debo?'],
  ['📤 ¿Cómo envío mi comprobante?','¿Cómo envío mi comprobante?'],
  ['📄 ¿Ya revisaron mi comprobante?','¿Ya revisaron mi comprobante?'],
  ['📅 Quiero reservar el portón','Quiero reservar el portón'],
  ['🔓 No me abre el portón','No me abre el portón'],
  ['✦ ¿Qué puedes hacer?','¿Qué puedes hacer?']
 ]:[
  ['📊 Resumen de hoy','Resumen de hoy'],
  ['⏰ Casas próximas a corte','Casas próximas a corte'],
  ['📥 Comprobantes por revisar','Comprobantes por revisar'],
  ['📞 ¿Quién falta de registrar teléfono?','¿Quién falta de registrar teléfono?'],
  ['💰 Casas con más adeudos','Casas con más adeudos'],
  ...(staff?[['⛔ Bloquear controles','Bloquear controles de una casa']]:[]),
  ...(owner?[['✦ ¿Qué puedes hacer?','¿Qué puedes hacer?']]:[])
 ];
 for(const [label,query] of questions){
  const button=node('button',{type:'button',text:label},wrap);
  button.onclick=()=>{refs.text.value=query;send();};
 }
}
function loading(){
 const el=node('div',{className:'ia-thinking'},refs.messages);
 el.setAttribute('aria-label','Consultando…');
 for(let i=0;i<3;i++)node('span',{},el);
 refs.messages.scrollTop=refs.messages.scrollHeight;
 return el;
}

function reservationWizard(parent,config){
 const mode=config.mode;
 const wrap=node("div",{className:"ia-reserva-wizard"},parent);
 const title=node("strong",{text:mode==="create"?"📅 Solicitar reservación":"🚫 Cancelar mi reservación"},wrap);
 node("p",{text:mode==="create"?
  "Elige fecha y horario del mismo día. Administración debe aprobar tu solicitud.":
  "Selecciona una de tus reservaciones. La cancelación requiere tu confirmación."},wrap);
 const error=node("p",{className:"ia-reserva-feedback",text:""},wrap);
 error.setAttribute("role","status");
 if(mode==="create"){
  const field=(name,type,label,val)=>{
   const holder=node("label",{className:"ia-reserva-field"},wrap);
   node("span",{text:label},holder);
   const input=node("input",{type},holder);
   input.type=type;input.value=val||"";
   input.setAttribute("aria-label",label);
   input.required=true;
   input.addEventListener("change",()=>{requestId=crypto.randomUUID();error.textContent="";});
   return input;
  };
  let requestId=crypto.randomUUID();
  const fecha=field("fecha","date","Fecha",/^\d{4}-\d{2}-\d{2}$/.test(config.suggested_date||"")?config.suggested_date:"");
  const inicio=field("inicio","time","Hora de inicio","");
  const fin=field("fin","time","Hora de fin","");
  const label=node("label",{className:"ia-reserva-field"},wrap);
  node("span",{text:"Evento o motivo (opcional)"},label);
  const notas=node("input",{type:"text"},label);
  notas.maxLength=300;notas.placeholder="Ej. Reunión familiar";
  notas.addEventListener("input",()=>{requestId=crypto.randomUUID();});
  const occupied=node("div",{className:"ia-reserva-occupied"},wrap);
  const actions=node("div",{className:"ia-reserva-actions"},wrap);
  const available=node("button",{type:"button",text:"Revisar disponibilidad"},actions);
  available.onclick=async()=>{
   if(!fecha.value){error.textContent="Selecciona primero una fecha.";return;}
   available.disabled=true;error.textContent="Consultando horarios…";
   try{
    const r=await call({kind:"reservation_availability",fecha:fecha.value});
    const slots=Array.isArray(r.ocupados)?r.ocupados:[];
    occupied.textContent=slots.length?
     "Horarios ocupados o pendientes: "+slots.map(x=>x.inicio+"–"+x.fin).join(", "):
     "Sin horarios ocupados o pendientes registrados para ese día.";
    error.textContent="El servidor comprobará nuevamente la disponibilidad al enviar.";
   }catch(e){error.textContent=e.message;}finally{available.disabled=false;}
  };
  const save=node("button",{type:"button",className:"ia-reserva-primary",text:"Solicitar reservación"},actions);
  save.onclick=async()=>{
   if(!fecha.value||!inicio.value||!fin.value||fin.value<=inicio.value){
    error.textContent="Completa la fecha y el horario. La hora final debe ser posterior a la inicial.";return;
   }
   if(!window.confirm("¿Solicitar el portón para "+fecha.value+" de "+inicio.value+" a "+fin.value+"? Quedará pendiente de aprobación."))return;
   save.disabled=true;available.disabled=true;error.textContent="Guardando solicitud…";
   try{
    const r=await call({kind:"reservation_create",fecha:fecha.value,inicio:inicio.value,
     fin:fin.value,notas:notas.value.trim(),solicitud_id:requestId});
    if(!r.result?.ok)throw Error("No se confirmó la reservación.");
    error.textContent="✓ Solicitud enviada y guardada.";
    addMessage("assistant","Reservación solicitada para "+fecha.value+" de "+inicio.value+" a "+fin.value+
      ". Estado: pendiente de aprobación. Administración revisará la solicitud.");
    wrap.querySelectorAll("input,button").forEach(x=>x.disabled=true);
    if(typeof loadAll==="function")void loadAll();
   }catch(e){error.textContent="No se pudo reservar: "+e.message;save.disabled=false;available.disabled=false;}
  };
  return;
 }
 if(mode==="cancel"){
  if(!Array.isArray(config.items)||!config.items.length){
   node("p",{text:"No tienes reservaciones propias pendientes de cancelación."},wrap);return;
  }
  const label=node("label",{className:"ia-reserva-field"},wrap);
  node("span",{text:"Mis reservaciones"},label);
  const select=node("select",{},label);
  for(const item of config.items){
   const o=node("option",{text:item.fecha+" · "+item.inicio+"–"+item.fin+" · "+item.estado+
    (item.notas?" · "+item.notas:"")},select);
   o.value=item.id;
  }
  const cancel=node("button",{type:"button",className:"ia-reserva-danger",text:"Cancelar reservación elegida"},wrap);
  cancel.onclick=async()=>{
   const item=config.items.find(x=>x.id===select.value);
   if(!item)return;
   if(!window.confirm("¿Cancelar tu reservación del "+item.fecha+" de "+item.inicio+
     " a "+item.fin+"? Esta acción no se puede deshacer."))return;
   cancel.disabled=true;select.disabled=true;error.textContent="Cancelando…";
   try{
    const result=await call({kind:"reservation_cancel",reservacion_id:item.id});
    if(!result.result?.ok)throw Error("No se confirmó la cancelación.");
    error.textContent="✓ Reservación cancelada.";
    addMessage("assistant","Tu reservación del "+item.fecha+" a las "+item.inicio+
      " fue cancelada correctamente. Estado: cancelada.");
    const opt=[...select.options].find(o=>o.value===item.id);
    if(opt)opt.remove();
    config.items=config.items.filter(x=>x.id!==item.id);
    if(!config.items.length){select.disabled=true;cancel.disabled=true;}
    else{select.disabled=false;cancel.disabled=false;}
    if(typeof loadAll==="function")void loadAll();
   }catch(e){error.textContent="No se pudo cancelar: "+e.message;cancel.disabled=false;select.disabled=false;}
  };
 }
}

// Botones de navegación sugeridos por el servidor: solo abren secciones conocidas de la app.
const IA_SECCIONES=new Set(["cuotas","pagos","controlDigital","interfonTelefonos","reservaciones","visitas","paqueteria",
 "biometrico","mantenimiento","incidentes","emergencia","documentos","miembrosCasa","avisos","camaras","deudas","inicio","eventos"]);
function irASeccionIA(a){
 if(!a||!IA_SECCIONES.has(a.section)||typeof show!=="function")return;
 if(opened)void open();
 if(a.section==="cuotas"&&a.tab&&typeof window.cuotasSeccionesIr==="function")window.cuotasSeccionesIr(a.tab);
 else show(a.section);
 if(a.section==="interfonTelefonos")setTimeout(()=>window.telefonosPendientesCargar?.(),50);
}
function accionesIA(parent,list){
 const items=(Array.isArray(list)?list:[]).filter(a=>a&&IA_SECCIONES.has(a.section)).slice(0,4);
 if(!items.length)return;
 const row=node("div",{className:"ia-actions"},parent);
 for(const a of items){
  const b=node("button",{type:"button",className:"ia-action",text:String(a.label||"Abrir").slice(0,40)},row);
  b.onclick=()=>irASeccionIA(a);
 }
}
function sugerenciasIA(parent,list){
 const items=(Array.isArray(list)?list:[]).map(x=>String(x||"").trim()).filter(Boolean).slice(0,4);
 if(!items.length)return;
 const row=node("div",{className:"ia-suggestions"},parent);
 for(const q of items){
  const b=node("button",{type:"button",className:"ia-suggestion",text:q.slice(0,60)},row);
  b.onclick=()=>{if(busy)return;refs.text.value=q;send();};
 }
}
function addMessage(role,text,extras={}){
 const container=node("div",{className:"ia-message ia-"+role},refs.messages);
 const textoEl=node("div",{className:"ia-message-text",text:String(text||"")},container);
 if(Array.isArray(extras.table)&&extras.table.length){
  const tableWrap=node("div",{className:"ia-table-wrap"},container);
  const table=node("table",{},tableWrap);
  const keys=Object.keys(extras.table[0]).slice(0,6);
  const head=node("thead",{},table),hrow=node("tr",{},head);
  const controlHeaders={numero_control:"Número de control",numero_casa:"Número de casa",
   estado:"Estado",bloqueo_owner:"Bloqueo Sistema Admin"};
  for(const k of keys)node("th",{text:extras.tableType==="controles"?(controlHeaders[k]||k):k},hrow);
  const tbody=node("tbody",{},table);
  for(const item of extras.table.slice(0,extras.tableType==="controles"?100:25)){
   const r=node("tr",{},tbody);
   for(const k of keys)node("td",{text:String(item?.[k]??"—").slice(0,150)},r);
  }
 }
 if(extras.reservation && typeof extras.reservation==="object"){
  reservationWizard(container,extras.reservation);
 }
 if(extras.open_chat){
  const openChat=node("button",{type:"button",className:"ia-open-chat",text:"💬 Abrir chat privado"},container);
  openChat.onclick=()=>switchTab("chat");
 }
 if(extras.needs_human && typeof profile!=="undefined" && profile?.rol==="residente"){
  const handoff=node("div",{className:"ia-human-handoff"},container);
  node("p",{text:"¿Quieres consultar directamente con Sistema Admin? Tu pregunta solo se enviará si pulsas Enviar en el chat."},handoff);
  const contact=node("button",{type:"button",className:"ia-open-chat ia-human-button",
    text:"💬 Hablar con Sistema Admin"},handoff);
  contact.onclick=async()=>{
   if(!opened || !mount)return;
   contact.disabled=true;
   try{
    const openedChat=await switchTab("chat",null,"owner");
    if(!openedChat)throw Error("No se pudo abrir el chat privado.");
    const field=document.getElementById("chatInput");
    if(field){
     const question=String(extras.handoffQuestion||"").trim().slice(0,900);
     if(question&&!field.value.trim())field.value="Hola, necesito ayuda con esta consulta: "+question;
     field.focus();
    }
   }catch(err){
    contact.disabled=false;
    status("No se pudo abrir el chat: "+String(err?.message||"Intenta de nuevo."));
   }
  };
 }
 accionesIA(container,extras.actions);
 if(role==="assistant")sugerenciasIA(container,extras.suggestions);
 if(extras.proposal){
  const p=extras.proposal;
  const bloqueo=p.action==="bloquear_controles";
  const box=node("div",{className:"ia-confirm"},container);
  node("strong",{text:"Confirmación necesaria"},box);
  node("p",{text:String(p.description||p.action||"Operación").slice(0,150)},box);
  node("small",{text:"El sistema verificará nuevamente tus permisos. Esta acción puede ser irreversible."},box);
  const btn=node("button",{type:"button",className:"ia-danger",
   text:bloqueo?"⛔ Confirmar bloqueo de casa "+String(p.target||""):"Confirmar operación"},box);
  btn.onclick=async()=>{
   if(busy)return;
   if(bloqueo&&!window.confirm("¿Confirmas el BLOQUEO TEMPORAL de los controles de la casa "+
     String(p.target||"")+"? Los residentes no podrán usar Control Digital. Verifica que exista una alternativa segura de acceso. Los mandos físicos no se desprograman."))return;
   btn.disabled=true;btn.textContent="Confirmando…";
   try{
    const result=await call({kind:"confirm",operationId:p.id});
    if(!result.executed)throw Error("El servidor no confirmó la ejecución.");
    btn.textContent="✓ Confirmada";status("Operación registrada y confirmada.");
    if(bloqueo){
     const n=Number(result.operation?.resultado?.controles_bloqueados)||0;
     addMessage("assistant","Bloqueo temporal confirmado para la casa "+String(p.target||"")+
       ". Controles suspendidos: "+n+". Los mandos físicos no se desprograman automáticamente.");
     if(typeof loadAll==="function")void loadAll();
    }else{
     addMessage("assistant","La operación fue ejecutada y confirmada por el servidor.");
    }
   }catch(err){btn.disabled=false;btn.textContent="Reintentar confirmación";status(err.message);addMessage("assistant","No se pudo ejecutar: "+err.message);}
  };
  const cancel=node("button",{type:"button",text:"No ejecutar"},box);
  cancel.onclick=()=>{btn.disabled=true;cancel.disabled=true;cancel.textContent="Descartada";};
 }
 refs.messages.scrollTop=refs.messages.scrollHeight;
 return textoEl;
}
// Ejecuta las funciones junto a la base de datos (us-west-2): cada consulta tarda mucho menos.
const IA_REGION="?forceFunctionRegion=us-west-2";
async function call(payload){
 if(typeof sb==="undefined")throw Error("No existe conexión con Supabase.");
 const {data,error}=await sb.functions.invoke("asistente-residencial-ia"+IA_REGION,{body:payload});
 if(error){
  let detail=error?.message||"Error de conexión con el asistente.";
  // Mostrar errores JSON de validación de horario/casa enviados por el backend.
  if(error?.context && typeof error.context.json==="function"){
   try{const body=await error.context.clone().json();detail=body?.error||detail;}catch(_){}
  }
  throw Error(String(detail).slice(0,240));
 }
 if(!data||data.error)throw Error(data?.error||"Respuesta inválida del servidor.");
 return data;
}
/* Voz natural generada en el servidor (función ia-voz). Si no está configurada
   o falla, se usa la voz del dispositivo como antes. */
const IA_SILENCIO="data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";
const IA_VELOCIDAD=1.1;
let completarTextoIA=null; // muestra el texto completo si se interrumpe la voz
let vozServidorDisponible=true,audioIA=null,audioIAUrl=null,vozTurno=0;
// Residentes: voz Coral fija para todos. Sistema Admin y Administración pueden elegir.
const esResidenteIA=()=>typeof profile!=="undefined"&&profile?.rol==="residente";
function vozNaturalElegida(){if(esResidenteIA())return "coral";try{return localStorage.getItem("ia_voz_natural")||"coral";}catch{return "coral";}}
window.iaVozFijaResidente=esResidenteIA;
// En iPhone el audio debe "desbloquearse" dentro del toque del usuario.
function prepararAudioIA(){
 if(vozNaturalElegida()==="dispositivo"||!vozServidorDisponible)return;
 try{if(!audioIA)audioIA=new Audio();audioIA.src=IA_SILENCIO;const p=audioIA.play();if(p&&p.catch)p.catch(()=>{});}catch{}
}
function detenerVozIA(){
 vozTurno++;
 const completar=completarTextoIA;completarTextoIA=null;completar?.();
 try{audioIA?.pause();}catch{}
 if(audioIAUrl){try{URL.revokeObjectURL(audioIAUrl);}catch{}audioIAUrl=null;}
 if("speechSynthesis" in window)window.speechSynthesis.cancel();
}
function hablarDispositivo(texto){
 if(!("speechSynthesis" in window))return;
 window.speechSynthesis.cancel();
 const utterance=new SpeechSynthesisUtterance(texto);
 if(window.IAVoces)window.IAVoces.configure(utterance);
 else {utterance.lang="es-MX";utterance.rate=1;}
 window.speechSynthesis.speak(utterance);
}
async function pedirVozIA(texto,voz){
 const {data,error}=await sb.functions.invoke("ia-voz"+IA_REGION,{body:{text:texto,voice:voz}});
 if(error){if(error?.context?.status===503)vozServidorDisponible=false;throw error;}
 if(!(data instanceof Blob)||!data.size)throw Error("Sin audio");
 return data;
}
async function reproducirIA(data){
 if(audioIAUrl){try{URL.revokeObjectURL(audioIAUrl);}catch{}}
 audioIAUrl=URL.createObjectURL(new Blob([data],{type:"audio/mpeg"}));
 if(!audioIA)audioIA=new Audio();
 audioIA.defaultPlaybackRate=IA_VELOCIDAD;
 audioIA.src=audioIAUrl;audioIA.playbackRate=IA_VELOCIDAD;
 await audioIA.play();
}
// Separa la primera oración para empezar a hablar antes; el resto se prepara al mismo tiempo.
function dividirVozIA(texto){
 const m=texto.length>110?texto.match(/^[\s\S]{20,}?[.!?…:](?=\s)|^[\s\S]{20,}?(?=\n)/):null;
 return m&&texto.slice(m[0].length).trim().length>1?[m[0],texto.slice(m[0].length)]:[texto];
}
/* Muestra la respuesta cuando la voz está lista y escribe el texto al ritmo en que se habla.
   mostrar() agrega el mensaje completo y devuelve su elemento de texto. */
async function responderConVozIA(completo,mostrar){
 detenerVozIA();
 const turno=vozTurno,voz=vozNaturalElegida(),texto=completo.slice(0,600);
 if(voz==="dispositivo"||!vozServidorDisponible||texto.trim().length<2){mostrar();hablarDispositivo(texto);return;}
 const partes=dividirVozIA(texto),pedidos=partes.map(t=>pedirVozIA(t,voz).catch(()=>null));
 const espera=new Promise(r=>setTimeout(r,8000,null)),primera=await Promise.race([pedidos[0],espera]);
 const el=mostrar();
 if(turno!==vozTurno)return;
 if(!primera){hablarDispositivo(texto);return;}
 completarTextoIA=()=>{el.textContent=completo;refs.messages.scrollTop=refs.messages.scrollHeight;};
 el.textContent="";
 void (async()=>{
  let antes="";
  for(let i=0;i<partes.length;i++){
   const data=i?await pedidos[i]:primera;
   if(turno!==vozTurno)return;
   if(!data){completarTextoIA?.();completarTextoIA=null;hablarDispositivo(partes[i]);return;}
   try{await reproducirIA(data);}catch{if(turno===vozTurno){completarTextoIA?.();completarTextoIA=null;hablarDispositivo(texto.slice(antes.length));}return;}
   await new Promise(fin=>{
    const paso=()=>{
     if(turno!==vozTurno||audioIA.ended||audioIA.error||audioIA.paused)return fin();
     const d=audioIA.duration,f=Math.min(1,audioIA.currentTime/(Number.isFinite(d)&&d>0?d:partes[i].length/14));
     let k=Math.ceil(partes[i].length*f)+1;while(k<partes[i].length&&/\S/.test(partes[i][k]))k++;
     const s=antes+partes[i].slice(0,k);
     if(el.textContent!==s){el.textContent=s;refs.messages.scrollTop=refs.messages.scrollHeight;}
     setTimeout(paso,60);
    };paso();});
   if(turno!==vozTurno)return;
   antes+=partes[i];el.textContent=antes;
  }
  completarTextoIA?.();completarTextoIA=null;
 })();
}
async function hablarIA(texto,vozForzada=null){
 detenerVozIA();
 const turno=vozTurno,voz=esResidenteIA()?"coral":(vozForzada||vozNaturalElegida());
 if(voz!=="dispositivo"&&vozServidorDisponible&&typeof sb!=="undefined"){
  try{
   const data=await pedirVozIA(texto,voz);
   if(turno!==vozTurno)return true;
   await reproducirIA(data);
   return true;
  }catch(err){if(turno!==vozTurno)return true;console.warn("IA: voz natural no disponible, se usa la del dispositivo",err?.message||err);}
 }
 hablarDispositivo(texto);
 return false;
}
window.iaHablarPrueba=async function(voz){prepararAudioIA();return await hablarIA("Hola, soy Coral, tu asistente residencial. Así sonará mi voz cuando te responda.",voz);};
window.iaVozServidorDisponible=()=>vozServidorDisponible;
async function send(){
 const text=refs.text.value.trim();
 if(!text||busy)return;
 busy=true;refs.send.disabled=true;refs.text.value="";
 if(voiceEnabled)prepararAudioIA();
 addMessage("user",text);status("Consultando tu pregunta…");
 const wait=loading();
 try{
  const r=await call({kind:"message",message:text,conversationId});
  conversationId=r.conversationId||conversationId;
  const respuesta=String(r.answer||"No encontré una respuesta verificable.");
  const mostrar=()=>{wait.remove();return addMessage("assistant",respuesta,{...r,handoffQuestion:text});};
  if(voiceEnabled)await responderConVozIA(respuesta,mostrar);else mostrar();
  if(r.scope)refs.messages.setAttribute("data-last-scope",r.scope);
  if(![...refs.history.options].some(x=>x.value===conversationId)){
   const o=node('option',{text:text.slice(0,48)},refs.history);o.value=conversationId;
  }
  refs.history.value=conversationId;
  if(r.mode==="limitado_sin_modelo")status("Consultas por reglas: falta configurar el proveedor de IA.");
  else if(r.mode==="reglas_respaldo")status("El proveedor de IA no respondió; contesté con reglas locales.");
  else status("Conectado · "+(r.role==="owner"?"Sistema Admin":r.role));
 }catch(e){wait.remove();status("Error: "+e.message);addMessage("assistant","No pude consultar esa información: "+e.message);}
 finally{busy=false;refs.send.disabled=false;}
}
async function loadHistory(revision=null){
 try{
  const r=await call({kind:"history",conversationId});
  if(revision!==null&&(!opened||revision!==openRevision))return;
  clear(refs.messages);
  if(r.messages?.length){for(const m of r.messages)addMessage(m.rol==="user"?"user":"assistant",m.contenido);}
  else {starters();}
  clear(refs.history);
  node("option",{text:"Conversaciones recientes"},refs.history).value="";
  for(const c of r.conversations||[]){
   const option=node("option",{text:String(c.titulo||"Conversación").slice(0,60)},refs.history);
   option.value=c.id;
  }
  refs.history.value=conversationId||"";
 }catch(e){if(revision===null||(opened&&revision===openRevision))status("No se pudo cargar el historial: "+e.message);}
}
async function open(startTab="ia",selectedConversationId=null){
 const revision=++openRevision;
 opened=!opened;
 refs.panel.hidden=!opened;
 refs.launch.setAttribute("aria-expanded",String(opened));
 document.body.classList.toggle("ia-open",opened);
 if(opened){
  viewport();
  void window.IAVoces?.loadForUser(typeof user!=="undefined"?user?.id:null);
  // Si existe un chat pendiente, abrirlo directamente, sin cargar la IA
  // ni esperar llamadas al modelo. El mensaje real se muestra primero.
  if(startTab==="chat")return await switchTab("chat",selectedConversationId);
  // Mostrar el asistente inmediatamente; la respuesta de red no debe cambiar la pestaña elegida.
  await switchTab("ia");
  try{
   const st=await call({kind:"status"});
   if(!opened||revision!==openRevision)return;
   const rol=st.role==="owner"?"Sistema Admin":st.role==="admin"?"Administrador":"Residente";
   status((st.model_enabled?"Conectado":"Consultas limitadas")+" · "+rol);
   refs.headTitle.textContent=nombreCoral(st.name);
   refs.brandAvatar.dataset.icon=st.icon||"✦";
   refs.headSubtitle.textContent="Asistente residencial · "+rol;
   refs.config.hidden=st.role!=="owner";
  }catch(e){if(!opened||revision!==openRevision)return;status("Conexión no verificada: "+e.message);}
  if(!opened||revision!==openRevision)return;
  await loadHistory(revision);
  if(!opened||revision!==openRevision)return;
  refreshChatTab();
  if(!chatSelected&&window.matchMedia("(min-width:701px)").matches)refs.text.focus();
 }else{
  ++chatRevision;chatLoading=false;
  window.IAVoces?.close();
  restoreChat();
  chatSelected=false;
  detenerVozIA();
  try{recognizer?.stop();}catch{}
  refs.launch.focus();
  // Al salir del chat inicial se muestra Control Digital, sin quitar el
  // pendiente: volverá a aparecer al iniciar sesión si no respondió.
  window.residentePendientesAlCerrarChatInicial?.();
 }
}

/* Iconos SVG nítidos; no incluyen datos externos ni modifican las funciones de audio. */
const iaAudioIcons={
 mic:'<rect x="9" y="2.8" width="6" height="11.6" rx="3"/><path d="M5.2 10.4v1.8a6.8 6.8 0 0 0 13.6 0v-1.8M12 19v2.5M8.5 21.5h7"/>',
 stop:'<rect x="6.4" y="6.4" width="11.2" height="11.2" rx="2.2"/>',
 muted:'<path d="M11 5.5 6.7 9H3.5v6h3.2l4.3 3.5v-13Z"/><path d="m16.1 8.1 5.2 7.8" stroke="#ff6577" stroke-width="2.7"/>',
 sound:'<path d="M11 5.5 6.7 9H3.5v6h3.2l4.3 3.5v-13Z"/><path d="M15.2 9.2a4.4 4.4 0 0 1 0 5.6M18.2 6.4a8.3 8.3 0 0 1 0 11.2"/>'
};
function setAudioIcon(button,kind,active=false){
 const icon=kind==="mic"?(active?"stop":"mic"):(active?"sound":"muted");
 button.replaceChildren();
 const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
 svg.setAttribute("viewBox","0 0 24 24");
 svg.setAttribute("fill","none");
 svg.setAttribute("stroke","currentColor");
 svg.setAttribute("stroke-width","1.85");
 svg.setAttribute("stroke-linecap","round");
 svg.setAttribute("stroke-linejoin","round");
 svg.setAttribute("aria-hidden","true");
 svg.setAttribute("focusable","false");
 svg.innerHTML=iaAudioIcons[icon];
 button.appendChild(svg);
 button.setAttribute("aria-pressed",String(active));
 const label=kind==="mic"?(active?"Detener dictado":"Dictar mensaje"):
  (active?"Desactivar voz":"Activar lectura en voz alta");
 button.setAttribute("aria-label",label);button.title=label;
}
function startListening(){
 const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;
 if(!Recognition){status("Este navegador no permite reconocimiento de voz. Puedes escribir tu mensaje.");return;}
 if(recognizer){try{recognizer.stop();}catch{}recognizer=null;setAudioIcon(refs.mic,"mic",false);return;}
 const rec=new Recognition();recognizer=rec;rec.lang="es-MX";rec.interimResults=false;rec.maxAlternatives=1;
 rec.onresult=e=>{refs.text.value=e.results[0][0].transcript;status("Texto recibido. Revísalo y pulsa Enviar.");};
 rec.onerror=()=>status("Micrófono no disponible o permiso denegado.");
 rec.onend=()=>{recognizer=null;setAudioIcon(refs.mic,"mic",false);};
 setAudioIcon(refs.mic,"mic",true);try{rec.start();status("Escuchando con permiso del navegador…");}catch(err){recognizer=null;setAudioIcon(refs.mic,"mic",false);status("No se pudo iniciar el micrófono.");}
}
function init(){
 if(mount)return true;
 if(!["owner","admin","residente"].includes(typeof profile==="undefined"?null:profile?.rol)||document.getElementById("app")?.classList.contains("hidden"))return false;
 try{
 mount=node("div",{className:"ia-root"},document.body);
 refs.launch=node("button",{className:"ia-launch",type:"button",aria:"Abrir a Coral, asistente residencial"},mount);
 refs.launch.append(node("span",{className:"ia-orb ia-orb-sm",aria:""}),node("span",{className:"ia-launch-text",text:"Coral"}));
 refs.launch.setAttribute("aria-expanded","false");
 refs.panel=node("section",{className:"ia-panel"},mount);
 refs.panel.hidden=true;refs.panel.setAttribute("aria-label","Coral, asistente residencial");
 refs.panel.setAttribute("role","dialog");refs.panel.setAttribute("aria-modal","true");
 refs.panel.dataset.tab="ia";
 const head=node("header",{className:"ia-head"},refs.panel);
 const brand=node("div",{className:"ia-brand"},head);
 refs.brandAvatar=node("span",{className:"ia-avatar ia-orb",aria:""},brand);
 const brandText=node("div",{className:"ia-brand-copy"},brand);
 refs.headTitle=node("strong",{className:"ia-head-title",text:"Coral"},brandText);
 refs.headSubtitle=node("span",{className:"ia-head-subtitle",text:"Asistente residencial · IA"},brandText);
 const close=node("button",{type:"button",className:"ia-close",aria:"Cerrar asistente"},head);
 close.appendChild(iconoIA("close"));close.title="Cerrar";
 const tabs=node("div",{className:"ia-tabs"},refs.panel);refs.tabs=tabs;tabs.setAttribute("role","tablist");
 refs.aiTab=node("button",{type:"button",className:"ia-tab",aria:"Conversar con la IA"},tabs);
 refs.aiTab.append(iconoIA("sparkle"),node("span",{text:"Asistente"}));
 refs.chatTab=node("button",{type:"button",className:"ia-tab",aria:"Abrir conversaciones privadas"},tabs);
 refs.chatTab.append(iconoIA("chat"),node("span",{text:"Conversaciones"}));
 refs.chatBadge=node("span",{className:"ia-tab-badge"},refs.chatTab);refs.chatBadge.hidden=true;
 for(const tab of [refs.aiTab,refs.chatTab])tab.setAttribute("role","tab");
 refs.aiTab.setAttribute("aria-selected","true");refs.chatTab.setAttribute("aria-selected","false");
 refs.aiTab.onclick=()=>switchTab("ia");refs.chatTab.onclick=()=>switchTab("chat");
 refs.aiToolbar=node("div",{className:"ia-top-controls"},refs.panel);
 const controls=refs.aiToolbar;
 const historyWrap=node("label",{className:"ia-history"},controls);
 historyWrap.appendChild(iconoIA("history"));
 refs.history=node("select",{aria:"Historial de conversaciones"},historyWrap);
 const toolButton=(icon,label)=>{const b=node("button",{type:"button",className:"ia-tool",aria:label},controls);b.title=label;b.appendChild(iconoIA(icon));return b;};
 const newBtn=toolButton("plus","Nueva conversación");
 refs.alerts=toolButton("bell","Alertas de la plataforma");
 refs.config=toolButton("gear","Configurar nombre e icono");refs.config.hidden=true;
 refs.status=node("p",{className:"ia-status",text:"Verificando acceso…"},refs.panel);
 refs.messages=node("div",{className:"ia-messages"},refs.panel);refs.messages.setAttribute("role","log");refs.messages.setAttribute("aria-live","polite");
 refs.chatHost=node("div",{className:"ia-chat-host"},refs.panel);refs.chatHost.hidden=true;
 refs.compose=node("div",{className:"ia-compose"},refs.panel);
 const compose=refs.compose;
 refs.text=node("textarea",{aria:"Escribe tu consulta"},compose);refs.text.placeholder="Pregúntale a Coral…";refs.text.rows=2;refs.text.maxLength=900;
 const actionsRow=node("div",{className:"ia-actions"},compose);
 refs.mic=node("button",{type:"button",className:"ia-audio-control ia-microphone",aria:"Dictar mensaje"},actionsRow);setAudioIcon(refs.mic,"mic",false);
 const speak=node("button",{type:"button",className:"ia-audio-control ia-speaker",aria:"Activar lectura en voz alta"},actionsRow);refs.speak=speak;setAudioIcon(speak,"speaker",false);
 refs.send=node("button",{type:"button",className:"ia-send",text:"Enviar"},actionsRow);
 refs.launch.onclick=()=>open();close.onclick=()=>open();refs.send.onclick=send;refs.mic.onclick=startListening;
 refs.alerts.onclick=async()=>{
  try{
   const a=await call({kind:"alerts"});
   addMessage("assistant",a.alerts?.length?"Alertas recientes de la plataforma:":"No tienes alertas registradas.");
   for(const item of (a.alerts||[]).slice(0,15))addMessage("assistant",String(item.titulo||"Alerta")+": "+String(item.detalle||""));
  }catch(e){status("No se pudieron consultar las alertas: "+e.message);}
 };
 refs.config.onclick=async()=>{
  if(refs.config.hidden)return;
  const name=prompt("Nombre del asistente (5 a 45 caracteres):",refs.headTitle.textContent.replace(/^[✦🤖🏠🛡️]+\\s*/u,""));
  if(name===null)return;
  const icon=prompt("Icono del asistente: ✦, 🤖, 🏠 o 🛡️","✦");
  if(icon===null)return;
  if(!confirm("¿Guardar este nombre e icono para toda la plataforma?"))return;
  try{
   const c=await call({kind:"configure",name:name.trim(),icon:icon.trim()});
   refs.headTitle.textContent=c.config.icono+" "+c.config.nombre;status("Configuración guardada.");
  }catch(e){status("No se guardó la configuración: "+e.message);}
 };
 speak.onclick=()=>{voiceEnabled=!voiceEnabled;setAudioIcon(speak,"speaker",voiceEnabled);window.IAVoces?.setEnabled(voiceEnabled);if(!voiceEnabled)detenerVozIA();};
 try{window.IAVoces?.init({panel:refs.panel,toolbar:refs.aiToolbar,onVoiceChange:enabled=>{
  voiceEnabled=!!enabled;setAudioIcon(speak,"speaker",voiceEnabled);
  if(!voiceEnabled)detenerVozIA();
 }});}catch(err){console.warn("IA: configuración de voz no disponible",err);}
 refs.text.onkeydown=e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();send();}};
 newBtn.onclick=async()=>{conversationId=null;await loadHistory();if(window.matchMedia("(min-width:701px)").matches)refs.text.focus();};
 refs.history.onchange=async()=>{conversationId=refs.history.value||null;await loadHistory();};
 window.visualViewport?.addEventListener("resize",viewport,{passive:true});
 window.visualViewport?.addEventListener("scroll",viewport,{passive:true});
 document.addEventListener("keydown",e=>{if(opened&&e.key==="Escape"){
  e.preventDefault();if(window.IAVoces?.isOpen())window.IAVoces.close();else open();
 }});
 window.setInterval(()=>{if(opened)refreshChatTab();},4500);
 const originalChatButton=document.getElementById("chatFloatingBtn");
 if(originalChatButton)originalChatButton.classList.add("ia-chat-migrated");
 return true;
 }catch(err){
  console.error("IA: no se pudo iniciar el panel",err);
  mount?.remove();mount=null;opened=false;
  document.getElementById("chatFloatingBtn")?.classList.remove("ia-chat-migrated");
  return false;
 }
}
window.aiInitialize=init;
window.iaAbrirAsistente=function(){
 if(!init())return false;
 if(!opened)void open();
 else void switchTab("ia");
 return true;
};
// Abrir la conversación exacta desde el recordatorio de pendientes.
// Nunca envía mensajes automáticamente: el residente debe pulsar Enviar.
window.iaAbrirChatPendiente=async function(conversationId){
 if(!mount)init();
 if(!opened)return await open("chat",conversationId||null);
 return await switchTab("chat",conversationId||null);
};
if(!document.getElementById("app")?.classList.contains("hidden"))init();
})();