// Ventana de registro del celular del residente para el Portero Virtual.
// Aparece UNA SOLA VEZ al entrar a la plataforma (antes de usar Control Digital) si el residente
// no tiene su celular verificado (y su casa tiene lugar). Si elige "Más tarde" ya no vuelve a salir sola.
// Registro cifrado en servidor + verificación por SMS (interfon-verify).
(()=>{
 "use strict";
 let abierto=false,iniciado=false;
 const esResidente=()=>typeof profile!=="undefined"&&profile?.rol==="residente";
 const claveVisto=()=>"interfonRegistroVisto:"+(profile?.id||"");
 function yaVisto(){try{return localStorage.getItem(claveVisto())==="1";}catch(_){return false;}}
 function marcarVisto(){try{localStorage.setItem(claveVisto(),"1");}catch(_){}}

 async function errorDe(error,data,base){
  if(data?.error)return data.error;
  try{const b=await error?.context?.json?.();if(b?.error)return b.error;}catch(_){}
  return error?.message||base;
 }
 function el(tag,props={},...hijos){
  const n=document.createElement(tag);
  for(const [k,v] of Object.entries(props)){
   if(k==="className")n.className=v;else if(k==="text")n.textContent=v;
   else if(k in n)n[k]=v;else n.setAttribute(k,v);
  }
  n.append(...hijos);return n;
 }
 // Esperar a que no haya otra ventana abierta (chat inicial, aviso de cuotas, etc.).
 function otraVentanaAbierta(){
  if(document.querySelector("dialog[open]:not(#interfonRegistroDialog)"))return true;
  return [...document.querySelectorAll(".modal:not(.hidden)")].some(m=>m.offsetParent!==null||getComputedStyle(m).display!=="none");
 }
 function cuandoLibre(fn,intentos=60){
  if(!esResidente())return;
  if(!otraVentanaAbierta())return fn();
  if(intentos>0)setTimeout(()=>cuandoLibre(fn,intentos-1),2000);
 }

 function construir(){
  const d=el("dialog",{id:"interfonRegistroDialog",className:"casaNombreDialog","aria-labelledby":"interfonRegistroTitulo"});
  d.addEventListener("cancel",e=>{e.preventDefault();cerrar();});
  document.body.append(d);
  return d;
 }
 function cerrar(){
  const d=document.getElementById("interfonRegistroDialog");
  if(d?.open)d.close();
  abierto=false;
 }

 function pantallaNumero(d,estado){
  const msg=el("p",{className:"muted",role:"status","aria-live":"polite"});
  const input=el("input",{id:"interfonRegistroNumero",type:"tel",inputMode:"numeric",autocomplete:"tel-national",maxLength:14,placeholder:"Ej. 33 1234 5678",required:true});
  const acepto=el("input",{type:"checkbox",id:"interfonRegistroAcepto",style:"width:22px;height:22px;flex:0 0 22px;margin:2px 0 0;padding:0"});
  const aviso=el("a",{href:"./aviso-privacidad-interfon.html",target:"_blank",rel:"noopener noreferrer",text:"aviso de privacidad"});
  const enviar=el("button",{type:"submit",className:"primary",text:"Registrar y enviar código"});
  const luego=el("button",{type:"button",text:"Más tarde"});
  const form=el("form",{},
   el("h2",{id:"interfonRegistroTitulo",text:"📞 Registra tu celular"}),
   el("p",{text:"Cuando llegue un repartidor o una visita al Portero Virtual, te llamaremos a este celular para que puedas abrirle el portón o rechazar la visita desde tu teléfono."}),
   el("p",{className:"muted",text:"Casa "+(estado.casa||"")+" · Te enviaremos un código por SMS para confirmar que el número es tuyo. Solo se muestran los últimos 4 dígitos."}),
   el("label",{htmlFor:"interfonRegistroNumero",text:"Tu celular (10 dígitos)"}),
   input,
   el("label",{htmlFor:"interfonRegistroAcepto",style:"display:flex;gap:10px;align-items:flex-start;margin-top:12px;font-weight:500"},
    acepto,el("span",{},"Confirmo que este celular es mío y acepto recibir llamadas del Portero Virtual según el ",aviso,".")),
   msg,
   el("div",{className:"actions",style:"margin-top:14px"},luego,enviar)
  );
  luego.addEventListener("click",cerrar);
  form.addEventListener("submit",async e=>{
   e.preventDefault();
   const digitos=input.value.replace(/\D/g,"").replace(/^52(?=\d{10}$)/,"");
   if(!/^[1-9]\d{9}$/.test(digitos)){msg.textContent="Escribe tu celular de 10 dígitos.";input.focus();return;}
   if(!acepto.checked){msg.textContent="Marca la casilla para confirmar que el celular es tuyo.";return;}
   enviar.disabled=true;luego.disabled=true;msg.textContent="Guardando tu número de forma cifrada…";
   try{
    const {data,error}=await sb.rpc("interfon_residente_registrar",{p_numero:digitos,p_consentimiento:true});
    if(error||!data?.ok)throw Error(error?.message||"No se pudo guardar tu número.");
    msg.textContent="Enviando código por SMS…";
    const enviado=await enviarCodigo(data.slot);
    pantallaCodigo(d,{slot:data.slot,ultimos4:data.ultimos4,casa:estado.casa},enviado);
   }catch(err){msg.textContent=err?.message||"No se pudo completar. Intenta de nuevo.";enviar.disabled=false;luego.disabled=false;}
  });
  d.replaceChildren(form);
  setTimeout(()=>input.focus(),50);
 }

 async function enviarCodigo(slot){
  const {data,error}=await sb.functions.invoke("interfon-verify",{body:{accion:"enviar",slot,confirmacion:true}});
  if(error||!data?.ok)return {ok:false,error:await errorDe(error,data,"No se pudo enviar el SMS.")};
  return {ok:true};
 }

 function pantallaCodigo(d,estado,envio){
  const msg=el("p",{className:"muted",role:"status","aria-live":"polite"});
  const input=el("input",{id:"interfonRegistroCodigo",inputMode:"numeric",autocomplete:"one-time-code",maxLength:6,placeholder:"6 dígitos",required:true});
  const verificar=el("button",{type:"submit",className:"primary",text:"Verificar"});
  const reenviar=el("button",{type:"button",text:envio?"Reenviar código":"Enviar código"});
  const cambiar=el("button",{type:"button",text:"Cambiar número"});
  const luego=el("button",{type:"button",text:"Más tarde"});
  const form=el("form",{},
   el("h2",{id:"interfonRegistroTitulo",text:"📞 Verifica tu celular"}),
   el("p",{text:envio?.ok
    ?"Te enviamos un código por SMS al celular terminado en "+(estado.ultimos4||"••••")+". Escríbelo aquí."
    :"Tu celular terminado en "+(estado.ultimos4||"••••")+" está registrado pero falta verificarlo. Pide un código por SMS."}),
   el("label",{htmlFor:"interfonRegistroCodigo",text:"Código de verificación"}),
   input,msg,
   el("div",{className:"actions",style:"margin-top:14px"},luego,cambiar,reenviar,verificar)
  );
  if(envio&&!envio.ok)msg.textContent=envio.error;
  luego.addEventListener("click",cerrar);
  cambiar.addEventListener("click",()=>pantallaNumero(d,estado));
  let espera=0;
  reenviar.addEventListener("click",async()=>{
   if(Date.now()<espera){msg.textContent="Espera un minuto antes de pedir otro código.";return;}
   reenviar.disabled=true;msg.textContent="Enviando código…";
   const r=await enviarCodigo(estado.slot);
   msg.textContent=r.ok?"Código enviado al celular terminado en "+(estado.ultimos4||"••••")+".":r.error;
   if(r.ok){espera=Date.now()+60000;reenviar.textContent="Reenviar código";}
   reenviar.disabled=false;
  });
  form.addEventListener("submit",async e=>{
   e.preventDefault();
   const codigo=input.value.replace(/\D/g,"");
   if(!/^\d{6}$/.test(codigo)){msg.textContent="Escribe los 6 dígitos del SMS.";input.focus();return;}
   verificar.disabled=true;msg.textContent="Verificando…";
   try{
    const {data,error}=await sb.functions.invoke("interfon-verify",{body:{accion:"comprobar",slot:estado.slot,codigo}});
    if(error||data?.verificado!==true)throw Error(await errorDe(error,data,"Código incorrecto o vencido."));
    pantallaListo(d,estado);
   }catch(err){msg.textContent=err?.message||"No se pudo verificar.";verificar.disabled=false;}
  });
  d.replaceChildren(form);
  setTimeout(()=>input.focus(),50);
 }

 // Botón "📞 Registrar mi celular" en Control Digital: visible solo mientras falte registrarlo.
 function actualizarBoton(mostrar){
  const b=document.getElementById("interfonRegistroBtn");
  if(b)b.classList.toggle("hidden",!(mostrar===true&&esResidente()));
 }

 function pantallaListo(d,estado){
  actualizarBoton(false);
  const ok=el("button",{type:"button",className:"primary",text:"Entendido"});
  ok.addEventListener("click",cerrar);
  d.replaceChildren(
   el("h2",{id:"interfonRegistroTitulo",text:"✅ Celular verificado"}),
   el("p",{text:"Listo. Cuando alguien llegue al Portero Virtual para tu casa, te llamaremos al celular terminado en "+(estado.ultimos4||"••••")+"."}),
   el("p",{className:"muted",text:"En la llamada marca 1 y luego 9 para abrir el portón, o 2 para rechazar la visita."}),
   el("div",{className:"actions",style:"margin-top:14px"},ok)
  );
  ok.focus();
 }

 // forzar=true: abrir aunque ya se haya mostrado (p. ej. desde un botón).
 async function abrir(forzar=false){
  if(abierto||!esResidente())return;
  let estado;
  try{
   const {data,error}=await sb.rpc("interfon_residente_registro_estado");
   if(error||!data?.ok)return;
   estado=data;
  }catch(_){return;}
  actualizarBoton(estado.mostrar);
  if(estado.mostrar!==true||!esResidente())return;
  if(forzar!==true&&yaVisto())return;
  cuandoLibre(()=>{
   if(abierto||!esResidente())return;
   const d=document.getElementById("interfonRegistroDialog")||construir();
   abierto=true;
   marcarVisto();
   if(estado.pendiente)pantallaCodigo(d,estado,null);else pantallaNumero(d,estado);
   try{d.showModal();}catch(_){d.setAttribute("open","");}
  });
 }

 window.interfonRegistroResidenteIniciar=()=>{
  if(iniciado||!esResidente())return;
  iniciado=true;
  setTimeout(abrir,1500);
 };
 window.interfonRegistroResidenteAbrir=()=>abrir(true);
})();
