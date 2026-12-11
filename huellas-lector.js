// Control remoto del lector de huellas R503 Pro conectado al ESP32.
// La plataforma crea órdenes (registrar / borrar); el ESP32 las ejecuta y reporta cada paso.
// Esta página solo ve estados: nunca recibe plantillas biométricas ni abre el portón por sí misma.
(()=>{
 "use strict";
 const PASOS={
  pendiente:["⏳ Enviando la orden al lector…","Espera unos segundos."],
  coloca_dedo:["🖐️ Coloca el dedo en el lector","El anillo está azul. Pon el dedo y déjalo quieto."],
  retira_dedo:["✋ Retira el dedo","Levántalo del lector cuando el anillo se ponga morado."],
  coloca_otra_vez:["🖐️ Colócalo otra vez","Pon el mismo dedo una vez más."],
  guardando:["💾 Guardando…","No retires el dedo."],
  borrando:["🗑️ Borrando…","Espera un momento."]
 };
 let dialogo=null,titulo,texto,cerrar,timer=null,siguiendo=null;
 const esAdmin=()=>typeof profile!=="undefined"&&["admin","owner"].includes(profile?.rol);

 function ventana(){
  if(dialogo)return dialogo;
  dialogo=document.createElement("dialog");
  dialogo.id="huellaDialog";dialogo.className="casaNombreDialog";
  dialogo.setAttribute("aria-labelledby","huellaDialogTitulo");
  titulo=document.createElement("h2");titulo.id="huellaDialogTitulo";titulo.style.cssText="font-size:26px;line-height:1.2;text-align:center";
  texto=document.createElement("p");texto.setAttribute("role","status");texto.setAttribute("aria-live","polite");texto.style.cssText="font-size:17px;text-align:center";
  cerrar=document.createElement("button");cerrar.type="button";cerrar.textContent="Cerrar";cerrar.style.width="100%";
  cerrar.addEventListener("click",()=>{detener();dialogo.close();});
  dialogo.addEventListener("cancel",()=>detener());
  dialogo.append(titulo,texto,cerrar);
  document.body.append(dialogo);
  return dialogo;
 }
 function mostrar(t,x){
  const d=ventana();titulo.textContent=t;texto.textContent=x||"";
  if(!d.open){try{d.showModal();}catch(_){d.setAttribute("open","");}}
 }
 function detener(){if(timer)clearTimeout(timer);timer=null;siguiendo=null;}
 async function errorDe(error){
  return String(error?.message||"No se pudo completar.").replace(/^.*?ERROR:\s*/,"");
 }
 async function refrescar(){
  try{await window.cargarSolicitudesHuellas?.();}catch(_){}
  try{await window.huellaPersonasCargar?.();}catch(_){}
  if(esAdmin())cargarPanel();
 }

 async function seguir(orden,accion,inicio=Date.now()){
  siguiendo=orden;
  if(Date.now()-inicio>100000){mostrar("⏱️ El lector no respondió","Intenta de nuevo en un momento.");detener();return;}
  try{
   const {data}=await sb.rpc("huella_orden_estado",{p_orden:orden});
   if(siguiendo!==orden)return;
   if(data?.ok){
    if(data.estado==="ok"){
     mostrar(accion==="borrar"?"✅ Huella borrada":"✅ Huella registrada",
      accion==="borrar"?"Se borró del lector y ya no abre.":"Listo. Huella registrada: el índice derecho abre el portón y el izquierdo la puerta peatonal (cuando esté habilitada).");
     detener();refrescar();return;
    }
    if(data.estado==="error"){mostrar("❌ No se pudo "+(accion==="borrar"?"borrar":"registrar"),data.mensaje||"Intenta de nuevo.");detener();refrescar();return;}
    if(data.estado==="vencida"||data.estado==="cancelada"){mostrar("⏱️ El lector no completó la orden",data.mensaje||"Intenta de nuevo.");detener();refrescar();return;}
    const p=PASOS[data.estado==="pendiente"?"pendiente":(data.paso||"pendiente")]||PASOS.pendiente;
    mostrar(p[0],p[1]);
   }
  }catch(_){}
  timer=setTimeout(()=>seguir(orden,accion,inicio),1200);
 }

 window.huellaCapturar=async id=>{
  if(siguiendo)return;
  if(!confirm("¿Estás frente al lector de huellas?\n\nAl continuar, el anillo se pondrá azul: pon el dedo, retíralo y ponlo otra vez."))return;
  mostrar("⏳ Preparando el lector…","");
  const {data,error}=await sb.rpc("huella_capturar",{p_solicitud:id});
  if(error||!data?.ok){mostrar("❌ No se pudo iniciar",await errorDe(error));return;}
  seguir(data.orden,"registrar");
 };
 window.huellaBorrar=async id=>{
  if(siguiendo)return;
  if(!confirm("¿Borrar esta huella? Dejará de abrir de inmediato."))return;
  mostrar("🗑️ Borrando…","");
  const {data,error}=await sb.rpc("huella_borrar",{p_solicitud:id});
  if(error||!data?.ok){mostrar("❌ No se pudo borrar",await errorDe(error));return;}
  seguir(data.orden,"borrar");
 };
 window.huellaAdminRegistrar=async dedo=>{
  if(siguiendo||!esAdmin())return;
  const residente=document.getElementById("bioResidente")?.value;
  if(!residente){alert("Selecciona primero al residente.");return;}
  if(dedo==="pulgar_derecho"){
   const persona=(typeof profiles!=="undefined"&&Array.isArray(profiles)?profiles:[]).find(p=>p.id===residente);
   if(persona&&!["admin","owner"].includes(persona.rol)){alert("El pulgar derecho (2 hojas) es solo para cuentas de Administración y Sistema Admin.");return;}
  }
  if(!confirm("¿La persona está frente al lector?\n\nEl anillo se pondrá azul: que ponga el dedo, lo retire y lo ponga otra vez."))return;
  mostrar("⏳ Preparando el lector…","");
  const {data,error}=await sb.rpc("huella_admin_registrar",{p_residente:residente,p_dedo:dedo});
  if(error||!data?.ok){mostrar("❌ No se pudo iniciar",await errorDe(error));return;}
  seguir(data.orden,"registrar");
 };

 // Personas sin cuenta en la plataforma (vinculadas a una casa por Administración).
 window.huellaPersonaRegistrar=async(persona,dedo)=>{
  if(siguiendo||!esAdmin())return;
  if(!confirm("¿La persona está frente al lector?\n\nEl anillo se pondrá azul: que ponga el dedo, lo retire y lo ponga otra vez."))return;
  mostrar("⏳ Preparando el lector…","");
  const {data,error}=await sb.rpc("huella_persona_registrar",{p_persona:persona,p_dedo:dedo});
  if(error||!data?.ok){mostrar("❌ No se pudo iniciar",await errorDe(error));return;}
  seguir(data.orden,"registrar");
 };

 // Panel del lector para Administración / Sistema Admin.
 let cargando=false;
 async function cargarPanel(){
  const panel=document.getElementById("huellaLectorPanel");
  if(!panel||!esAdmin()||cargando)return;
  cargando=true;
  try{
   const {data,error}=await sb.rpc("huella_lector_estado");
   if(error||!data?.ok)throw error||Error("Sin datos");
   const card=document.createElement("div");
   const linea=(etq,val)=>{const p=document.createElement("p");p.style.margin="4px 0";const b=document.createElement("strong");b.textContent=etq+": ";p.append(b,val);return p;};
   card.append(
    linea("ESP32",data.esp32_conectado?"🟢 Conectado":"🔴 Desconectado"),
    linea("Lector R503 Pro",data.sensor_ok===true?"🟢 Detectado"+(data.capacidad?" · capacidad "+data.capacidad:"")+(data.plantillas!=null?" · "+data.plantillas+" huellas guardadas en el lector":"")
     :data.sensor_ok===false?"🔴 No detectado (revisar cables GPIO16/17, 3.3 V y GND)":"⚪ Sin reporte todavía (carga el firmware V6)"),
    linea("Huellas registradas en la plataforma",String(data.registradas??0)),
    linea("Aperturas con huella",data.habilitado?"✅ Activas":"⏸️ Pausadas")
   );
   const toggle=document.createElement("button");toggle.type="button";
   toggle.className=data.habilitado?"danger":"primary";
   toggle.textContent=data.habilitado?"⏸️ Pausar aperturas con huella":"▶️ Activar aperturas con huella";
   toggle.addEventListener("click",async()=>{
    toggle.disabled=true;
    const {error:e}=await sb.rpc("huella_lector_configurar",{p_habilitado:!data.habilitado});
    if(e)alert("No se pudo cambiar: "+(e.message||""));
    cargarPanel();
   });
   card.append(toggle);
   const h=document.createElement("h4");h.textContent="Últimos usos del lector";h.style.marginTop="14px";
   const tabla=document.createElement("div");tabla.className="table";
   const t=document.createElement("table");
   const head=document.createElement("thead");head.innerHTML="<tr><th>Fecha</th><th>Persona</th><th>Casa</th><th>Resultado</th></tr>";
   const body=document.createElement("tbody");
   const eventos=Array.isArray(data.eventos)?data.eventos:[];
   for(const ev of eventos){
    const tr=document.createElement("tr");
    const celdas=[new Date(ev.creado_at).toLocaleString("es-MX"),ev.nombre||"—",(ev.casa&&ev.rol==="persona"?ev.casa+" (sin cuenta)":ev.casa)||(ev.rol==="owner"?"Sistema Admin":ev.rol==="admin"?"Administración":"—"),
     ev.resultado==="abierto"?"✅ Abrió":ev.resultado==="denegado"?"⛔ "+(ev.motivo||"Denegado"):"❓ Huella sin registro (posición "+ev.slot+")"];
    for(const c of celdas){const td=document.createElement("td");td.textContent=c;tr.append(td);}
    body.append(tr);
   }
   if(!eventos.length){const tr=document.createElement("tr");const td=document.createElement("td");td.colSpan=4;td.className="muted";td.textContent="Todavía no hay usos del lector.";tr.append(td);body.append(tr);}
   t.append(head,body);tabla.append(t);
   const usos=document.getElementById("huellaUsosLector");
   if(usos)usos.replaceChildren(tabla);else card.append(h,tabla);
   panel.replaceChildren(card);
  }catch(e){
   panel.textContent="No se pudo consultar el lector: "+(e?.message||"intenta de nuevo");
  }finally{cargando=false;}
 }
 window.huellaLectorPanelCargar=cargarPanel;
 // Se actualiza junto con las solicitudes (al abrir la sección y en el refresco automático).
 const original=window.cargarSolicitudesHuellas;
 if(typeof original==="function"){
  window.cargarSolicitudesHuellas=async(...args)=>{
   const r=await original(...args);
   if(esAdmin()&&document.getElementById("biometrico")?.classList.contains("active"))cargarPanel();
   return r;
  };
 }
})();
