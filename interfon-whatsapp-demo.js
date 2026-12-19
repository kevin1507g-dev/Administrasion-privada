// Prueba aislada de WhatsApp con Twilio (Sandbox o número aprobado): únicamente Sistema Admin.
// No se envía ningún mensaje al cargar la pestaña.
(()=>{
 "use strict";
 const root=document.getElementById("interfonWhatsappDemo");
 if(!root)return;
 const status=document.getElementById("interfonWhatsappEstado");
 const checklist=document.getElementById("interfonWhatsappChecklist");
 const readyText=document.getElementById("interfonWhatsappListo");
 const consent=document.getElementById("interfonWhatsappUnido");
 const refresh=document.getElementById("interfonWhatsappActualizar");
 const send=document.getElementById("interfonWhatsappEnviar");
 let busy=false,configured=false;
 const owner=()=>typeof profile!=="undefined" && profile?.rol==="owner";
 function controls(){
  send.disabled=!owner()||!configured||!consent.checked||busy;
  refresh.disabled=!owner()||busy;
  consent.disabled=!owner()||busy;
 }
 function list(items){
  checklist.replaceChildren();
  for(const [key,label] of Object.entries({
   TWILIO_ACCOUNT_SID:"Cuenta Twilio",
   TWILIO_AUTH_TOKEN:"Autenticación de Twilio",
   TWILIO_WHATSAPP_FROM:"Número remitente de WhatsApp",
   TWILIO_WHATSAPP_MODE:"Modo (sandbox o produccion)"
  })){
   const li=document.createElement("li");
   const ok=items?.[key]===true;
   li.textContent=(ok?"✓ ":"○ ")+label+" · "+(ok?"Detectado":"Pendiente");
   li.className=ok?"interfonWhatsappReady":"interfonWhatsappPending";
   checklist.appendChild(li);
  }
 }
 async function invoke(action,extra={}){
  const {data,error}=await sb.functions.invoke("interfon-whatsapp-prueba",{
   body:{accion:action,...extra}
  });
  if(error||!data?.ok){
   let reason=data?.error||error?.message||"No fue posible consultar WhatsApp.";
   if(!data?.error && error?.context?.clone){
    try{const extra=await error.context.clone().json();if(extra?.error)reason=extra.error;
      if(extra?.codigo_twilio)reason+=" (Twilio "+extra.codigo_twilio+")";
      if(extra?.detalle_twilio)reason+=" · "+extra.detalle_twilio;
    }catch(_){}
   }
   throw Error(String(reason).slice(0,280));
  }
  return data;
 }
 async function check(){
  if(!owner()){
   configured=false;status.textContent="Solo Sistema Admin puede probar WhatsApp.";
   controls();return;
  }
  busy=true;configured=false;controls();
  status.textContent="Revisando la preparación de Twilio WhatsApp sin enviar mensajes…";
  try{
   const data=await invoke("estado");
   configured=data.configurado===true;
   list(data.requisitos);
   const remitente=data.remitente_ultimos4?" (remitente terminado en "+data.remitente_ultimos4+")":"";
   status.textContent=!configured
    ?"Faltan configuraciones privadas. La prueba permanecerá bloqueada hasta completar la lista."
    :data.modo==="produccion"
     ?"Número de WhatsApp de la privada configurado"+remitente+". Antes de probar, escribe «Hola» desde tu WhatsApp a ese número para abrir la ventana de 24 horas."
     :"Modo Sandbox"+remitente+". Confirma que tu celular está unido al Sandbox antes de probar; esto no verifica todavía la entrega.";
  }catch(err){
   configured=false;list(null);status.textContent="No se pudo consultar WhatsApp: "+(err?.message||"sin conexión");
  }finally{busy=false;controls();}
 }
 async function sendTest(){
  if(!owner()||busy||!configured||!consent.checked)return;
  const ok=window.confirm(
   "¿Enviar UN mensaje de prueba de Twilio WhatsApp a tu propio celular verificado?\n\n"+
   "Confirma que desde ese mismo celular ya escribiste al número de WhatsApp de la privada (o te uniste al Sandbox). "+
   "Twilio puede cobrar por este mensaje. No se contactará a residentes ni se abrirá el portón."
  );
  if(!ok)return;
  busy=true;controls();status.textContent="Solicitando un mensaje de prueba a Twilio…";
  try{
   const data=await invoke("enviar",{confirmacion:true,sandbox_unido:true});
   readyText.textContent="Solicitud a Twilio registrada; destinatario terminado en "+String(data.ultimos4||"••••")+
    ". Comprueba si llegó a WhatsApp: Twilio todavía no ha confirmado su entrega.";
   status.textContent=readyText.textContent;
  }catch(err){
   status.textContent="No se pudo enviar la prueba: "+(err?.message||"intenta nuevamente");
  }finally{busy=false;controls();}
 }
 consent.addEventListener("change",controls);
 refresh.addEventListener("click",check);
 send.addEventListener("click",sendTest);
 window.cargarInterfonWhatsappDemo=check;
 controls();
})();