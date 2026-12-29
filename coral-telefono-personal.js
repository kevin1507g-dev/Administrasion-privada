/* Coral por teléfono.
   - Cada perfil (Sistema Admin, administradores y residentes) crea aquí SU clave de 6 dígitos: con ella
     confirma, marcándola en el teclado, lo que le pide a Coral por teléfono. El servidor solo guarda su huella.
   - Sistema Admin registra además el celular personal de cada administrador, de México (+52) o de
     Estados Unidos o Canadá (+1). El número se cifra en el servidor; el navegador solo ve los últimos 4 dígitos. */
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
 // Número en formato internacional (+52… o +1…) o null; lo arma telefono-pais.js.
 const e164=(pais,v)=>typeof window!=="undefined"&&window.telefonoE164?window.telefonoE164(pais,v):null;

 // Qué puede pedir cada perfil por teléfono (lo mismo que valida el servidor).
 const PUEDE={
  owner:"Consultar todo y pedirle casi todo lo de la app: avisos, eventos, reservaciones, mantenimiento, incidentes, paquetes, gastos, cuotas, pagos, comprobantes, controles, prórrogas, modos de basura y paquetería, y abrir el portón.",
  admin:"Consultar cualquier casa, la cobranza, los adeudos y los pendientes, y pedirle: publicar avisos, crear eventos, registrar paquetes, crear cuotas, registrar pagos y aprobar o rechazar comprobantes.",
  residente:"Consultar todo lo de tu casa (saldo, fechas, pagos, comprobantes, controles, reservaciones, paquetes y visitas), los avisos, eventos, reglamento y cuentas para pagar, y pedirle: levantar un reporte de mantenimiento, reportar un incidente o solicitar y cancelar una reservación del portón."};
 const INTRO={
  owner:"Cuando llaman al número de la privada, Coral reconoce a Sistema Admin y a los administradores que registres aquí. Registra solo el celular personal de cada administrador, no el teléfono de su casa. El número se guarda cifrado; solo se muestran los últimos 4 dígitos.",
  admin:"Llama al número de la privada desde el celular que Sistema Admin registró para ti. Coral te reconoce como Administración.",
  residente:"Llama al número de la privada desde un teléfono verificado de tu casa (pestaña Mis teléfonos). Por privacidad, Coral solo habla de tu casa."};
 async function cargar(){
  const root=el("coralTelPersonalRoot");
  const r=rol();
  if(!root||!PUEDE[r])return;
  const intro=el("coralTelIntro");if(intro)intro.textContent=INTRO[r];
  root.replaceChildren(h("p",{class:"muted",text:"Cargando…"}));
  const clave=await sb.rpc("coral_tel_clave_estado");
  if(r!=="owner"){
   if(clave.error){root.replaceChildren(h("p",{class:"tp-error",text:"No se pudo cargar: "+err(clave.error)}));return;}
   root.replaceChildren(filaQue(r),filaClave(clave.data||{},r));
   return;
  }
  const {data,error}=await sb.rpc("coral_tel_personal_lista");
  if(error){root.replaceChildren(h("p",{class:"tp-error",text:"No se pudo cargar: "+err(error)}));return;}
  pintar(Array.isArray(data)?data:[],clave.error?null:clave.data);
 }
 const filaQue=r=>h("div",{class:"tp-fila ctp-fila"},
  h("strong",{class:"tp-casa",text:"Qué puede hacer Coral por ti"}),
  h("span",{class:"tp-estado tp-verde",text:"📞 Por teléfono"}),
  h("div",{class:"tp-det muted",text:PUEDE[r]+" Antes de cualquier cambio, Coral te lo lee y tú lo confirmas marcando tu clave. Por teléfono no se borra nada."}));
 const claveValida=v=>/^\d{6}$/.test(String(v||""));
 // Clave de Coral por teléfono (y, para Sistema Admin, del portón). Se manda una vez y el servidor solo guarda su huella.
 function filaClave(c,r="owner"){
  const campo=(t)=>h("input",{type:"password",inputmode:"numeric",autocomplete:"new-password",maxlength:"6",placeholder:t,"aria-label":t});
  const a=campo(c.activa?"Clave nueva (6 números)":"Clave (6 números)"),b=campo("Repite la clave");
  const msg=h("div",{class:"muted ctp-msg",role:"status"});
  const guardar=h("button",{type:"button",class:"primary",disabled:true,text:c.activa?"Cambiar clave":"Crear clave"});
  a.oninput=b.oninput=()=>{guardar.disabled=!(claveValida(a.value)&&a.value===b.value);
   msg.textContent=b.value.length===6&&a.value!==b.value?"Las claves no coinciden.":"";};
  guardar.onclick=async()=>{
   guardar.disabled=true;msg.textContent="Guardando…";
   const {error}=await sb.rpc("coral_tel_clave_guardar",{p_clave:a.value});
   a.value=b.value="";
   if(error){msg.textContent="❌ "+err(error);return;}
   cargar();
  };
  const quitar=c.activa?h("button",{type:"button",text:"Quitar",onclick:async()=>{
   if(!confirm(r==="owner"?"¿Quitar la clave? Ya no podrás abrir el portón ni hacer cambios por teléfono.":"¿Quitar la clave? Ya no podrás hacer cambios por teléfono."))return;
   const {error}=await sb.rpc("coral_tel_clave_quitar");
   if(error){msg.textContent="❌ "+err(error);return;}
   cargar();
  }}):null;
  const notas=[r==="owner"?"Llama a Coral desde tu teléfono verificado. Para abrir el portón di «abre el portón»; para cualquier otro cambio, pídeselo. En ambos casos marca tu clave. Solo funciona para ti."
   :"Pídele a Coral lo que necesites; cuando te lea el cambio, márcala en el teclado para confirmarlo. Es personal: no la compartas"+(r==="residente"?", ni siquiera con tu familia (cada quien crea la suya).":".")];
  const cuando=d=>new Date(d).toLocaleString("es-MX",{dateStyle:"medium",timeStyle:"short"});
  if(c.ultima)notas.push("Última apertura por teléfono: "+cuando(c.ultima));
  if(c.ultima_accion)notas.push("Último cambio hecho por teléfono: "+cuando(c.ultima_accion));
  if(c.fallos_24h)notas.push("⚠️ Intentos con clave incorrecta en 24 horas: "+c.fallos_24h+".");
  return h("div",{class:"tp-fila ctp-fila"},
   h("strong",{class:"tp-casa",text:r==="owner"?"Tu clave de Coral (portón y cambios)":"Tu clave de Coral por teléfono"}),
   h("span",{class:"tp-estado "+(c.activa&&!c.bloqueada?"tp-verde":"tp-amarillo"),text:c.bloqueada?"🔒 Bloqueado 1 hora":c.activa?"✅ Con clave":"⚠️ Sin clave"}),
   h("div",{class:"tp-det"},notas.map(t=>h("div",{class:"muted",text:t})),
    h("div",{class:"ctp-acciones"},a,b,guardar,quitar),msg));
 }
 function fila(a){
  const pais=window.telefonoPaises(h("select",{"aria-label":"País del celular de "+(a.nombre||"administrador")}));
  const input=h("input",{type:"tel",inputmode:"numeric",autocomplete:"off",maxlength:"18",placeholder:a.ultimos4?"Nuevo celular (10 dígitos)":"Celular (10 dígitos)","aria-label":"Celular de "+(a.nombre||"administrador")});
  const msg=h("span",{class:"muted ctp-msg"});
  const guardar=h("button",{type:"button",class:"primary",disabled:true,text:a.ultimos4?"Cambiar":"Registrar"});
  input.oninput=pais.onchange=()=>{guardar.disabled=!e164(pais.value,input.value);};
  guardar.onclick=async()=>{
   guardar.disabled=true;msg.textContent="Guardando…";
   const {error}=await sb.rpc("coral_tel_personal_guardar",{p_usuario:a.id,p_numero:e164(pais.value,input.value)});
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
    h("div",{class:"ctp-acciones"},pais,input,guardar,quitar),msg));
 }
 function pintar(lista,clave){
  const root=el("coralTelPersonalRoot");if(!root)return;
  root.replaceChildren(
   h("div",{class:"tp-fila ctp-fila"},
    h("strong",{class:"tp-casa",text:"Sistema Admin (tú)"}),
    h("span",{class:"tp-estado tp-verde",text:"✅ Tu teléfono verificado"}),
    h("div",{class:"tp-det muted",text:"Coral te reconoce con el teléfono verificado de Sistema Admin (pestaña Datos de administración)."})),
   ...(clave?[filaClave(clave)]:[]),
   ...(lista.length?lista.map(fila):[h("p",{class:"muted",text:"No hay administradores activos."})]));
 }
 if(typeof window!=="undefined")window.coralTelPersonalCargar=cargar;
 if(typeof module!=="undefined")module.exports={e164,claveValida};
})();
