// Portero Virtual: botón «Llamar al residente». Pide a Twilio un aviso de voz al teléfono
// de la casa (principal y luego respaldo). El residente abre con 1 (+9 para confirmar) o rechaza con 2.
// La apertura la decide el servidor; esta página nunca ve números ni abre nada por sí misma.
(()=>{
 "use strict";
 if(new URLSearchParams(location.search).get("simulacion")==="voz")return;
 const form=document.getElementById("porteroForm");
 const enviar=document.getElementById("porteroEnviar");
 if(!form||!enviar||typeof sb==="undefined")return;
 const $=id=>document.getElementById(id);
 const campos=["porteroCasa","porteroTipo","porteroEmpresa","porteroNombre","porteroMensaje"].map($);
 if(campos.some(c=>!c))return;
 const [casa,tipo,empresa,nombre,motivo]=campos;

 const boton=document.createElement("button");
 boton.type="button";boton.id="porteroLlamarResidente";
 boton.textContent="📞 Llamar al residente";
 boton.style.marginTop="10px";
 const estado=document.createElement("p");
 estado.id="porteroLlamadaEstado";estado.className="portero-status";
 estado.setAttribute("role","status");estado.setAttribute("aria-live","polite");estado.hidden=true;
 const nota=document.createElement("p");
 nota.className="muted portero-small";
 nota.textContent="El residente recibirá una llamada y podrá abrirte el portón o rechazar la visita desde su teléfono.";
 enviar.after(boton,estado,nota);

 const TEXTOS={
  llamando_principal:"📞 Llamando al residente…",
  llamando_respaldo:"📞 No contestó el primer teléfono. Llamando al segundo número…",
  entregado:"✅ El residente recibió el aviso por teléfono. Espera su respuesta o usa «Verificar y continuar».",
  confirmado:"✅ El residente confirmó que recibió el aviso. Espera su respuesta o usa «Verificar y continuar».",
  rechazado:"❌ El residente rechazó la visita por teléfono. No se dará acceso con esta solicitud.",
  abierto:"✅ El residente autorizó tu acceso. El portón se abrirá en modo paquetería por unos minutos. Pasa con precaución y espera a que abra por completo.",
  apertura_fallida:"El residente autorizó tu acceso, pero el portón no está disponible en este momento. Usa «Verificar y continuar».",
  sin_respuesta:"No fue posible contactar al residente por teléfono. Usa «Verificar y continuar» para solicitar acceso.",
  error:"No se pudo completar la llamada. Usa «Verificar y continuar».",
  fuera_servicio:"El portero virtual está fuera de servicio."
 };
 let ocupado=false,timer=null,vence=0,admin=false;
 const mostrar=t=>{estado.hidden=false;estado.textContent=t;};
 // Si la casa no tiene teléfono registrado, la llamada se transfiere a Sistema Admin.
 const texto=e=>{
  if(!admin)return TEXTOS[e];
  if(e==="llamando_principal"||e==="llamando_respaldo")return "📞 Esta casa no tiene teléfono registrado. Llamando a Administración…";
  return TEXTOS[e]?.replace(/El residente/g,"Administración").replace(/el residente/g,"Administración").replace(/al residente/g,"a Administración");
 };
 function detener(){if(timer)clearTimeout(timer);timer=null;ocupado=false;boton.disabled=false;}

 async function consultar(id){
  timer=null;
  if(Date.now()>vence){mostrar("La llamada sigue en proceso. Si nadie responde, usa «Verificar y continuar».");detener();return;}
  try{
   const {data}=await sb.functions.invoke("interfon-llamar-residente",{body:{accion:"estado",id}});
   if(data?.ok&&TEXTOS[data.estado]){
    if(data.para_admin===true)admin=true;
    mostrar(texto(data.estado));
    if(!String(data.estado).startsWith("llamando")){detener();return;}
   }
  }catch(_){}
  timer=setTimeout(()=>consultar(id),3000);
 }

 async function errorDe(error,data){
  if(data?.error)return data.error;
  try{const b=await error?.context?.json?.();if(b?.error)return b.error;}catch(_){}
  return "No se pudo llamar al residente. Usa «Verificar y continuar».";
 }

 boton.addEventListener("click",async()=>{
  if(ocupado)return;
  for(const c of campos){if(!c.checkValidity()){c.reportValidity();return;}}
  if(!/^(4[0-9]|5[0-9]|6[0-6])$/.test(casa.value.trim())){casa.reportValidity();return;}
  ocupado=true;boton.disabled=true;admin=false;
  mostrar("Preparando llamada al residente de la casa "+casa.value.trim()+"…");
  try{
   const {data,error}=await sb.functions.invoke("interfon-llamar-residente",{body:{
    accion:"iniciar",casa:casa.value.trim(),tipo:tipo.value,
    nombre:nombre.value,empresa:empresa.value,motivo:motivo.value
   }});
   if(error||!data?.ok||!data.id){mostrar(await errorDe(error,data));detener();return;}
   admin=data.para_admin===true;
   mostrar(texto(data.estado)||texto("llamando_principal"));
   vence=Date.now()+300000;
   timer=setTimeout(()=>consultar(data.id),3000);
  }catch(_){mostrar("Sin conexión. Intenta de nuevo.");detener();}
 });
 casa.addEventListener("input",()=>{if(!ocupado)estado.hidden=true;});
 window.addEventListener("pagehide",()=>{if(timer)clearTimeout(timer);});
})();
