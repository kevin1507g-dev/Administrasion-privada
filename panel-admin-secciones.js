/* Paneles administrativos con navegación por pestañas, como Cuotas.
   Se trasladan los cuadros originales sin clonarlos ni modificar sus eventos.
   Los residentes conservan el panel Inicio original. */
(function(){
 "use strict";
 const config={
  admin:{
   root:"inicio",region:"panelAdminSecciones",defaultTab:"resumen",
   description:"Selecciona una categoría para consultar el panel de administración.",
   sections:[
    {id:"resumen",label:"📊 Resumen general",anchors:["inicioIndicadores"]},
    {id:"casas",label:"🏘️ Casas y ocupación",anchors:["houseOccupancyCard"]},
    {id:"avisos",label:"🔔 Avisos y notificaciones",anchors:["inicioNotifCard","avisosInicio"]},
    {id:"privacidad",label:"🔒 Aviso de privacidad",anchors:[]}
   ]
  },
  owner:{
   root:"ownerPanel",region:"panelSistemaAdminSecciones",defaultTab:"metricas",
   description:"Selecciona una categoría del Centro de control Sistema Admin.",
   sections:[
    {id:"metricas",label:"📊 Indicadores y gráficas",anchors:["ownerAnalyticsDashboard"]},
    {id:"gestion",label:"🗂️ Accesos rápidos",anchors:["ownerGeneralAccessCard"]},
    {id:"usuarios",label:"👥 Usuarios y administración",anchors:["ownerUsersRoleCard","ownerAdminDataCard"]},
    {id:"repartidores",label:"🛵 Repartidores y evidencias",anchors:["ownerEmpresasReparto","ownerChatEspecialListaCard","ownerEvidenciasFotograficas"]},
    {id:"avisos",label:"🔔 Avisos y auditoría",anchors:["ownerNotificationsCard","ownerAuditCard"]},
    {id:"panel",label:"🔀 Cambiar de vista",anchors:["ownerModeCard"]},
    {id:"privacidad",label:"🔒 Aviso de privacidad",anchors:[]}
   ]
  }
 };
 const stores=new Map();
 const staff=()=>typeof profile!=="undefined" && !!profile && ["admin","owner"].includes(profile.rol);
 const ownerAllowed=()=>typeof profile!=="undefined" && profile?.rol==="owner" &&
   document.body.dataset.ownerPanel==="owner";

 function select(kind,id,focus=false){
  const state=stores.get(kind);
  if(!state || !config[kind].sections.some(x=>x.id===id))return;
  if(kind==="owner" && !ownerAllowed())return;
  if(kind==="admin" && !staff())return;
  state.selected=id;
  render(kind);
  if(focus)state.tabs.get(id)?.focus();
 }
 function render(kind){
  const state=stores.get(kind);
  if(!state)return;
  const active=kind==="owner"?ownerAllowed():staff();
  if(!active)return;
  if(!config[kind].sections.some(x=>x.id===state.selected))
   state.selected=config[kind].defaultTab;
  for(const item of config[kind].sections){
   const btn=state.tabs.get(item.id),panel=state.panels.get(item.id);
   const shown=state.selected===item.id;
   btn.setAttribute("aria-selected",String(shown));
   btn.tabIndex=shown?0:-1;
   btn.classList.toggle("pa-selected",shown);
   panel.hidden=!shown;
  }
 }
 function init(kind){
  if(stores.has(kind))return true;
  if(kind==="owner" && !ownerAllowed())return false;
  if(kind==="admin" && !staff())return false;
  const cfg=config[kind];
  const root=document.getElementById(cfg.root);
  if(!root)return false;
  const anchored=new Map();
  for(const item of cfg.sections){
   const found=[];
   for(const anchor of item.anchors){
    const element=document.getElementById(anchor);
    if(!element){
     console.warn("Panel Admin: no se encontró cuadro",anchor);
     continue;
    }
    // Solicitudes y permisos traslada tarjetas de Repartidores fuera de ownerPanel.
    // No moverlas de regreso: hacerlo rompería el módulo que las administra.
    if(element.parentElement!==root){
     if(kind==="owner" && ["ownerEmpresasReparto","ownerChatEspecialListaCard"].includes(anchor)
       && document.getElementById("solicitudes")?.contains(element)){
       continue;
     }
     console.warn("Panel Admin: el cuadro está administrado por otra sección",anchor);
     continue;
    }
    found.push(element);
   }
   anchored.set(item.id,found);
  }
  const region=document.createElement("div");
  region.id=cfg.region;
  const intro=document.createElement("p");
  intro.className="muted pa-intro";
  intro.textContent=cfg.description;
  const tablist=document.createElement("div");
  tablist.className="pa-tabs";
  tablist.setAttribute("role","tablist");
  tablist.setAttribute("aria-label",cfg.description);
  const content=document.createElement("div");
  content.className="pa-content";
  const tabs=new Map(),panels=new Map();
  for(const item of cfg.sections){
   const tab=document.createElement("button");
   tab.type="button";tab.className="pa-tab";tab.textContent=item.label;
   tab.id=cfg.region+"-tab-"+item.id;
   tab.setAttribute("role","tab");
   tab.setAttribute("aria-controls",cfg.region+"-panel-"+item.id);
   tab.setAttribute("aria-selected","false");
   tab.tabIndex=-1;
   tab.onclick=()=>select(kind,item.id);
   tab.onkeydown=event=>{
    if(!["ArrowLeft","ArrowRight","Home","End"].includes(event.key))return;
    event.preventDefault();
    const ids=cfg.sections.map(x=>x.id);
    const index=ids.indexOf(item.id);
    const next=event.key==="Home"?ids[0]:
     event.key==="End"?ids[ids.length-1]:
     ids[(index+(event.key==="ArrowRight"?1:-1)+ids.length)%ids.length];
    select(kind,next,true);
   };
   tablist.appendChild(tab);tabs.set(item.id,tab);
   const panel=document.createElement("div");
   panel.id=cfg.region+"-panel-"+item.id;
   panel.className="pa-panel";
   panel.setAttribute("role","tabpanel");
   panel.setAttribute("aria-labelledby",tab.id);
   panel.hidden=true;
   content.appendChild(panel);panels.set(item.id,panel);
  }
  region.append(intro,tablist,content);
  // Igual que Cuotas: las pestañas quedan inmediatamente bajo el título.
  // Solo un título que sea hijo directo de la sección sirve como referencia:
  // insertBefore falla si el nodo de referencia está dentro de otra tarjeta.
  const titulo=[...root.children].find(el=>el.tagName==="H2");
  const primerCuadro=cfg.sections.flatMap(item=>anchored.get(item.id))[0];
  const referencia=titulo?titulo.nextElementSibling:
   (primerCuadro?.parentElement===root?primerCuadro:null);
  root.insertBefore(region,referencia||null);
  for(const item of cfg.sections){
   const panel=panels.get(item.id);
   for(const node of anchored.get(item.id))panel.appendChild(node);
  }
  if(kind==="owner"){
   // Opciones originales de Repartidores están centralizadas en Solicitudes.
   const info=document.createElement("div");
   info.className="card pa-owner-requests";
   const title=document.createElement("h3");
   title.textContent="📝 Solicitudes de repartidores y empresas";
   const description=document.createElement("p");
   description.className="muted";
   description.textContent="Gestiona las solicitudes en su sección original. No cambia autorizaciones ni habilita aperturas.";
   const actions=document.createElement("div");
   actions.className="actions";
   for(const [label,category] of [
    ["🛵 Revisar entradas y repartidores","entradas"],
    ["🏢 Administrar permisos de empresas","empresas"]
   ]){
    const button=document.createElement("button");
    button.type="button";
    button.textContent=label;
    button.addEventListener("click",()=>window.solicitudesIr?.(category));
    actions.appendChild(button);
   }
   info.append(title,description,actions);
   panels.get("repartidores").insertBefore(info,panels.get("repartidores").firstChild);
  }

  const privacy=document.createElement("section");
  privacy.className="card";
  privacy.style.cssText="display:grid;gap:12px;padding:16px";
  const privacyTitle=document.createElement("h3");privacyTitle.textContent="Aviso de privacidad del interfón";
  const privacyText=document.createElement("p");privacyText.className="muted";
  privacyText.textContent="Versión 1.3 · Revisión institucional. La aprobación formal no sustituye el consentimiento de cada titular ni autoriza aperturas físicas.";
  const links=document.createElement("div");links.className="actions";
  for(const [url,label] of [["./aviso-privacidad-interfon.html","Consultar aviso vigente"],["./aviso-privacidad-interfon-propuesta.html","Revisar propuesta 1.3"],["./aviso-privacidad-interfon-revision-1-3.html","Abrir documento 1.3 para revisión y aprobación"]]){
   const link=document.createElement("a");link.href=url;link.target="_blank";link.rel="noopener noreferrer";link.textContent=label;links.append(link);
  }
  const status=document.createElement("p");status.setAttribute("role","status");status.className="muted";
  privacy.append(privacyTitle,privacyText,links,status);
  if(kind==="admin"){
   status.textContent="Abre el documento 1.3 para revisar y completar la ficha institucional fuera de la página pública. La aprobación formal se registra únicamente mediante la cuenta del responsable expresamente autorizado, cuando el documento definitivo esté preparado.";
  }else{
   const refresh=document.createElement("button");refresh.type="button";refresh.textContent="Consultar estado de aprobación";
   const check=document.createElement("input");check.type="checkbox";check.disabled=true;
   const label=document.createElement("label");label.style.cssText="display:flex;align-items:center;gap:8px";label.append(check,document.createTextNode("Confirmo haber revisado el documento definitivo y contar con autorización formal."));
   const approve=document.createElement("button");approve.type="button";approve.className="primary";approve.textContent="Registrar aprobación formal";approve.disabled=true;
   let revision=null,busy=false;
   function sync(){check.disabled=busy||!ownerAllowed()||revision?.puede_aprobar!==true;approve.disabled=check.disabled||!check.checked;refresh.disabled=busy;}
   async function consult(){
    if(!ownerAllowed()||busy)return;
    busy=true;revision=null;check.checked=false;sync();status.textContent="Consultando…";
    try{
     const {data,error}=await sb.rpc("interfon_aviso_estado_revision");
     if(error||!data?.ok)throw Error("Consulta no disponible");
     revision=data;
     status.textContent=data.version_aprobada?"Versión aprobada registrada: "+data.version_aprobada:data.puede_aprobar?"Versión definitiva "+data.version_definitiva+" habilitada para revisión formal.":"Pendiente: documento definitivo, referencia de revisión y responsable autorizado. No se ha aprobado la propuesta.";
    }catch(_){status.textContent="No se pudo consultar el estado. No se registró ninguna aprobación.";}
    finally{busy=false;sync();}
   }
   refresh.addEventListener("click",consult);
   check.addEventListener("change",sync);
   approve.addEventListener("click",async()=>{
    if(approve.disabled||!ownerAllowed()||revision?.puede_aprobar!==true||busy||!check.checked)return;
    if(!window.confirm("¿Registrar la aprobación formal del documento definitivo versión "+revision.version_definitiva+"?"))return;
    busy=true;sync();
    try{
     const {data,error}=await sb.rpc("interfon_aviso_registrar_aprobacion",{p_version:revision.version_definitiva,p_confirmacion:true});
     if(error||data?.ok!==true)throw Error("Aprobación no confirmada");
     status.textContent="Aprobación registrada: "+data.version_aprobada+". No autoriza aperturas físicas.";
    }catch(_){status.textContent="No se confirmó la aprobación. Consulta nuevamente el estado.";}
    finally{busy=false;revision=null;check.checked=false;sync();}
   });
   status.textContent="Consulta los requisitos antes de registrar una aprobación.";
   privacy.append(refresh,label,approve);
  }
  panels.get("privacidad").append(privacy);

  stores.set(kind,{tabs,panels,selected:cfg.defaultTab});
  render(kind);
  return true;
 }

 function moveOwnerShortcut(){
  const state=stores.get("owner");
  if(!state)return;
  const root=document.getElementById("ownerPanel");
  const link=[...(root?.children||[])].find(el=>el.classList?.contains("su-redirect"));
  if(link){
   const target=state.panels.get("usuarios");
   target?.insertBefore(link,target.firstChild);
  }
 }
 window.panelAdminSeccionesAbrir=function(kind,tab){
  if(!["admin","owner"].includes(kind))return;
  if(!init(kind))return;
  if(tab&&config[kind].sections.some(x=>x.id===tab))stores.get(kind).selected=tab;
  if(kind==="owner")moveOwnerShortcut();
  render(kind);
 };
 window.panelAdminSeccionesActualizar=function(){
  if(staff())window.panelAdminSeccionesAbrir("admin");
  if(ownerAllowed()&&document.getElementById("ownerPanel")?.classList.contains("active"))
   window.panelAdminSeccionesAbrir("owner");
 };
 // Iniciar una vez que el DOM esté completo, aunque ya haya sesión restaurada.
 // También cubre el caso donde 'show' corrió antes de cargar este script.
 function bootstrap(){
  if(staff()&&document.getElementById("inicio")?.classList.contains("active"))
   window.panelAdminSeccionesAbrir("admin");
  if(ownerAllowed()&&document.getElementById("ownerPanel")?.classList.contains("active"))
   window.panelAdminSeccionesAbrir("owner");
 }
 if(document.readyState==="loading")
  document.addEventListener("DOMContentLoaded",bootstrap,{once:true});
 else bootstrap();
})();