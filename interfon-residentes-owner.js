// Directorio privado por casa: solo Sistema Admin puede administrar números.
// Avisos telefónicos independientes: solo números verificados y con consentimiento vigente; sin aperturas.
(()=>{
 "use strict";
 const el=id=>document.getElementById(id);
 const section=el("interfonResidentesOwner");
 if(!section)return;
 const estado=el("interfonOwnerEstado"),form=el("interfonOwnerFormulario");
 const casa=el("interfonOwnerCasa"),slot=el("interfonOwnerSlot");
 const tipo=el("interfonOwnerTipo"),numero=el("interfonOwnerNumero"),pais=window.telefonoPaises(el("interfonOwnerPais"));
 const autoriza=el("interfonOwnerAutoriza"),guardar=el("interfonOwnerGuardar");
 const actualizar=el("interfonOwnerActualizar"),lista=el("interfonOwnerLista");
 let casas=[],working=false;
 const canEdit=()=>typeof profile!=="undefined"&&profile?.rol==="owner";
 const nombreSlot=x=>x==="principal"?"Principal":"Respaldo";
 // México (+52) o, porque los registra Sistema Admin, Estados Unidos o Canadá (+1).
 const numeroE164=()=>window.telefonoE164(pais.value,numero.value);
 const numeroValido=()=>!!numeroE164();
 function bloquear(){
   const dis=working||!canEdit();
   casa.disabled=dis;slot.disabled=dis;tipo.disabled=dis;
   numero.disabled=dis;pais.disabled=dis;autoriza.disabled=dis;actualizar.disabled=dis;
   guardar.disabled=dis||!casa.value||!numeroValido()||!autoriza.checked;
 }
 function mostrarContactos(){
   lista.replaceChildren();
   if(!canEdit())return;
   const seleccion=casas.find(c=>String(c.casa)===String(casa.value));
   if(!seleccion){
     const p=document.createElement("p");
     p.className="muted";p.textContent="Selecciona una casa para consultar sus contactos.";
     lista.append(p);
     return;
   }
   const contactos=Array.isArray(seleccion.contactos)?seleccion.contactos:[];
   const resumen=document.createElement("p");resumen.className="muted";
   resumen.textContent="Casa "+casa.value+" · "+contactos.length+" de 2 contactos registrados · "+contactos.filter(c=>c.verificado===true).length+" verificados (por código SMS o por Sistema Admin). Disponibilidad automática según requisitos.";
   lista.append(resumen);
   const config=document.createElement("section");
   config.className="card";
   config.style.cssText="padding:16px;border:1px solid #64748b;display:grid;gap:10px";
   config.setAttribute("aria-label","Configuración de llamadas por casa");
   const title=document.createElement("h3");title.textContent="📞 Configuración de llamadas · Casa "+String(seleccion.casa);
   title.style.margin="0";
   const principal=contactos.find(c=>c.slot==="principal");
   const rows=[
     ["Estado del servicio","Consultando…"],
     ["Teléfono principal",principal?(principal.verificado===true?(principal.origen_registro==="sistema_admin"?"Registrado y verificado por Sistema Admin":"Registrado y verificado por SMS"):"Registrado; sin verificar"):"Sin registrar"],
     ["Autorización administrativa",principal?.origen_registro==="sistema_admin"?"Registrada":"No consta en el registro administrativo"],
     ["Proveedor previsto","Twilio"],
     ["Diagnóstico de Twilio","Sin comprobar"],
     ["Espera configurada","Consultando…"],
     ["Historial de llamadas por casa","Consultando…"],
     ["Aviso integral de privacidad","Consultando…"],
     ["Consentimiento para llamadas","Consultando…"]
   ];
   const details=document.createElement("dl");details.style.cssText="display:grid;gap:8px;margin:0";
   const values=new Map();
   for(const [label,value] of rows){
     const row=document.createElement("div");row.style.cssText="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;border-bottom:1px solid #334155;padding-bottom:7px";
     const dt=document.createElement("dt");dt.textContent=label;dt.className="muted";
     const dd=document.createElement("dd");dd.textContent=value;dd.style.cssText="margin:0;font-weight:600";
     values.set(label,dd);row.append(dt,dd);details.append(row);
   }
   const activate=document.createElement("button");activate.type="button";activate.className="primary";activate.disabled=true;activate.textContent="Enviar aviso telefónico";activate.setAttribute("aria-describedby","interfonCasaBloqueo");
   const note=document.createElement("p");note.id="interfonCasaBloqueo";note.className="muted";note.style.margin="0";note.textContent="La casa queda disponible automáticamente al cumplir los requisitos. El aviso solo se envía a petición de Sistema Admin; no permite aperturas.";
   const historial=document.createElement("div");historial.style.cssText="display:grid;gap:6px";
   config.append(title,details,historial,activate,note);lista.append(config);
   const actual=String(seleccion.casa);
   // Llamadas desde el QR del Portero Virtual (piloto por casa).
   const portero=document.createElement("button");portero.type="button";portero.disabled=true;
   portero.textContent="Llamadas del Portero Virtual: consultando…";
   const porteroNota=document.createElement("p");porteroNota.className="muted";porteroNota.style.margin="0";porteroNota.setAttribute("role","status");
   porteroNota.textContent="Si está activado, el visitante que use el QR puede pedir un aviso por llamada a esta casa (principal y luego respaldo). Solo aviso de voz; no abre el portón.";
   config.insertBefore(portero,activate);config.insertBefore(porteroNota,activate);
   let porteroActivo=null;
   function pintarPortero(){
     if(porteroActivo===null){portero.textContent="Llamadas del Portero Virtual: no disponible";portero.disabled=true;return;}
     portero.textContent=porteroActivo?"🔕 Desactivar llamadas del Portero Virtual":"📞 Activar llamadas del Portero Virtual";
     portero.className=porteroActivo?"":"primary";
     portero.disabled=!canEdit()||working;
   }
   portero.addEventListener("click",async()=>{
     if(!canEdit()||porteroActivo===null||!config.isConnected||String(casa.value)!==actual)return;
     const nuevo=!porteroActivo;
     if(nuevo&&!window.confirm("¿Activar avisos por llamada a Casa "+actual+" desde el QR del Portero Virtual? Cualquier visitante podrá pedir una llamada (con límites). Cada llamada consume saldo de Twilio. No abre el portón."))return;
     portero.disabled=true;
     try{
       const {data:r,error}=await sb.rpc("interfon_owner_llamadas_habilitar",{p_casa:actual,p_habilitado:nuevo});
       if(error||r?.ok!==true)throw Error(error?.message||"No se pudo guardar.");
       porteroActivo=r.habilitado===true;
       porteroNota.textContent=porteroActivo?"Activado. Se llamará a los teléfonos verificados con autorización de esta casa.":"Desactivado. El QR no llamará a esta casa.";
     }catch(err){porteroNota.textContent=err?.message||"No se pudo guardar.";}
     finally{if(config.isConnected)pintarPortero();}
   });
   let disponible=false,enviando=false;
   activate.addEventListener("click",async()=>{
     if(!canEdit()||working||!disponible||enviando||!config.isConnected||String(casa.value)!==actual)return;
     if(!window.confirm("¿Enviar un aviso telefónico a Casa "+actual+"? Solo se reproducirá un mensaje de voz; no se abrirá el portón. Puede generar un cargo de Twilio."))return;
     enviando=true;activate.disabled=true;note.textContent="Solicitando aviso telefónico…";
     try{
       const {data,error}=await sb.functions.invoke("interfon-llamadas-casa",{body:{casa:actual,accion:"aviso",confirmacion:true}});
       if(!config.isConnected||!canEdit()||String(casa.value)!==actual)return;
       if(error||data?.aviso_solicitado!==true)throw Error("No se confirmó el envío.");
       note.textContent="Aviso solicitado a Twilio. Pendiente de confirmar si el residente contestó. Sin apertura.";
     }catch(_){
       if(config.isConnected)note.textContent="No se confirmó el envío. Revisa el historial; hay un límite temporal entre avisos.";
     }finally{enviando=false;if(config.isConnected&&canEdit())activate.disabled=!disponible;}
   });
   const diagnostico=document.createElement("button");
   diagnostico.type="button";diagnostico.textContent="Comprobar configuración de Twilio";
   const resultado=values.get("Diagnóstico de Twilio");
   resultado.setAttribute("aria-live","polite");
   config.insertBefore(diagnostico,activate);
   diagnostico.addEventListener("click",async()=>{
     if(!canEdit()||!config.isConnected||String(casa.value)!==actual)return;
     diagnostico.disabled=true;resultado.textContent="Comprobando…";
     try{
       const {data,error}=await sb.functions.invoke("interfon-llamadas-casa",{body:{casa:actual}});
       if(!config.isConnected||!canEdit()||String(casa.value)!==actual)return;
       if(error||data?.ok!==true||String(data.casa)!==actual)throw Error("Consulta no disponible");
       resultado.textContent=data.twilio_configurado===true?"Secretos presentes; sin llamada de prueba":"Faltan secretos de Twilio";
     }catch(_){
       if(config.isConnected&&canEdit()&&String(casa.value)===actual)resultado.textContent="No se pudo comprobar. Revisa tu sesión e inténtalo de nuevo.";
     }finally{if(config.isConnected&&canEdit())diagnostico.disabled=false;}
   });
   const auditoria=document.createElement("details");
   const auditoriaTitulo=document.createElement("summary");
   auditoriaTitulo.textContent="Historial de intentos privados de Sistema Admin";
   const auditoriaNota=document.createElement("p");auditoriaNota.className="muted";
   auditoriaNota.textContent="Últimos 20 intentos propios de los últimos 90 días. No corresponden a la casa seleccionada y no acreditan que se haya contestado ni abierto un acceso.";
   const auditoriaLista=document.createElement("div");auditoriaLista.setAttribute("role","status");auditoriaLista.textContent="Abre este apartado para consultar.";
   auditoria.append(auditoriaTitulo,auditoriaNota,auditoriaLista);config.insertBefore(auditoria,activate);
   auditoria.addEventListener("toggle",async()=>{
     if(!auditoria.open||!canEdit()||!config.isConnected||String(casa.value)!==actual)return;
     auditoriaLista.textContent="Consultando…";
     try{
       const {data,error}=await sb.rpc("interfon_owner_historial_pruebas");
       if(!config.isConnected||!canEdit()||String(casa.value)!==actual)return;
       if(error||data?.ok!==true||!Array.isArray(data.intentos))throw Error("Consulta no disponible");
       auditoriaLista.replaceChildren();
       if(!data.intentos.length)auditoriaLista.textContent="Sin intentos registrados.";
       for(const item of data.intentos){
         const fecha=new Date(item.creado_at);
         const linea=document.createElement("p");linea.className="muted";
         linea.textContent=(Number.isNaN(fecha.getTime())?"Sin fecha":fecha.toLocaleString("es-MX"))+" · Intento privado registrado";
         auditoriaLista.append(linea);
       }
     }catch(_){if(config.isConnected&&canEdit()&&String(casa.value)===actual)auditoriaLista.textContent="No se pudo consultar el historial.";}
   });
   const estadoServicio=values.get("Estado del servicio");
   const espera=values.get("Espera configurada");
   const estadoHistorial=values.get("Historial de llamadas por casa");
   const aviso=values.get("Aviso integral de privacidad");
   const consentimiento=values.get("Consentimiento para llamadas");
   (async()=>{
     try{
       const {data,error}=await sb.rpc("interfon_owner_estado_llamadas",{p_casa:actual});
       if(!config.isConnected||!canEdit()||String(casa.value)!==actual)return;
       if(error||!data?.ok||String(data.casa)!==actual)throw Error("No se pudo consultar.");
       const {data:servicio,error:errorServicio}=await sb.functions.invoke("interfon-llamadas-casa",{body:{casa:actual,accion:"estado"}});
       if(!config.isConnected||!canEdit()||String(casa.value)!==actual)return;
       disponible=!errorServicio&&servicio?.ok===true&&servicio?.llamadas_habilitadas===true;
       activate.disabled=!disponible;
       estadoServicio.textContent=disponible?"Disponible automáticamente · solo avisos":errorServicio?"No se pudo comprobar":"Pendiente de requisitos";
       const razones={aviso_pendiente:"Falta aprobar el aviso integral de privacidad.",telefono_o_consentimiento_pendiente:"Falta un teléfono verificado con consentimiento vigente para llamadas.",twilio_pendiente:"Falta configuración de Twilio.",casa_no_disponible:"Casa no disponible."};
       note.textContent=disponible?"Puedes enviar un aviso de voz a esta casa. No se activa el ESP32.":(razones[servicio?.motivo]||"Comprueba los requisitos antes de enviar avisos.");
       espera.textContent=Number.isInteger(data.config?.tiempo_espera)?data.config.tiempo_espera+" segundos":"Sin configuración";
       porteroActivo=data.config?.habilitado===true;pintarPortero();
       const avisoAprobado=data.aviso_integral_aprobado===true;
       aviso.textContent=avisoAprobado?"Aprobado":"Pendiente de completar";
       consentimiento.textContent=principal?(data.consentimientos_llamadas?.principal===true?"Autorización administrativa para llamadas registrada":"Pendiente de autorización para llamadas"):"Sin teléfono principal";
       const consentPanel=document.createElement("div");consentPanel.style.cssText="display:grid;gap:8px";
       const consentInfo=document.createElement("p");consentInfo.className="muted";
       consentInfo.textContent=avisoAprobado?"Solo registra la autorización expresa que el titular realmente haya dado para recibir llamadas del interfón. No equivale a verificar el número. El servicio de avisos queda disponible cuando se cumplan todos los requisitos.":"Primero el responsable autorizado debe completar y aprobar el aviso integral. El registro de teléfonos existente no autoriza llamadas.";
       const enlace=document.createElement("a");enlace.href="./aviso-privacidad-interfon.html";enlace.target="_blank";enlace.rel="noopener noreferrer";enlace.textContent="Consultar aviso de privacidad";
       consentPanel.append(consentInfo,enlace);
       if(!avisoAprobado){
         const revisar=document.createElement("button");
         revisar.type="button";
         revisar.className="primary";
         revisar.textContent="Revisar aviso para aprobación";
         revisar.addEventListener("click",()=>{
           if(!canEdit()||!config.isConnected||String(casa.value)!==actual)return;
           window.open("./aviso-privacidad-interfon-borrador.html","_blank","noopener,noreferrer");
         });
         const instruccion=document.createElement("p");
         instruccion.className="muted";
         instruccion.style.margin="0";
         instruccion.textContent="Entrega el borrador al responsable legal facultado para su revisión y aprobación formal. Abrir el documento no registra la aprobación ni habilita llamadas.";
         consentPanel.append(revisar,instruccion);
         const solicitud=document.createElement("button");solicitud.type="button";solicitud.textContent="Solicitar aprobación formal";solicitud.disabled=true;
         const aprobar=document.createElement("button");aprobar.type="button";aprobar.className="primary";aprobar.textContent="Registrar aprobación del aviso";aprobar.disabled=true;
         const revisionEstado=document.createElement("p");revisionEstado.className="muted";revisionEstado.setAttribute("role","status");revisionEstado.textContent="Consultando requisitos de aprobación…";
         consentPanel.append(solicitud,aprobar,revisionEstado);
         let revision=null;
         async function consultarRevision(){
           try{
             const {data:rev,error}=await sb.rpc("interfon_aviso_estado_revision");
             if(!consentPanel.isConnected||!canEdit()||String(casa.value)!==actual)return;
             if(error||!rev?.ok)throw Error("No disponible");
             revision=rev;
             solicitud.disabled=rev.solicitado===true;
             aprobar.disabled=rev.puede_aprobar!==true;
             revisionEstado.textContent=rev.version_aprobada?"Aviso aprobado: "+rev.version_aprobada:rev.puede_aprobar?"Versión definitiva "+rev.version_definitiva+" lista para aprobación formal.":rev.solicitado?"Solicitud registrada. Falta el documento definitivo y la autorización del responsable legal.":"Puedes registrar la solicitud de revisión formal. La aprobación requiere el documento definitivo y un responsable autorizado.";
           }catch(_){revisionEstado.textContent="No se pudo consultar el estado de aprobación.";solicitud.disabled=true;aprobar.disabled=true;}
         }
         solicitud.addEventListener("click",async()=>{
           if(!canEdit()||!consentPanel.isConnected||String(casa.value)!==actual||solicitud.disabled)return;
           solicitud.disabled=true;
           try{
             const {data:resp,error}=await sb.rpc("interfon_aviso_solicitar_revision");
             if(error||!resp?.ok)throw Error("No se pudo guardar la solicitud.");
             await consultarRevision();
           }catch(err){revisionEstado.textContent=err.message;solicitud.disabled=false;}
         });
         aprobar.addEventListener("click",async()=>{
           if(!canEdit()||!consentPanel.isConnected||String(casa.value)!==actual||aprobar.disabled||revision?.puede_aprobar!==true)return;
           if(!window.confirm("¿Confirmas la aprobación formal del documento definitivo, versión "+revision.version_definitiva+"?"))return;
           aprobar.disabled=true;
           try{
             const {data:resp,error}=await sb.rpc("interfon_aviso_registrar_aprobacion",{p_version:revision.version_definitiva,p_confirmacion:true});
             if(error||!resp?.ok)throw Error(error?.message||"No se registró la aprobación.");
             await cargar();
           }catch(err){revisionEstado.textContent=err.message;await consultarRevision();}
         });
         queueMicrotask(()=>consultarRevision());
       }
       const msg=document.createElement("p");msg.className="muted";msg.setAttribute("role","status");
       for(const contacto of contactos.filter(t=>["principal","respaldo"].includes(t.slot))){
         const registrado=data.consentimientos_llamadas?.[contacto.slot]===true;
         const boton=document.createElement("button");boton.type="button";
         boton.textContent=(registrado?"Retirar consentimiento":"Registrar consentimiento")+" · "+nombreSlot(contacto.slot);
         boton.disabled=!registrado&&!avisoAprobado;
         boton.addEventListener("click",async()=>{
           if(!canEdit()||working||!config.isConnected||String(casa.value)!==actual)return;
           if(!registrado&&!avisoAprobado)return;
           const pregunta=registrado?"¿Retirar la autorización para recibir llamadas de este teléfono?":"¿Confirmas que el titular del número terminado en "+String(contacto.ultimos4||"")+" autorizó expresamente recibir llamadas del interfón y conoce el aviso integral vigente?";
           if(!window.confirm(pregunta))return;
           boton.disabled=true;msg.textContent="Guardando…";
           try{
             const {data:resp,error}=await sb.rpc("interfon_owner_consentimiento_llamadas",{p_casa:actual,p_slot:contacto.slot,p_acepta:!registrado});
             if(error||resp?.ok!==true)throw Error(error?.message||"No se pudo guardar.");
             if(config.isConnected&&canEdit()&&String(casa.value)===actual)await cargar();
           }catch(err){
             if(config.isConnected)msg.textContent=err?.message||"No se pudo guardar.";
           }finally{if(config.isConnected)boton.disabled=!registrado&&!avisoAprobado;}
         });
         consentPanel.append(boton);
       }
       consentPanel.append(msg);config.insertBefore(consentPanel,historial);
       const items=Array.isArray(data.historial)?data.historial:[];
       estadoHistorial.textContent=items.length?items.length+" registros recientes":"Sin llamadas registradas";
       const labels={pendiente:"Pendiente",contestada:"Contestada",rechazada:"Rechazada",sin_respuesta:"Sin respuesta",error:"Error",finalizada:"Finalizada"};
       for(const item of items){
         const p=document.createElement("p");p.className="muted";p.style.margin="0";
         const fecha=item.creado_at?new Date(item.creado_at):null;
         p.textContent=(labels[item.estado]||"Estado desconocido")+" · "+(fecha&&!Number.isNaN(fecha.getTime())?fecha.toLocaleString("es-MX"):"Sin fecha")+" · "+(Number.isInteger(item.duracion_segundos)?item.duracion_segundos+" s":"Sin duración");
         historial.append(p);
       }
     }catch(_){
       if(!config.isConnected||!canEdit()||String(casa.value)!==actual)return;
       estadoServicio.textContent="No disponible";
       espera.textContent="No disponible";
       estadoHistorial.textContent="No se pudo consultar. Actualiza contactos.";
       aviso.textContent="No disponible";consentimiento.textContent="No disponible";
     }
   })();
   for(const key of ["principal","respaldo"]){
     const contacto=(Array.isArray(seleccion.contactos)?seleccion.contactos:[]).find(c=>c.slot===key);
     const card=document.createElement("div");
     card.className="card";
     card.style.cssText="padding:12px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px";
     const contenido=document.createElement("div");
     const titulo=document.createElement("strong");titulo.textContent="Casa "+casa.value+" · "+nombreSlot(key);
     const descripcion=document.createElement("p");descripcion.className="muted";
     descripcion.style.margin="6px 0 0";
     descripcion.textContent=contacto
       ? ((contacto.tipo==="fijo"?"Fijo":"Celular")+" · •••• "+String(contacto.ultimos4||"")+
           (contacto.verificado?(contacto.origen_registro==="sistema_admin"?" · ✔ Verificado por Sistema Admin":" · ✔ Verificado por SMS"):" · Sin verificar"))
       : "Sin número registrado";
     contenido.append(titulo,descripcion);card.append(contenido);
     if(contacto){
       const actions=document.createElement("div");
       actions.className="actions";
       actions.style.cssText="display:flex;gap:8px;flex-wrap:wrap";
       const editar=document.createElement("button");
       editar.type="button";editar.textContent="Modificar";
       editar.style.width="auto";editar.disabled=working;
       editar.addEventListener("click",()=>{
         slot.value=key;tipo.value=contacto.tipo==="fijo"?"fijo":"movil";
         numero.value="";autoriza.checked=false;
         bloquear();numero.focus();
         estado.textContent="Escribe el nuevo número de Casa "+casa.value+" ("+nombreSlot(key)+") y confirma la autorización del titular.";
       });
       const borrar=document.createElement("button");
       borrar.type="button";borrar.textContent="Eliminar";
       borrar.style.width="auto";borrar.disabled=working;
       borrar.addEventListener("click",async()=>{
         if(working||!canEdit()||!window.confirm("¿Eliminar el teléfono "+nombreSlot(key)+" de Casa "+casa.value+"?"))return;
         working=true;bloquear();
         const casaActual=casa.value;
         estado.textContent="Eliminando teléfono…";
         try{
           const {data,error}=await sb.rpc("interfon_owner_eliminar_casa",{
              p_casa:casaActual,p_slot:key
           });
           if(error||!data?.ok)throw Error(error?.message||"No se pudo eliminar.");
           await cargar();
           estado.textContent="Teléfono eliminado de Casa "+casaActual+".";
         }catch(err){
           estado.textContent="No se pudo eliminar: "+(err?.message||"intenta nuevamente");
         }finally{working=false;bloquear();mostrarContactos();}
       });
       actions.append(editar,borrar);card.append(actions);
     }
     lista.append(card);
   }
 }
 async function cargar(){
   if(!canEdit()){
     lista.replaceChildren();
     estado.textContent="Solo Sistema Admin puede consultar los contactos de todas las casas.";
     return;
   }
   estado.textContent="Consultando contactos privados por casa…";
   const seleccion=casa.value;
   try{
     const {data,error}=await sb.rpc("interfon_owner_listar_casas");
     if(error||!data?.ok)throw Error(error?.message||"No se pudo consultar.");
     casas=Array.isArray(data.casas)?data.casas:[];
     casa.replaceChildren(new Option("Selecciona una casa",""));
     for(const c of casas){
       casa.add(new Option("Casa "+String(c.casa),String(c.casa)));
     }
     if(casas.some(c=>String(c.casa)===String(seleccion)))casa.value=seleccion;
     mostrarContactos();
     estado.textContent="Elige una casa para agregar, modificar o eliminar teléfonos. Solo se muestran los últimos cuatro dígitos.";
   }catch(err){
     casas=[];casa.replaceChildren(new Option("Selecciona una casa",""));
     lista.replaceChildren();
     estado.textContent="No se pudo cargar el directorio: "+(err?.message||"sin conexión");
   }
   bloquear();
 }
 form.addEventListener("submit",async e=>{
   e.preventDefault();
   if(!canEdit()||working)return;
   const e164=numeroE164();
   if(!casa.value||!e164||!autoriza.checked){
     estado.textContent="Selecciona casa, escribe un número válido de "+(pais.value==="us"?"Estados Unidos":"México")+" (10 dígitos) y confirma la autorización del titular.";
     return;
   }
   const numeroCasa=casa.value,slotCasa=slot.value;
   working=true;bloquear();
   estado.textContent="Guardando de forma cifrada el teléfono de Casa "+numeroCasa+"…";
   try{
     const {data,error}=await sb.rpc("interfon_owner_guardar_casa",{
       p_casa:numeroCasa,p_slot:slotCasa,p_numero:e164,
       p_tipo:tipo.value,p_autorizacion:true
     });
     if(error||!data?.ok)throw Error(error?.message||"No se pudo guardar.");
     numero.value="";autoriza.checked=false;
     await cargar();
     estado.textContent="Guardado el teléfono "+nombreSlot(slotCasa)+" de Casa "+numeroCasa+" y quedó verificado por Sistema Admin (sin código SMS). Ya cuenta para el interfón y los avisos de corte.";
   }catch(err){
     estado.textContent="No se pudo guardar: "+(err?.message||"intenta nuevamente");
   }finally{working=false;bloquear();mostrarContactos();}
 });
 casa.addEventListener("change",()=>{numero.value="";autoriza.checked=false;mostrarContactos();bloquear();});
 pais.addEventListener("change",()=>{numero.placeholder=window.telefonoAyuda(pais.value);});
 for(const input of [slot,tipo,pais,numero,autoriza]){
   input.addEventListener("input",bloquear);input.addEventListener("change",bloquear);
 }
 actualizar.addEventListener("click",cargar);
 window.cargarInterfonResidentesOwner=cargar;
 bloquear();
})();
