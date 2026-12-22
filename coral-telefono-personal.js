/* Coral por teléfono para el personal: Sistema Admin registra el celular personal de cada administrador.
   El número se cifra en el servidor; el navegador solo ve los últimos 4 dígitos. */
(function(){
 "use strict";
 const el=id=>document.getElementById(id);
 const rol=()=>typeof profile==="undefined"?"":profile?.rol||"";
 const h=(tag,attrs={},...hijos)=>{
  const n=document.createElement(tag);
  for(const [k,v] of Object.entries(attrs)){
   if(k==="class")n.className=v;else if(k==="text")n.textContent=v;
   else if(k.startsWith("on"))n[k]=v;else if(v!==false&&v!=null)n.setAttribute(k,v===true?"":v);
  }
  for(const x of hijos.flat())if(x!=null)n.append(x);
  return n;
 };
 const err=e=>String(e?.message||e||"Error").replace(/^.*?:\s*/,"");
 const limpiar=v=>String(v||"").replace(/\D/g,"").replace(/^52(?=\d{10}$)/,"");
 const valido=v=>/^\d{10}$/.test(limpiar(v));

 async function cargar(){
  const root=el("coralTelPersonalRoot");
  if(!root||rol()!=="owner")return;
  root.replaceChildren(h("p",{class:"muted",text:"Cargando…"}));
  const {data,error}=await sb.rpc("coral_tel_personal_lista");
  if(error){root.replaceChildren(h("p",{class:"tp-error",text:"No se pudo cargar: "+err(error)}));return;}
  pintar(Array.isArray(data)?data:[]);
 }
 function fila(a){
  const input=h("input",{type:"tel",inputmode:"numeric",autocomplete:"off",maxlength:"18",placeholder:a.ultimos4?"Nuevo celular (10 dígitos)":"Celular (10 dígitos)","aria-label":"Celular de "+(a.nombre||"administrador")});
  const msg=h("span",{class:"muted ctp-msg"});
  const guardar=h("button",{type:"button",class:"primary",disabled:true,text:a.ultimos4?"Cambiar":"Registrar"});
  input.oninput=()=>{guardar.disabled=!valido(input.value);};
  guardar.onclick=async()=>{
   guardar.disabled=true;msg.textContent="Guardando…";
   const {error}=await sb.rpc("coral_tel_personal_guardar",{p_usuario:a.id,p_numero:limpiar(input.value)});
   input.value="";
   if(error){msg.textContent="❌ "+err(error);guardar.disabled=false;return;}
   cargar();
  };
  const quitar=a.ultimos4?h("button",{type:"button",text:"Quitar",onclick:async()=>{
   if(!confirm("¿Quitar el celular de "+(a.nombre||"este administrador")+"? Coral ya no lo reconocerá por teléfono."))return;
   const {error}=await sb.rpc("coral_tel_personal_quitar",{p_usuario:a.id});
   if(error){msg.textContent="❌ "+err(error);return;}
   cargar();
  }}):null;
  return h("div",{class:"tp-fila ctp-fila"},
   h("strong",{class:"tp-casa",text:a.nombre||"Administrador"}),
   h("span",{class:"tp-estado "+(a.ultimos4?"tp-verde":"tp-amarillo"),text:a.ultimos4?"✅ ••"+a.ultimos4:"⚠️ Sin celular"}),
   h("div",{class:"tp-det"},
    h("div",{class:"muted",text:a.casa!=null?"Casa "+a.casa:"Sin casa"}),
    h("div",{class:"ctp-acciones"},input,guardar,quitar),msg));
 }
 function pintar(lista){
  const root=el("coralTelPersonalRoot");if(!root)return;
  root.replaceChildren(
   h("div",{class:"tp-fila ctp-fila"},
    h("strong",{class:"tp-casa",text:"Sistema Admin (tú)"}),
    h("span",{class:"tp-estado tp-verde",text:"✅ Tu teléfono verificado"}),
    h("div",{class:"tp-det muted",text:"Coral te reconoce con el teléfono verificado de Sistema Admin (pestaña Datos de administración)."})),
   ...(lista.length?lista.map(fila):[h("p",{class:"muted",text:"No hay administradores activos."})]));
 }
 if(typeof window!=="undefined")window.coralTelPersonalCargar=cargar;
 if(typeof module!=="undefined")module.exports={limpiar,valido};
})();
