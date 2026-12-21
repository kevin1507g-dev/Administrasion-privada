// Temporada navideña y año nuevo (solo decoración; no lee ni escribe datos).
// - Diciembre: gorrito navideño sobre el logo y, una vez al día, un pino animado con esferas.
// - 25 de diciembre: el pino con "¡Feliz Navidad, <nombre>!".
// - 1 de enero: el año anterior gira y cambia al nuevo con "¡Feliz Año Nuevo, <nombre>!".
// - Enero: el año nuevo aparece debajo del logo.
// Vista previa: agregar ?festivo=AAAA-MM-DD a la dirección (solo cambia la decoración).
(()=>{
 "use strict";
 const MESES_ANIO_NUEVO=[0]; // enero completo con el año debajo del logo
 function hoy(){
  const q=new URLSearchParams(location.search).get("festivo");
  const m=q&&/^(\d{4})-(\d{2})-(\d{2})$/.exec(q);
  return m?new Date(+m[1],+m[2]-1,+m[3],12):new Date();
 }
 // Qué toca según la fecha local del teléfono.
 function temporada(d=hoy()){
  const mes=d.getMonth(),dia=d.getDate(),anio=d.getFullYear();
  if(mes===11)return {tipo:dia===25?"navidad":"pino",gorrito:true,anio:null,clave:anio+"-12-"+dia};
  if(MESES_ANIO_NUEVO.includes(mes))return {tipo:dia===1?"anio":null,gorrito:false,anio,clave:anio+"-01-"+dia};
  return null;
 }
 const reducido=()=>window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
 const el=(tag,cls,padre,txt)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(txt!=null)e.textContent=txt;if(padre)padre.appendChild(e);return e;};
 const GORRITO=`<svg viewBox="0 0 64 48" aria-hidden="true">
  <path d="M8 38 C14 14 34 2 52 10 C46 14 44 22 46 30 Z" fill="#d62839"/>
  <path d="M18 30 C24 16 36 10 48 12" stroke="#ff5d6c" stroke-width="3" fill="none" opacity=".55"/>
  <rect x="4" y="34" width="46" height="11" rx="5.5" fill="#fff"/>
  <circle cx="54" cy="10" r="7" fill="#fff"/></svg>`;

 function decorarLogos(t){
  const logos=document.querySelectorAll(".appBrandMark,.loginBrand,.sidebarBrand");
  logos.forEach(logo=>{
   logo.classList.toggle("fest-logo",!!(t&&(t.gorrito||t.anio)));
   logo.querySelector(":scope > .fest-gorrito")?.remove();
   logo.querySelector(":scope > .fest-anio")?.remove();
   if(!t)return;
   if(t.gorrito){const g=el("span","fest-gorrito",logo);g.setAttribute("aria-hidden","true");g.innerHTML=GORRITO;}
   if(t.anio){const a=el("span","fest-anio",logo,String(t.anio));a.setAttribute("aria-hidden","true");}
  });
 }

 function nieve(capa,n){
  for(let i=0;i<n;i++){
   const c=el("i","fest-copo",capa);
   c.style.left=Math.random()*100+"%";
   c.style.animationDelay=(Math.random()*4).toFixed(2)+"s";
   c.style.animationDuration=(4+Math.random()*4).toFixed(2)+"s";
   c.style.setProperty("--t",(4+Math.random()*6).toFixed(1)+"px");
  }
 }
 const COLORES=["#e63946","#ffd166","#4cc9f0","#f72585","#90e0ef","#ffb703"];
 function pino(capa){
  const NS="http://www.w3.org/2000/svg";
  const svg=document.createElementNS(NS,"svg");
  svg.setAttribute("viewBox","0 0 200 240");svg.setAttribute("class","fest-pino");svg.setAttribute("aria-hidden","true");
  const add=(tag,attrs)=>{const n=document.createElementNS(NS,tag);for(const k in attrs)n.setAttribute(k,attrs[k]);svg.appendChild(n);return n;};
  add("rect",{x:88,y:200,width:24,height:30,rx:3,fill:"#7f4f24",class:"fest-tronco"});
  [[100,150,210,"#1b7a43"],[100,95,165,"#22964f"],[100,40,120,"#2bb35d"]].forEach(([x,top,base,c],i)=>{
   const w=(base-top)*0.95;
   add("polygon",{points:`${x},${top} ${x-w},${base} ${x+w},${base}`,fill:c,class:"fest-capa",style:`animation-delay:${0.15+i*0.25}s`});
  });
  const esferas=[[70,195],[130,192],[100,180],[60,200],[140,203],[82,150],[120,148],[100,135],[90,105],[112,100],[100,80]];
  esferas.forEach(([x,y],i)=>add("circle",{cx:x,cy:y,r:7,fill:COLORES[i%COLORES.length],class:"fest-esfera",style:`animation-delay:${0.9+i*0.12}s`}));
  add("polygon",{points:"100,18 106,34 123,34 109,44 114,60 100,50 86,60 91,44 77,34 94,34",fill:"#ffd166",class:"fest-estrella"});
  capa.appendChild(svg);
 }
 function confeti(capa,n){
  for(let i=0;i<n;i++){
   const c=el("i","fest-confeti",capa);
   c.style.left=Math.random()*100+"%";
   c.style.background=COLORES[i%COLORES.length];
   c.style.animationDelay=(1.6+Math.random()*1.4).toFixed(2)+"s";
   c.style.setProperty("--x",(Math.random()*120-60).toFixed(0)+"px");
   c.style.setProperty("--r",(Math.random()*720-360).toFixed(0)+"deg");
  }
 }

 let abierto=null;
 function cerrar(){
  if(!abierto)return;
  const capa=abierto;abierto=null;
  capa.classList.add("fest-saliendo");
  setTimeout(()=>capa.remove(),reducido()?0:450);
 }
 function mostrar(t,nombre){
  if(abierto||!t?.tipo)return false;
  const capa=el("div","fest-capa-fondo fest-tipo-"+t.tipo,document.body);
  capa.setAttribute("role","status");capa.setAttribute("aria-live","polite");
  abierto=capa;
  const caja=el("div","fest-caja",capa);
  const quien=String(nombre||"").trim();
  if(t.tipo==="anio"){
   nieve(capa,0);
   const giro=el("div","fest-giro",caja);
   el("span","fest-num fest-viejo",giro,String(t.anio-1));
   el("span","fest-num fest-nuevo",giro,String(t.anio));
   el("h2","fest-texto",caja,"¡Feliz Año Nuevo"+(quien?", "+quien:"")+"!");
   el("p","fest-sub",caja,"Gracias por ser parte de Privada Beteles 🎆");
   confeti(capa,reducido()?0:60);
  }else{
   nieve(capa,reducido()?0:40);
   pino(caja);
   if(t.tipo==="navidad"){
    el("h2","fest-texto",caja,"¡Feliz Navidad"+(quien?", "+quien:"")+"!");
    el("p","fest-sub",caja,"Te desea Privada Beteles 🎄");
   }else el("p","fest-sub fest-solo",caja,"Felices fiestas"+(quien?", "+quien:"")+" ✨");
  }
  el("small","fest-toca",caja,"Toca para continuar");
  capa.addEventListener("click",cerrar);
  setTimeout(cerrar,t.tipo==="pino"?4200:7500);
  return true;
 }

 // Una animación por persona y por día (no en cada recarga).
 function iniciar(){
  const t=temporada();
  decorarLogos(t);
  if(!t?.tipo||typeof profile==="undefined"||!profile)return false;
  const forzado=new URLSearchParams(location.search).has("festivo");
  const llave="festivo:"+(profile.id||"")+":"+t.clave;
  try{if(!forzado&&localStorage.getItem(llave))return false;localStorage.setItem(llave,"1");}catch(_){}
  const nombre=String(profile.nombre||"").trim().split(/\s+/).slice(0,2).join(" ");
  return mostrar(t,nombre);
 }
 window.festivoIniciar=iniciar;
 window.festivoTemporada=temporada;
 window.festivoMostrar=mostrar;
 if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",()=>decorarLogos(temporada()));
 else decorarLogos(temporada());
})();
