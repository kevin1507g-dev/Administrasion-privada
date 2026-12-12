/* Huellas digitales por pestañas, como Cuotas (solo Administración / Sistema Admin).
   Presentación solamente: mueve las tarjetas existentes, que conservan sus campos y acciones. */
(function(){
 "use strict";
 const config=[
  {id:"porCasa",label:"🏠 Huellas por casa",anchor:"huellasPorCasa"},
  {id:"pendientes",label:"⏳ Pendientes de captura",anchor:"huellasPendientes"},
  {id:"registrar",label:"➕ Registrar huella",anchor:"bioResidente"},
  {id:"personas",label:"👥 Personas sin cuenta",anchor:"huellaPersonaForm"},
  {id:"lector",label:"📟 Estado del lector",anchor:"huellaLectorPanel"},
  {id:"usos",label:"📜 Últimos usos",anchor:"huellaUsosLector"}
 ];
 const panels=new Map(),tabs=new Map();
 let initialized=false,selected="porCasa",pendientes=0;
 const esAdmin=()=>typeof profile!=="undefined"&&["admin","owner"].includes(profile?.rol);
 function etiqueta(item){
  return item.id==="pendientes"&&pendientes>0?item.label+" ("+pendientes+")":item.label;
 }
 function selectTab(id,focus){
  if(!config.some(x=>x.id===id))return;
  selected=id;render();
  if(focus)tabs.get(id)?.focus();
 }
 function render(){
  if(!initialized)return;
  for(const item of config){
   const tab=tabs.get(item.id),panel=panels.get(item.id);
   const active=selected===item.id;
   tab.textContent=etiqueta(item);
   tab.setAttribute("aria-selected",String(active));
   tab.tabIndex=active?0:-1;
   tab.classList.toggle("hu-selected",active);
   panel.hidden=!active;
  }
 }
 function init(){
  if(initialized)return true;
  const root=document.querySelector("#biometrico > .adminOnly");
  if(!root)return false;
  const region=document.createElement("div");
  region.id="huellasSecciones";
  const intro=document.createElement("p");
  intro.className="muted hu-intro";
  intro.textContent="Selecciona una categoría para administrar las huellas del lector. El registro se hace en persona frente al lector.";
  region.appendChild(intro);
  const tabsContainer=document.createElement("div");
  tabsContainer.className="hu-tabs";tabsContainer.setAttribute("role","tablist");
  tabsContainer.setAttribute("aria-label","Secciones de huellas digitales");
  const content=document.createElement("div");content.className="hu-content";
  for(const item of config){
   const btn=document.createElement("button");btn.type="button";
   btn.className="hu-tab";btn.textContent=item.label;
   btn.setAttribute("role","tab");btn.id="huellas-tab-"+item.id;
   btn.setAttribute("aria-controls","huellas-panel-"+item.id);
   btn.setAttribute("aria-selected","false");btn.tabIndex=-1;
   btn.onclick=()=>selectTab(item.id);
   btn.onkeydown=event=>{
    if(!["ArrowRight","ArrowLeft","Home","End"].includes(event.key))return;
    event.preventDefault();
    const ids=config.map(x=>x.id),at=ids.indexOf(item.id);
    const next=event.key==="Home"?ids[0]:event.key==="End"?ids[ids.length-1]:
      ids[(at+(event.key==="ArrowRight"?1:-1)+ids.length)%ids.length];
    selectTab(next,true);
   };
   tabsContainer.appendChild(btn);tabs.set(item.id,btn);
   const panel=document.createElement("div");
   panel.id="huellas-panel-"+item.id;panel.className="hu-panel";
   panel.setAttribute("role","tabpanel");panel.setAttribute("aria-labelledby",btn.id);
   panel.hidden=true;content.appendChild(panel);panels.set(item.id,panel);
  }
  region.appendChild(tabsContainer);region.appendChild(content);
  // Mover (no clonar) cada tarjeta a su pestaña: siguen conectadas a sus acciones.
  for(const item of config){
   const card=document.getElementById(item.anchor)?.closest("#biometrico > .adminOnly > .card");
   if(card)panels.get(item.id).appendChild(card);
   else console.warn("Huellas: no se encontró",item.anchor);
  }
  root.prepend(region);
  initialized=true;render();
  return true;
 }
 window.huellasSeccionesAbrir=function(tab){
  if(!init())return;
  if(tab&&config.some(x=>x.id===tab))selected=tab;
  render();
 };
 window.huellasSeccionesIr=function(tab){
  if(!esAdmin())return;
  show("biometrico");
  window.huellasSeccionesAbrir(tab);
 };
 window.huellasSeccionesContador=function(n){
  pendientes=Math.max(0,Number(n)||0);
  if(initialized)render();
 };
 if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});
 else init();
})();
