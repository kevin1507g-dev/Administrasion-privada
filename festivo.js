// Fechas festivas (solo decoración; no lee ni escribe datos). Cada vez que se inicia sale su animación:
// Reyes, Candelaria, Constitución, San Valentín, Bandera, Primavera/Juárez, Pascua (domingo de
// Resurrección, calculado), Día del Niño, Trabajo, 5 de Mayo, Madres, Maestro, Padre (3er domingo de
// junio), Independencia, Halloween, Día de Muertos, Revolución, Guadalupe, Nochebuena, Navidad, Año Nuevo.
// - Diciembre: gorrito navideño sobre el logo y, cada vez que se inicia, un pino animado con esferas.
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
 // Domingo de Pascua (algoritmo gregoriano anónimo).
 function pascua(a){
  const b=a%19,c=Math.floor(a/100),e=a%100,f=Math.floor(c/4),g=c%4,h=Math.floor((c+8)/25),i=Math.floor((c-h+1)/3),
   k=(19*b+c-f-i+15)%30,l=Math.floor(e/4),m=e%4,n=(32+2*g+2*l-k-m)%7,o=Math.floor((b+11*k+22*n)/451),
   mes=Math.floor((k+n-7*o+114)/31),dia=((k+n-7*o+114)%31)+1;
  return [mes,dia];
 }
 // Tema de la fecha (mes 1-12) o null.
 function fiesta(d){
  const mes=d.getMonth()+1,dia=d.getDate(),anio=d.getFullYear(),md=mes*100+dia;
  const [pm,pd]=pascua(anio);
  if(mes===pm&&dia===pd)return "pascua";
  if(mes===6&&d.getDay()===0&&dia>=15&&dia<=21)return "padre";
  return ({106:"reyes",202:"candelaria",205:"constitucion",214:"valentin",224:"bandera",321:"primavera",
   430:"nino",501:"trabajo",505:"puebla",510:"madres",515:"maestro",915:"independencia",916:"independencia",
   1031:"halloween",1101:"muertos",1102:"muertos",1120:"revolucion",1212:"guadalupe",1224:"nochebuena"})[md]||null;
 }
 // Qué toca según la fecha local del teléfono.
 function temporada(d=hoy()){
  const mes=d.getMonth(),dia=d.getDate(),anio=d.getFullYear();
  const tema=fiesta(d);
  if(mes===11){
   if(tema==="guadalupe")return {tipo:"tema",tema,gorrito:true,anio:null};
   return {tipo:dia===25||tema==="nochebuena"?"navidad":"pino",nochebuena:tema==="nochebuena",gorrito:true,anio:null,clave:anio+"-12-"+dia};
  }
  if(tema)return {tipo:"tema",tema,gorrito:false,anio:mes===0?anio:null};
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
   logo.classList.toggle("fest-logo",!!(t&&(t.gorrito||t.anio||t.tema)));
   logo.querySelector(":scope > .fest-gorrito")?.remove();
   logo.querySelector(":scope > .fest-anio")?.remove();
   logo.querySelector(":scope > .fest-accesorio")?.remove();
   if(!t)return;
   const acc=t.tema&&TEMAS[t.tema]?.logo;
   if(acc&&!t.gorrito){logo.classList.add("fest-logo");const a=el("span","fest-accesorio",logo,acc);a.setAttribute("aria-hidden","true");}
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

 // Catálogo de temas: escena (emojis grandes animados), lluvia de emojis y efectos.
 const TEMAS={
  reyes:{titulo:"¡Feliz Día de Reyes",sub:"Que te toque el muñequito en la rosca 👑",escena:["🐪","👑","🎁"],lluvia:["⭐","✨","🎁"],efecto:"cae",fondo:["#3b2470","#0c0a20"],acento:"#ffd166",logo:"👑"},
  candelaria:{titulo:"¡Feliz Día de la Candelaria",sub:"¿A quién le tocan los tamales? 🫔",escena:["🫔","☕","🕯️"],lluvia:["🫔","✨"],efecto:"cae",fondo:["#5a3a14","#140c05"],acento:"#ffcf70",logo:"🫔"},
  constitucion:{titulo:"¡Feliz Día de la Constitución",sub:"Viva México y sus leyes 🇲🇽",escena:["📜","🇲🇽"],lluvia:["✨"],efecto:"cae",picado:["#006847","#ffffff","#ce1126"],fondo:["#0d3b2a","#050f0b"],acento:"#ffffff",logo:"🇲🇽"},
  valentin:{titulo:"¡Feliz Día del Amor y la Amistad",sub:"Con cariño, Privada Beteles 💌",escena:["💘","🌹","💌"],lluvia:["❤️","💖","💕","🌹"],efecto:"sube",fondo:["#7a1238","#1c0410"],acento:"#ff8fb1",logo:"❤️"},
  bandera:{titulo:"¡Feliz Día de la Bandera",sub:"Verde, blanco y rojo con orgullo 🦅",escena:["🇲🇽","🦅"],lluvia:["✨"],efecto:"cae",picado:["#006847","#ffffff","#ce1126"],fondo:["#0d3b2a","#050f0b"],acento:"#ffffff",logo:"🇲🇽"},
  primavera:{titulo:"¡Feliz inicio de primavera",sub:"Y natalicio de Benito Juárez 🌸",escena:["🌷","🦋","🌻"],lluvia:["🌸","🌼","🦋","🍃"],efecto:"cae",fondo:["#1f6b4a","#071a12"],acento:"#ffe08a",logo:"🌸"},
  pascua:{titulo:"¡Feliz Pascua",sub:"Que encuentres muchos huevitos 🐣",escena:["🐰","🥚","🐣"],lluvia:["🥚","🌷","🐣","🌼"],efecto:"cae",fondo:["#5b3f8c","#140c24"],acento:"#ffd6f5",logo:"🐰"},
  nino:{titulo:"¡Feliz Día del Niño",sub:"Para los niños de la privada… y el que llevas dentro 🎈",escena:["🎈","🧸","🪁"],lluvia:["🎈","🎈","🍭","⭐"],efecto:"sube",fondo:["#1a5fa8","#06162b"],acento:"#ffe066",logo:"🎈"},
  trabajo:{titulo:"¡Feliz Día del Trabajo",sub:"Gracias por todo tu esfuerzo 💪",escena:["🛠️","💪","👷"],lluvia:["⭐","✨"],efecto:"cae",fondo:["#4a4f5c","#111318"],acento:"#ffcf70",logo:"🛠️"},
  puebla:{titulo:"¡Feliz 5 de Mayo",sub:"Aniversario de la Batalla de Puebla 🇲🇽",escena:["🇲🇽","🎺","🥁"],lluvia:["✨"],efecto:"fuegos",picado:["#006847","#ffffff","#ce1126"],fondo:["#0d3b2a","#050f0b"],acento:"#ffffff",logo:"🇲🇽"},
  madres:{titulo:"¡Feliz Día de las Madres",sub:"Para todas las mamás de Privada Beteles 💐",escena:["💐","❤️","🌹"],lluvia:["🌹","🌸","💖","🌷"],efecto:"cae",fondo:["#8a2152","#1e0613"],acento:"#ffc2dc",logo:"💐"},
  maestro:{titulo:"¡Feliz Día del Maestro",sub:"Gracias a quienes enseñan con el ejemplo 🍎",escena:["🍎","📚","✏️"],lluvia:["✏️","📚","⭐"],efecto:"cae",fondo:["#1d5c3a","#06150d"],acento:"#ffe08a",logo:"🍎"},
  padre:{titulo:"¡Feliz Día del Padre",sub:"Para todos los papás de Privada Beteles 👔",escena:["👔","🏆","🔧"],lluvia:["⭐","🏆","👔"],efecto:"cae",fondo:["#1d3f73","#060f1e"],acento:"#9fd3ff",logo:"👔"},
  independencia:{titulo:"¡Viva México",sub:"Felices fiestas patrias 🇲🇽🎉",escena:["🇲🇽","🔔","🌶️"],lluvia:["✨"],efecto:"fuegos",picado:["#006847","#ffffff","#ce1126"],fondo:["#0d3b2a","#050f0b"],acento:"#ffffff",logo:"🇲🇽"},
  halloween:{titulo:"¡Feliz Halloween",sub:"¿Dulce o truco? 🍬",escena:["🎃","👻","🦇"],lluvia:["🦇","🍬","👻","🕸️"],efecto:"cae",fondo:["#3d1a5c","#0a0412"],acento:"#ff9f1c",logo:"🎃"},
  muertos:{titulo:"¡Feliz Día de Muertos",sub:"Recordando con amor a quienes ya no están 🕯️",escena:["💀","🕯️","🌼"],lluvia:["🌼","🧡","🌼","🕯️"],efecto:"cae",picado:["#ff6fb5","#ff9f1c","#7b2cbf","#2ec4b6","#ffd166"],fondo:["#4a1460","#0d0414"],acento:"#ff9f1c",logo:"💀"},
  revolucion:{titulo:"¡Feliz Día de la Revolución",sub:"Aniversario de la Revolución Mexicana 🇲🇽",escena:["🇲🇽","🐎","🎺"],lluvia:["✨"],efecto:"cae",picado:["#006847","#ffffff","#ce1126"],fondo:["#0d3b2a","#050f0b"],acento:"#ffffff",logo:"🇲🇽"},
  guadalupe:{titulo:"¡Feliz Día de la Virgen de Guadalupe",sub:"Con fe y cariño, Privada Beteles 🌹",escena:["🌹","🙏","🌹"],lluvia:["🌹","✨","🌸"],efecto:"cae",fondo:["#14506b","#04121a"],acento:"#ffd6a5",logo:"🌹"}
 };
 function papelPicado(capa,colores){
  const tira=el("div","fest-picado",capa);
  for(let i=0;i<10;i++){
   const f=el("span","fest-bandera",tira);
   f.style.background=colores[i%colores.length];
   f.style.animationDelay=(i*0.12).toFixed(2)+"s";
  }
 }
 function lluvia(capa,emojis,n,sube){
  for(let i=0;i<n;i++){
   const c=el("i",sube?"fest-emoji fest-sube":"fest-emoji",capa,emojis[i%emojis.length]);
   c.style.left=(Math.random()*96).toFixed(1)+"%";
   c.style.fontSize=(16+Math.random()*18).toFixed(0)+"px";
   c.style.animationDelay=(Math.random()*4).toFixed(2)+"s";
   c.style.animationDuration=(4.5+Math.random()*3.5).toFixed(2)+"s";
   c.style.setProperty("--x",(Math.random()*80-40).toFixed(0)+"px");
  }
 }
 function fuegos(capa,colores){
  for(let b=0;b<6;b++){
   const f=el("div","fest-fuego",capa);
   f.style.left=(10+Math.random()*80).toFixed(0)+"%";f.style.top=(8+Math.random()*45).toFixed(0)+"%";
   const color=colores[b%colores.length]==="#ffffff"?"#ffd166":colores[b%colores.length];
   for(let k=0;k<14;k++){
    const p=el("i","",f);const ang=k/14*Math.PI*2,r=50+Math.random()*30;
    p.style.background=color;p.style.color=color;p.style.setProperty("--dx",(Math.cos(ang)*r).toFixed(0)+"px");p.style.setProperty("--dy",(Math.sin(ang)*r).toFixed(0)+"px");
    p.style.animationDelay=(0.6+b*0.55).toFixed(2)+"s";
   }
  }
 }
 function escenaTema(capa,caja,tema,quien){
  const T=TEMAS[tema];if(!T)return false;
  capa.style.background=`radial-gradient(circle at 50% 35%,${T.fondo[0]},${T.fondo[1]})`;
  if(T.picado)papelPicado(capa,T.picado);
  if(!reducido()){
   if(T.efecto==="fuegos")fuegos(capa,T.picado||COLORES);
   lluvia(capa,T.lluvia,T.efecto==="fuegos"?10:26,T.efecto==="sube");
  }
  const esc=el("div","fest-escena",caja);
  T.escena.forEach((e,i)=>{const s=el("span","fest-icono",esc,e);s.style.animationDelay=(0.25+i*0.3).toFixed(2)+"s, "+(1.3+i*0.3).toFixed(2)+"s";});
  const h=el("h2","fest-texto",caja,T.titulo+(quien?", "+quien:"")+"!");
  h.style.color=T.acento;h.style.animationDelay="1.2s";
  const p=el("p","fest-sub",caja,T.sub);p.style.animationDelay="1.5s";
  return true;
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
  if(t.tipo==="tema"){
   if(!escenaTema(capa,caja,t.tema,quien)){capa.remove();abierto=null;return false;}
  }else if(t.tipo==="anio"){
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
    el("h2","fest-texto",caja,(t.nochebuena?"¡Feliz Nochebuena":"¡Feliz Navidad")+(quien?", "+quien:"")+"!");
    el("p","fest-sub",caja,"Te desea Privada Beteles 🎄");
   }else el("p","fest-sub fest-solo",caja,"Felices fiestas"+(quien?", "+quien:"")+" ✨");
  }
  el("small","fest-toca",caja,"Toca para continuar");
  capa.addEventListener("click",cerrar);
  setTimeout(cerrar,t.tipo==="pino"?4200:t.tipo==="tema"?6500:7500);
  return true;
 }

 // Una animación por persona y por día (no en cada recarga).
 function iniciar(){
  const t=temporada();
  decorarLogos(t);
  if(!t?.tipo||typeof profile==="undefined"||!profile)return false;
  // Se muestra cada vez que la persona inicia sesión o abre la plataforma.
  const nombre=String(profile.nombre||"").trim().split(/\s+/).slice(0,2).join(" ");
  return mostrar(t,nombre);
 }
 window.festivoIniciar=iniciar;
 window.festivoTemporada=temporada;
 window.festivoMostrar=mostrar;
 window.festivoTemas=TEMAS;
 if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",()=>decorarLogos(temporada()));
 else decorarLogos(temporada());
})();
