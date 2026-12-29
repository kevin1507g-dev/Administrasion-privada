// Directorio del futuro interfón. Números privados en el servidor; solo últimos 4 dígitos al cliente.
// En esta fase solo Sistema Admin puede registrar su propio teléfono, cifrado y pendiente de verificación. Residentes continúan sin captura.
(()=>{
 "use strict";
 const el=id=>document.getElementById(id);
 const section=el("interfonTelefonos");
 if(!section)return;
 const status=el("interfonTelEstado");
 const area=el("interfonTelArea");
 const heading=el("interfonTelTitulo");
 const destination=el("interfonTelDestino");
 const list=el("interfonTelLista");
 const form=el("interfonTelFormulario");
 const slot=el("interfonTelSlot");
 const tipo=el("interfonTelTipo");
 const numero=el("interfonTelNumero");
 const pais=window.telefonoPaises(el("interfonTelPais")),paisCampo=el("interfonTelPaisCampo");
 const consent=el("interfonTelConsentimiento");
 const save=el("interfonTelGuardar");
 const refresh=el("interfonTelActualizar");
 let last=null,working=false,verifyReady=false;
 const allowed=()=>typeof profile!=="undefined"&&profile&&["residente","owner"].includes(profile.rol);
 const prettySlot=s=>s==="principal"?"Teléfono principal":s==="respaldo"?"Teléfono de respaldo":"Sistema Admin";
 const esHabilitado=()=>Boolean(last?.captura_habilitada);
 // Estados Unidos (+1) solo para el celular de Sistema Admin; los residentes registran números de México.
 const esOwner=()=>typeof profile!=="undefined"&&profile?.rol==="owner";
 const numeroE164=()=>window.telefonoE164(esOwner()?pais.value:"mx",numero.value);
 function habilitarFormulario(){
   const disabled=working||!esHabilitado()||!allowed();
   paisCampo.classList.toggle("hidden",!esOwner());if(!esOwner())pais.value="mx";
   slot.disabled=disabled;tipo.disabled=disabled;numero.disabled=disabled;consent.disabled=disabled;pais.disabled=disabled;
   save.disabled=disabled||!numeroE164()||!consent.checked;
 }
 function showList(items){
   list.replaceChildren();
   const targets=last?.destino==="sistema_admin"?["sistema_admin"]:["principal","respaldo"];
   for(const key of targets){
     const item=(Array.isArray(items)?items:[]).find(x=>x.slot===key);
     const row=document.createElement("div");
     row.className="card";
     row.style.cssText="padding:12px;display:flex;gap:10px;justify-content:space-between;align-items:center;flex-wrap:wrap";
     const detail=document.createElement("div");
     const title=document.createElement("strong");title.textContent=prettySlot(key);
     const description=document.createElement("p");description.className="muted";description.style.margin="4px 0 0";
     description.textContent=item
       ? ((item.tipo==="fijo"?"Fijo":"Celular")+" · •••• "+String(item.ultimos4||"")+
          (item.verificado?" · Verificado":(item.origen_registro==="sistema_admin"?" · Autorización administrativa registrada; sin verificación SMS":" · Pendiente de verificación")))
       : "Todavía no hay número registrado";
     detail.append(title,description);
     row.append(detail);
     if(item && !item.verificado && item.tipo==="movil"){
       const panel=document.createElement("div");
       panel.style.cssText="display:flex;flex-direction:column;gap:9px;width:100%;margin-top:10px";
       const info=document.createElement("p");
       info.className="muted";
       info.textContent=verifyReady
        ? "Verifica este celular por SMS. El código llegará únicamente al número registrado."
        : "Para activar el envío de códigos, conecta primero Twilio Verify en Supabase; el SMS aún no está disponible.";
       const send=document.createElement("button");
       send.type="button";send.className="primary";send.textContent="📲 Enviar código";
       send.disabled=!verifyReady||working;
       send.style.width="fit-content";
       const checkRow=document.createElement("div");
       checkRow.style.cssText="display:flex;gap:8px;align-items:center;flex-wrap:wrap";
       const input=document.createElement("input");
       input.type="text";input.inputMode="numeric";input.autocomplete="one-time-code";
       input.placeholder="Código de 6 dígitos";input.maxLength=6;
       input.setAttribute("aria-label","Código de verificación SMS de seis dígitos");
       input.disabled=!verifyReady;
       input.style.cssText="max-width:220px;min-width:150px";
       const confirm=document.createElement("button");
       confirm.type="button";confirm.textContent="✅ Verificar código";
       confirm.disabled=true;
       confirm.style.width="fit-content";
       const message=document.createElement("p");
       message.className="muted";message.setAttribute("role","status");
       input.addEventListener("input",()=>{
         input.value=input.value.replace(/\D/g,"").slice(0,6);
         confirm.disabled=!verifyReady||working||input.value.length!==6;
       });
       async function invokeVerify(accion){
         if(working||!verifyReady||!allowed()||!panel.isConnected)return;
         if(accion==="enviar"&&last?.destino==="casa"&&!window.confirm("¿Confirmas que eres titular del celular terminado en "+String(item.ultimos4||"")+" y deseas recibir un SMS de verificación?"))return;
         working=true;send.disabled=true;confirm.disabled=true;
         message.textContent=accion==="enviar"?"Solicitando SMS…":"Comprobando código…";
         try{
           const payload={accion,slot:key,confirmacion:accion==="enviar"};
           if(accion==="comprobar")payload.codigo=input.value;
           const {data,error}=await sb.functions.invoke("interfon-verify",{body:payload});
           if(error||!data?.ok){
             let detail=data?.error;
             if(!detail && error?.context?.json){
               try{const body=await error.context.json();detail=body?.error;}catch(_){}
             }
             throw Error(detail||"No se pudo verificar. Revisa la conexión de Twilio.");
           }
           if(accion==="comprobar"){
             message.textContent="¡Número verificado correctamente! Las llamadas aún están desactivadas.";
             await load();
           }else{
             message.textContent="Código enviado al celular terminado en "+(data.ultimos4||"••••")+".";
             input.focus();
           }
         }catch(err){
           message.textContent=err?.message||"Hubo un problema con la verificación.";
         }finally{
           working=false;
           send.disabled=!verifyReady;
           confirm.disabled=!verifyReady||input.value.length!==6;
           habilitarFormulario();
         }
       }
       send.addEventListener("click",()=>invokeVerify("enviar"));
       confirm.addEventListener("click",()=>invokeVerify("comprobar"));
       checkRow.append(input,confirm);
       panel.append(info,send,checkRow,message);
       row.append(panel);
     }
     if(item){
       const erase=document.createElement("button");
       erase.type="button";erase.textContent="Eliminar";
       erase.style.width="auto";
       erase.disabled=working;
       erase.addEventListener("click",async()=>{
         if(working||!window.confirm("¿Eliminar el número de "+prettySlot(key)+" del directorio del interfón?"))return;
         working=true;habilitarFormulario();status.textContent="Eliminando teléfono…";
         try{
           const {data,error}=await sb.rpc("interfon_eliminar_telefono",{p_slot:key});
           if(error||!data?.ok)throw Error(error?.message||"No se pudo eliminar.");
           await load();
         }catch(err){status.textContent="No fue posible eliminar: "+(err?.message||"intenta nuevamente");}
         finally{working=false;habilitarFormulario();}
       });
       row.append(erase);
     }
     list.append(row);
   }
 }
 async function load(){
   if(!allowed()){
     area.classList.add("hidden");
     status.textContent="El directorio corresponde a los residentes de cada casa o a Sistema Admin.";
     return;
   }
   status.textContent="Consultando la configuración privada del interfón…";
   try{
     const {data,error}=await sb.rpc("interfon_mis_telefonos");
     if(error||!data?.ok)throw Error(error?.message||"No fue posible consultar los teléfonos.");
     last=data;
     area.classList.remove("hidden");
     if(data.destino==="sistema_admin"){
       heading.textContent="📞 Teléfono de Sistema Admin";
       destination.textContent="Contacto de respaldo del condominio · visible únicamente como número enmascarado";
       slot.replaceChildren(new Option("Teléfono de Sistema Admin","sistema_admin"));
     }else{
       heading.textContent="📞 Teléfonos de mi casa";
       destination.textContent="Casa "+String(data.casa||"—")+" · principal y respaldo";
       if(slot.options.length!==2||slot.options[0].value!=="principal"){
         slot.replaceChildren(new Option("Teléfono principal","principal"),new Option("Teléfono de respaldo","respaldo"));
       }
     }
     verifyReady=false;
     if((data.telefonos||[]).some(t=>t.tipo==="movil" && !t.verificado)){
       try{
         const {data:check,error:checkError}=await sb.functions.invoke("interfon-verify",{body:{accion:"estado"}});
         verifyReady=!checkError && check?.ok===true && check?.configurado===true;
       }catch(_){verifyReady=false;}
     }
     showList(data.telefonos);
     if(data.destino==="casa"&&profile?.rol==="residente"){
       const panel=document.createElement("section");panel.className="card";panel.style.cssText="padding:14px;display:grid;gap:10px";
       const title=document.createElement("h3");title.textContent="Aviso de privacidad y autorización de llamadas";
       const info=document.createElement("p");info.className="muted";info.textContent="Consultando estado del aviso…";info.setAttribute("role","status");
       const link=document.createElement("a");link.href="./aviso-privacidad-interfon.html";link.target="_blank";link.rel="noopener noreferrer";link.textContent="Consultar aviso de privacidad";
       const lectura=document.createElement("div");lectura.style.cssText="display:grid;gap:8px";
       const lecturaEstado=document.createElement("p");lecturaEstado.className="muted";lecturaEstado.setAttribute("role","status");lecturaEstado.textContent="Consultando lectura del aviso institucional…";
       const lecturaCheck=document.createElement("input");lecturaCheck.type="checkbox";lecturaCheck.disabled=true;
       const lecturaLabel=document.createElement("label");lecturaLabel.append(lecturaCheck,document.createTextNode(" He leído el aviso institucional de privacidad."));
       const lecturaBoton=document.createElement("button");lecturaBoton.type="button";lecturaBoton.className="primary";lecturaBoton.textContent="Aceptar aviso de privacidad";lecturaBoton.disabled=true;
       lectura.append(lecturaEstado,lecturaLabel,lecturaBoton);
       panel.append(title,link,lectura,info);list.prepend(panel);
       async function consultarLectura(confirmar=false){
         if(!panel.isConnected||!allowed()||profile?.rol!=="residente")return;
         lecturaBoton.disabled=true;lecturaCheck.disabled=true;
         try{
           const {data:res,error}=await sb.rpc("interfon_aviso_lectura",{p_confirmar:confirmar});
           if(!panel.isConnected||!allowed()||profile?.rol!=="residente")return;
           if(error||!res?.ok)throw Error(error?.message||"No se pudo consultar.");
           if(res.lectura_confirmada){
             lecturaEstado.textContent="Aviso institucional versión "+res.version+": lectura registrada.";
             lecturaCheck.checked=true;lecturaLabel.hidden=true;lecturaBoton.hidden=true;
           }else{
             lecturaEstado.textContent="Aviso institucional versión "+res.version+": confirma que lo has leído. Este registro no autoriza llamadas.";
             lecturaCheck.disabled=false;lecturaBoton.disabled=!lecturaCheck.checked;
           }
         }catch(_){lecturaEstado.textContent="No se pudo registrar o consultar la lectura. Actualiza el panel para reintentar.";}
       }
       lecturaCheck.addEventListener("change",()=>{lecturaBoton.disabled=lecturaCheck.disabled||!lecturaCheck.checked;});
       lecturaBoton.addEventListener("click",()=>{if(!lecturaBoton.disabled&&lecturaCheck.checked)consultarLectura(true);});
       void consultarLectura();
       try{
         const {data:priv,error:privError}=await sb.rpc("interfon_residente_estado_consentimiento");
         if(!panel.isConnected||!allowed()||profile?.rol!=="residente")return;
         if(privError||!priv?.ok)throw Error("No disponible");
         info.textContent=priv.aviso_aprobado?"Consulta el aviso vigente. Autoriza únicamente llamadas a un número del que seas titular. No se permiten aperturas telefónicas.":"Puedes marcar las casillas y guardar una solicitud de llamadas. La solicitud no activa el servicio; falta confirmar el consentimiento definitivo.";
         const {data:pend,error:pendError}=await sb.rpc("interfon_residente_solicitud_llamadas",{p_accion:"estado"});
         if(!panel.isConnected||!allowed()||profile?.rol!=="residente")return;
         if(pendError||!pend?.ok)throw Error("No se pudieron consultar solicitudes");
         for(const tel of (Array.isArray(priv.telefonos)?priv.telefonos:[])){
           if(!["principal","respaldo"].includes(tel.slot))continue;
           const item=document.createElement("div");item.style.cssText="display:grid;gap:6px;border-top:1px solid #64748b;padding-top:8px";
           const solicitado=(pend.solicitudes||[]).includes(tel.slot);
           const label=document.createElement("strong");label.textContent=prettySlot(tel.slot)+" · "+(tel.consentimiento_vigente?"Consentimiento registrado":tel.verificado?"Pendiente de consentimiento":"Pendiente de confirmar número");
           item.append(label);
           const read=document.createElement("input");read.type="checkbox";
           const allow=document.createElement("input");allow.type="checkbox";
           const readLabel=document.createElement("label");readLabel.append(read,document.createTextNode(" He leído el aviso vigente."));
           const allowLabel=document.createElement("label");allowLabel.append(allow,document.createTextNode(" Soy titular de este número y autorizo recibir llamadas del interfón."));
           const accept=document.createElement("button");accept.type="button";accept.className="primary";accept.textContent="Aceptar y guardar";
           const finalDisponible=priv.aviso_aprobado===true&&tel.verificado===true;
           const eligible=!tel.consentimiento_vigente&&(finalDisponible||!solicitado);
           if(!finalDisponible){
             readLabel.lastChild.textContent=" He leído el aviso institucional de privacidad.";
             allowLabel.lastChild.textContent=" Soy titular de este número y deseo recibir llamadas cuando el servicio esté disponible.";
             accept.textContent="Guardar solicitud";
             const aclaracion=document.createElement("p");aclaracion.className="muted";
             aclaracion.textContent=solicitado?"Solicitud guardada. "+(tel.verificado?"Pendiente del aviso definitivo.":"Pendiente de verificar el teléfono y del aviso definitivo."):"Puedes registrar tu interés ahora. No habilita llamadas; después deberás confirmar el consentimiento definitivo.";
             item.append(aclaracion);
           }
           function check(){accept.disabled=!eligible||working||!read.checked||!allow.checked;}
           async function saveConsent(yes){
             if(working||!panel.isConnected||profile?.rol!=="residente")return;
             if(yes&&(!eligible||!read.checked||!allow.checked))return;
             if(!yes&&!window.confirm("¿Retirar la solicitud o el consentimiento para recibir llamadas en este número?"))return;
             working=true;check();info.textContent="Guardando…";
             try{
               const esDefinitivo=yes?finalDisponible:tel.consentimiento_registrado;
               const {data:result,error}=esDefinitivo
                 ?await sb.rpc("interfon_residente_consentimiento",{p_slot:tel.slot,p_acepta:yes,p_version:priv.version??null})
                 :await sb.rpc("interfon_residente_solicitud_llamadas",{p_slot:tel.slot,p_accion:yes?"solicitar":"retirar"});

               if(error||!result?.ok)throw Error(error?.message||"No se pudo guardar.");
               working=false;await load();
             }catch(err){info.textContent=err?.message||"No se pudo guardar.";}
             finally{working=false;check();habilitarFormulario();}
           }
           read.disabled=!eligible;allow.disabled=!eligible;read.addEventListener("change",check);allow.addEventListener("change",check);accept.addEventListener("click",()=>saveConsent(true));check();
           if(!tel.consentimiento_vigente&&(finalDisponible||!solicitado))item.append(readLabel,allowLabel,accept);
           if(tel.consentimiento_registrado||solicitado){
             const revoke=document.createElement("button");revoke.type="button";revoke.textContent=tel.consentimiento_registrado?"Retirar consentimiento":"Retirar solicitud";revoke.addEventListener("click",()=>saveConsent(false));item.append(revoke);
           }
           panel.append(item);
         }
       }catch(_){info.textContent="No se pudo consultar la autorización. Actualiza el panel.";}
     }
     status.textContent=data.destino==="sistema_admin"
       ? (data.captura_habilitada
         ? "Puedes registrar tu propio celular o fijo. El número se almacena cifrado; quedará pendiente de verificación y NO recibirá llamadas todavía."
         : "El registro del número de Sistema Admin está temporalmente deshabilitado.")
       : "Puedes verificar por SMS los celulares registrados de tu casa. El alta o cambio de números sigue a cargo de Sistema Admin. Verificar un número no autoriza llamadas ni aperturas.";
   }catch(err){
     last=null;area.classList.add("hidden");
     status.textContent="No se pudo consultar la configuración: "+(err?.message||"sin conexión");
   }
   habilitarFormulario();
 }
 form.addEventListener("submit",async(event)=>{
   event.preventDefault();
   if(working||!allowed()||!esHabilitado())return;
   const e164=numeroE164();
   if(!e164||!consent.checked){
     status.textContent="Introduce un número válido (10 dígitos) y confirma tu autorización.";
     return;
   }
   working=true;habilitarFormulario();status.textContent="Guardando el número de manera privada…";
   try{
     const {data,error}=await sb.rpc("interfon_guardar_telefono",{
       p_slot:slot.value,
       p_numero:e164,
       p_tipo:tipo.value,
       p_consentimiento:true
     });
     if(error||!data?.ok)throw Error(error?.message||"No fue posible guardar el número.");
     numero.value="";consent.checked=false;
     await load();
   }catch(err){
     status.textContent="No se pudo guardar el número: "+(err?.message||"intenta otra vez");
   }finally{working=false;habilitarFormulario();}
 });
 pais.addEventListener("change",()=>{numero.placeholder=pais.value==="us"?"Ej. 4155550123":"Ej. 3312345678";});
 for(const control of [numero,consent,slot,tipo,pais]){
   control.addEventListener("input",habilitarFormulario);
   control.addEventListener("change",habilitarFormulario);
 }
 refresh.addEventListener("click",load);
 window.cargarInterfonTelefonos=load;
 habilitarFormulario();
})();
