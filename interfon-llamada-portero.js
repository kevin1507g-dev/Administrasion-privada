// Portero Virtual: el único botón es «Llamar al residente». Pide a Twilio un aviso de voz al teléfono
// de la casa (principal y luego respaldo; si la casa no tiene teléfono, a Sistema Admin).
// El residente abre con 1 (+9 para confirmar) o rechaza con 2. Al pulsar, el formulario se vacía y el
// resultado se muestra en grande. Si se abrió, el visitante confirma su salida y se notifica a la casa.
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

 // Solo queda el botón de llamada: se ocultan «Verificar y continuar» y el flujo de código/IA.
 const autorizacion=$("porteroAutorizacion");
 if(autorizacion){autorizacion.required=false;autorizacion.classList.add("hidden");form.querySelector('label[for="porteroAutorizacion"]')?.classList.add("hidden");}
 for(const id of ["porteroEnviar","porteroCodigoGrupo","porteroPedirConfirmacion","porteroEstado"])$(id)?.classList.add("hidden");
 for(const p of form.querySelectorAll("p.portero-small"))if(/revisión automatizada por IA/.test(p.textContent))p.classList.add("hidden");

 const estilo=document.createElement("style");
 estilo.textContent=`
#porteroResultado{margin-top:16px;padding:20px 16px;border-radius:16px;border:2px solid #334155;text-align:center}
#porteroResultado[hidden]{display:none}
#porteroResultado .pr-titulo{font-size:30px;font-weight:900;line-height:1.15;margin:0 0 10px}
#porteroResultado .pr-texto{font-size:17px;line-height:1.5;margin:0}
#porteroResultado.pr-espera{border-color:#38bdf8;background:#0c2235}
#porteroResultado.pr-ok{border-color:#22c55e;background:#052e16}
#porteroResultado.pr-ok .pr-titulo{color:#4ade80;font-size:34px}
#porteroResultado.pr-no{border-color:#ef4444;background:#3b0a0a}
#porteroResultado.pr-no .pr-titulo{color:#f87171;font-size:34px}
#porteroResultado.pr-aviso{border-color:#f59e0b;background:#2d1d04}
#porteroResultado.pr-aviso .pr-titulo{color:#fbbf24}
#porteroResultado .pr-salida{margin-top:16px}
#porteroResultado .pr-salida-estado{margin:10px 0 0;font-size:15px}`;
 document.head.append(estilo);

 const boton=document.createElement("button");
 boton.type="button";boton.id="porteroLlamarResidente";boton.className="primary";
 boton.textContent="📞 Llamar al residente";
 boton.style.marginTop="18px";boton.style.fontSize="18px";
 const nota=document.createElement("p");
 nota.className="muted portero-small";
 nota.textContent="El residente recibirá una llamada y podrá abrirte el portón o rechazar la visita desde su teléfono.";
 const panel=document.createElement("div");
 panel.id="porteroResultado";panel.hidden=true;
 panel.setAttribute("role","status");panel.setAttribute("aria-live","polite");
 const titulo=document.createElement("p");titulo.className="pr-titulo";
 const texto=document.createElement("p");texto.className="pr-texto";
 const salida=document.createElement("button");
 salida.type="button";salida.className="primary pr-salida";salida.hidden=true;
 salida.textContent="✅ Ya estoy fuera de la privada";
 const salidaEstado=document.createElement("p");salidaEstado.className="muted pr-salida-estado";
 panel.append(titulo,texto,salida,salidaEstado);
 enviar.after(boton,nota,panel);

 const ESTADOS={
  llamando_principal:["pr-espera","📞 Llamando…","Estamos llamando al residente de la casa {casa}. Espera aquí su respuesta."],
  llamando_respaldo:["pr-espera","📞 Llamando…","No contestó el primer teléfono. Llamando al segundo número de la casa {casa}…"],
  entregado:["pr-aviso","⏳ Sin respuesta","El residente escuchó el aviso pero no marcó ninguna opción. Si no te abren, intenta de nuevo en un par de minutos."],
  confirmado:["pr-aviso","⏳ Sin respuesta","El residente recibió el aviso pero no marcó ninguna opción. Intenta de nuevo en un par de minutos."],
  rechazado:["pr-no","❌ ACCESO NEGADO","El residente rechazó la visita. No se dará acceso con esta solicitud."],
  abierto:["pr-ok","✅ ACCESO AUTORIZADO","El portón se abrirá en modo paquetería por unos minutos. Pasa con precaución y espera a que abra por completo. Cuando termines y estés fuera, presiona el botón de abajo."],
  apertura_fallida:["pr-no","⚠️ PORTÓN NO DISPONIBLE","El residente autorizó tu acceso, pero el portón no puede abrirse en este momento. Intenta de nuevo en unos minutos."],
  sin_respuesta:["pr-aviso","📵 No contestaron","No fue posible contactar al residente por teléfono. Intenta de nuevo en un par de minutos."],
  error:["pr-aviso","⚠️ No se completó la llamada","Intenta de nuevo en un par de minutos."],
  fuera_servicio:["pr-aviso","⛔ Fuera de servicio","El portero virtual está fuera de servicio."]
 };
 let ocupado=false,timer=null,vence=0,admin=false,casaActual="",llamadaId=null,salidaHasta=0;
 const paraAdmin=t=>admin?t.replace(/El residente/g,"Administración").replace(/el residente/g,"Administración").replace(/al residente/g,"a Administración"):t;
 function mostrar(clase,tit,txt){
  panel.hidden=false;panel.className=clase;
  titulo.textContent=tit;texto.textContent=paraAdmin(txt.replace("{casa}",casaActual));
 }
 function mostrarEstado(e){
  const d=ESTADOS[e];if(!d)return false;
  if(admin&&e.startsWith("llamando"))mostrar("pr-espera","📞 Llamando a Administración…","La casa "+casaActual+" no tiene teléfono registrado. Estamos llamando a Administración; espera aquí su respuesta.");
  else mostrar(d[0],d[1],d[2]);
  salida.hidden=e!=="abierto";
  if(e==="abierto"&&!salidaHasta){salidaHasta=Date.now()+14*60000;salida.disabled=false;salidaEstado.textContent="";}
  return true;
 }
 function detener(){if(timer)clearTimeout(timer);timer=null;ocupado=false;boton.disabled=false;}

 async function consultar(id){
  timer=null;
  if(Date.now()>vence){mostrar("pr-aviso","⏳ Sin respuesta","La llamada sigue en proceso. Si nadie responde, intenta de nuevo en un par de minutos.");detener();return;}
  try{
   const {data}=await sb.functions.invoke("interfon-llamar-residente",{body:{accion:"estado",id}});
   if(data?.ok&&ESTADOS[data.estado]){
    if(data.para_admin===true)admin=true;
    mostrarEstado(data.estado);
    if(!String(data.estado).startsWith("llamando")){detener();return;}
   }
  }catch(_){}
  timer=setTimeout(()=>consultar(id),3000);
 }

 async function errorDe(error,data){
  if(data?.error)return data.error;
  try{const b=await error?.context?.json?.();if(b?.error)return b.error;}catch(_){}
  return "No se pudo llamar al residente. Intenta de nuevo en un par de minutos.";
 }
 function vaciarFormulario(){
  for(const c of [casa,empresa,nombre,motivo])c.value="";
  tipo.selectedIndex=0;
 }

 async function llamar(){
  if(ocupado)return;
  for(const c of campos){if(!c.checkValidity()){c.reportValidity();return;}}
  if(!/^(4[0-9]|5[0-9]|6[0-6])$/.test(casa.value.trim())){casa.reportValidity();return;}
  ocupado=true;boton.disabled=true;admin=false;llamadaId=null;salidaHasta=0;salida.hidden=true;salidaEstado.textContent="";
  casaActual=casa.value.trim();
  mostrar("pr-espera","📞 Preparando llamada…","Casa {casa}. Espera un momento.");
  try{
   const {data,error}=await sb.functions.invoke("interfon-llamar-residente",{body:{
    accion:"iniciar",casa:casaActual,tipo:tipo.value,
    nombre:nombre.value,empresa:empresa.value,motivo:motivo.value
   }});
   if(error||!data?.ok||!data.id){mostrar("pr-aviso","⚠️ No se pudo llamar",await errorDe(error,data));detener();return;}
   vaciarFormulario();
   llamadaId=data.id;admin=data.para_admin===true;
   mostrarEstado(data.estado)||mostrarEstado("llamando_principal");
   panel.scrollIntoView({behavior:"smooth",block:"center"});
   vence=Date.now()+300000;
   timer=setTimeout(()=>consultar(data.id),3000);
  }catch(_){mostrar("pr-aviso","⚠️ Sin conexión","Revisa tu conexión e intenta de nuevo.");detener();}
 }
 boton.addEventListener("click",llamar);
 // Enter en el formulario también llama (ya no existe «Verificar y continuar»).
 form.onsubmit=e=>{e.preventDefault();llamar();};

 salida.addEventListener("click",async()=>{
  if(!llamadaId||salida.disabled)return;
  if(Date.now()>salidaHasta){salidaEstado.textContent="Terminó el plazo para confirmar tu salida.";salida.disabled=true;return;}
  salida.disabled=true;salidaEstado.textContent="Registrando tu salida…";
  try{
   const {data,error}=await sb.functions.invoke("interfon-llamar-residente",{body:{accion:"salida",id:llamadaId}});
   if(error||!data?.ok)throw Error(await errorDe(error,data));
   salida.hidden=true;
   mostrar("pr-ok","🚪 SALIDA REGISTRADA","Gracias. Avisamos a "+(admin?"Administración y a ":"")+"la casa que ya saliste de la privada.");
   salidaEstado.textContent="";
  }catch(err){salidaEstado.textContent=err?.message||"No se pudo registrar tu salida.";salida.disabled=false;}
 });
 casa.addEventListener("input",()=>{if(!ocupado&&!llamadaId)panel.hidden=true;});
 window.addEventListener("pagehide",()=>{if(timer)clearTimeout(timer);});
})();
