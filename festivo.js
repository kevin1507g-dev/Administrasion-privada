// Fechas festivas (solo decoración; no lee ni escribe datos). Cada vez que se inicia sale su animación.
// Solo las más importantes: Día de Reyes, San Valentín, Pascua (domingo de Resurrección, calculado),
// Día del Niño, Día de las Madres, Día del Padre (3er domingo de junio), Halloween, Día de Muertos
// (1 y 2 de noviembre), Navidad, Año Nuevo y el
// aniversario de la plataforma (del 1 al 15 de septiembre; empezó el 7 de septiembre de 2026; fundador: Kevin Emiliano Mendoza Gómez, Sistema Admin).
// - Diciembre: gorrito navideño sobre el logo y, cada vez que se inicia, un pino animado con esferas.
// - 24 y 25 de diciembre: el pino con "¡Feliz Nochebuena / Navidad, <nombre>!".
// - 30 y 31 de diciembre: cuenta regresiva en vivo para el año nuevo (azul noche, dorado y fuegos
//   artificiales). Si la app está abierta a las 23:59 del 31 se abre sola y, al llegar a cero, sigue
//   el "¡Feliz Año Nuevo!".
// - 1 de enero: "¡Feliz Año Nuevo, <nombre>!" con el año nuevo. Enero: el año aparece debajo del logo.
// Escenas en 3D (festivo-3d.js, hecho con Three.js desde fuentes/festivo-3d.js): pino de Navidad, rosca y
// corona de Reyes, corazón de San Valentín, nido de Pascua, globos del Día del Niño, ramo de las Madres,
// trofeo del Padre, calabaza de Halloween, altar de Muertos y el año en oro con fuegos artificiales.
// Se descarga solo cuando hay una fecha y se dibuja detrás del texto; sin WebGL queda el texto (y el pino dibujado).
// Vista previa: agregar ?festivo=AAAA-MM-DD o ?festivo=AAAA-MM-DDTHH:MM:SS a la dirección (solo cambia
// la decoración; el reloj sigue avanzando desde esa hora).
(()=>{
 "use strict";
 const MESES_ANIO_NUEVO=[0]; // enero completo con el año debajo del logo
 // Inicio de la plataforma Administración Residencial: primera cuenta y proyecto, 7 de septiembre de 2026.
 const INICIO_PLATAFORMA={anio:2026,mes:9,dia:7};
 const ANIVERSARIO_HASTA=15; // se celebra del 1 al 15 de septiembre
 // Fundador de la plataforma (rol Sistema Admin).
 const FUNDADOR={nombre:"Kevin Emiliano Mendoza Gómez",rol:"Sistema Admin"};
 const anioTxt=n=>n===1?"1 año":n+" años";
 // Agradecimientos del fundador en el aniversario (van debajo de su nombre, en este orden).
 const AGRADECIMIENTOS=[
  // Milan: 2 años de colaboración en el primer aniversario (2027) y se suma uno cada año.
  {nombre:"Milan de la Paz",rol:"Admin",motivo:n=>"Por su compromiso y por colaborar "+anioTxt(n+1)+" con Privada Beteles."},
  {nombre:"José Andrade Hernández",rol:"Representante legal de Privada Beteles",motivo:()=>"Por su contribución a Privada Beteles."}
 ];
 // Reloj de la decoración: la hora del teléfono o, en vista previa, la fecha de ?festivo= avanzando.
 let desfase=(()=>{
  try{
   const q=new URLSearchParams(location.search).get("festivo");
   const m=q&&/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(q);
   if(!m)return 0;
   const f=new Date(+m[1],+m[2]-1,+m[3],m[4]!=null?+m[4]:12,+(m[5]||0),+(m[6]||0));
   return isNaN(f)?0:f.getTime()-Date.now();
  }catch{return 0;}
 })();
 const ahora=()=>Date.now()+desfase;
 function hoy(){return new Date(ahora());}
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
  // El aniversario se celebra la primera mitad de septiembre (del 1 al 15).
  if(mes===INICIO_PLATAFORMA.mes&&dia<=ANIVERSARIO_HASTA&&anio>INICIO_PLATAFORMA.anio)return "aniversario";
  return ({106:"reyes",214:"valentin",430:"nino",510:"madres",1031:"halloween",1101:"muertos",1102:"muertos",1224:"nochebuena"})[md]||null;
 }
 // Qué toca según la fecha local del teléfono.
 function temporada(d=hoy()){
  const mes=d.getMonth(),dia=d.getDate(),anio=d.getFullYear();
  const tema=fiesta(d);
  if(mes===11){
   if(dia>=30)return {tipo:"cuenta",gorrito:true,anio:null,nuevo:anio+1,clave:anio+"-12-"+dia};
   return {tipo:dia===25||tema==="nochebuena"?"navidad":"pino",nochebuena:tema==="nochebuena",gorrito:true,anio:null,clave:anio+"-12-"+dia};
  }
  if(tema==="aniversario")return {tipo:"aniversario",tema,gorrito:false,anio:null,anios:anio-INICIO_PLATAFORMA.anio};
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
   const acc=t.tipo==="aniversario"?"🎉":t.tema&&TEMAS[t.tema]?.logo;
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
  capa.prepend(svg);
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

 // Catálogo de temas: textos, colores y accesorio del logo. La escena de cada uno es 3D (festivo-3d.js).
 const TEMAS={
  reyes:{titulo:"¡Feliz Día de Reyes",sub:"Que te toque el muñequito en la rosca",fondo:["#3b2470","#0c0a20"],acento:"#ffd166",logo:"👑"},
  valentin:{titulo:"¡Feliz Día del Amor y la Amistad",sub:"Con cariño, Privada Beteles",fondo:["#7a1238","#1c0410"],acento:"#ff8fb1",logo:"❤️"},
  pascua:{titulo:"¡Feliz Pascua",sub:"Que encuentres muchos huevitos",fondo:["#5b3f8c","#140c24"],acento:"#ffd6f5",logo:"🐰"},
  nino:{titulo:"¡Feliz Día del Niño",sub:"Para los niños de la privada… y el que llevas dentro",fondo:["#1a5fa8","#06162b"],acento:"#ffe066",logo:"🎈"},
  madres:{titulo:"¡Feliz Día de las Madres",sub:"Para todas las mamás de Privada Beteles",fondo:["#8a2152","#1e0613"],acento:"#ffc2dc",logo:"💐"},
  padre:{titulo:"¡Feliz Día del Padre",sub:"Para todos los papás de Privada Beteles",fondo:["#1d3f73","#060f1e"],acento:"#9fd3ff",logo:"👔"},
  halloween:{titulo:"¡Feliz Halloween",sub:"¿Dulce o truco?",fondo:["#3d1a5c","#0a0412"],acento:"#ff9f1c",logo:"🎃"},
  muertos:{titulo:"¡Feliz Día de Muertos",sub:"Recordando con amor a quienes ya no están",picado:["#ff6fb5","#ff9f1c","#7b2cbf","#2ec4b6","#ffd166"],fondo:["#4a1460","#0d0414"],acento:"#ff9f1c",logo:"💀"}
 };
 // Papel picado (Día de Muertos).
 function papelPicado(capa,colores){
  const tira=el("div","fest-picado",capa);
  for(let i=0;i<10;i++){
   const f=el("span","fest-bandera",tira);
   f.style.background=colores[i%colores.length];
   f.style.animationDelay=(i*0.12).toFixed(2)+"s";
  }
 }
 // ---------------- Escenas 3D ----------------
 // festivo-3d.js se descarga solo cuando toca una fecha (el service worker lo guarda) y dibuja en un
 // lienzo transparente detrás del texto. Al cerrar se libera la tarjeta gráfica.
 const V3D="1";
 let soporte3D=null,modulo3D=null;
 const puede3D=()=>{
  if(soporte3D==null){try{const c=document.createElement("canvas");soporte3D=!!(window.WebGLRenderingContext&&(c.getContext("webgl2")||c.getContext("webgl")));}catch{soporte3D=false;}}
  return soporte3D;
 };
 const cargar3D=()=>modulo3D||(modulo3D=import("./festivo-3d.js?v="+V3D).catch(e=>{modulo3D=null;throw e;}));
 // opciones puede ser una función: se lee al montar (la cuenta regresiva pudo llegar a cero mientras se descargaba).
 function montar3D(capa,tema,opciones,alFallar){
  if(!puede3D()){alFallar?.();return false;}
  capa.classList.add("f3-con-3d");
  const cont=el("div","f3-escena",capa);cont.setAttribute("aria-hidden","true");
  const fallo=()=>{cont.remove();capa.classList.remove("f3-con-3d");if(abierto===capa)alFallar?.();};
  cargar3D().then(m=>{
   if(abierto!==capa)return;
   requestAnimationFrame(()=>{
    if(abierto!==capa)return;
    try{
     const o=typeof opciones==="function"?opciones():(opciones||{});
     capa._3d=m.escena3D(tema,cont,{...o,reducido:!!reducido()});
    }catch{fallo();return;}
    cont.classList.add("f3-listo");
    capa._al3D?.(capa._3d);
   });
  }).catch(fallo);
  return true;
 }
 function escenaTema(capa,caja,tema,quien){
  const T=TEMAS[tema];if(!T)return false;
  capa.style.background=`radial-gradient(circle at 50% 35%,${T.fondo[0]},${T.fondo[1]})`;
  // Sin 3D: solo el texto (y el papel picado en Día de Muertos).
  montar3D(capa,tema,{},()=>{if(T.picado)papelPicado(capa,T.picado);});
  const h=el("h2","fest-texto",caja,T.titulo+(quien?", "+quien:"")+"!");
  h.style.color=T.acento;h.style.animationDelay="1.2s";
  const p=el("p","fest-sub",caja,T.sub);p.style.animationDelay="1.5s";
  return true;
 }

 // ---------------- Año nuevo y aniversario: azul noche, dorado y fuegos artificiales ----------------
 const NS="http://www.w3.org/2000/svg";
 const FUEGO=["#ffd166","#ffe9a8","#ff7eb6","#8ecbff","#c3a6ff","#ffffff"];
 function estrellas(capa,n){
  const cielo=el("div","fa-cielo",capa);
  for(let i=0;i<n;i++){
   const e=el("i","",cielo);
   e.style.left=(Math.random()*100).toFixed(2)+"%";e.style.top=(Math.random()*100).toFixed(2)+"%";
   const t=(1+Math.random()*2.2).toFixed(1);e.style.width=e.style.height=t+"px";
   e.style.animationDelay=(Math.random()*4).toFixed(2)+"s";e.style.animationDuration=(2.4+Math.random()*3).toFixed(2)+"s";
  }
 }
 // Fuegos artificiales en un canvas; devuelve funciones para cambiar la intensidad y detenerlos.
 function fuegosArtificiales(capa){
  const cv=el("canvas","fa-fuegos",capa);cv.setAttribute("aria-hidden","true");
  const cx=cv.getContext?.("2d");
  if(!cx||reducido())return {intensidad(ms){this.s3?.accion("fuegos",ms);},parar(){},usar3D(s){this.s3=s;cv.remove();}};
  let w=0,h=0,cada=1500,ult=0,raf=0,vivo=true;const parts=[],cohetes=[];
  const medir=()=>{const r=window.devicePixelRatio||1;w=capa.clientWidth;h=capa.clientHeight;cv.width=w*r;cv.height=h*r;cx.setTransform(r,0,0,r,0,0);};
  medir();window.addEventListener("resize",medir);
  const lanzar=()=>{cohetes.push({x:w*(.12+Math.random()*.76),y:h+6,vy:-(h*.011+Math.random()*h*.004),alto:h*(.12+Math.random()*.38),
   color:FUEGO[Math.floor(Math.random()*FUEGO.length)]});};
  const explotar=c=>{
   const n=46+Math.floor(Math.random()*28),v=1.6+Math.random()*1.8;
   for(let k=0;k<n&&parts.length<900;k++){
    const a=k/n*Math.PI*2+Math.random()*.15,r=v*(.55+Math.random()*.45);
    parts.push({x:c.x,y:c.y,px:c.x,py:c.y,vx:Math.cos(a)*r,vy:Math.sin(a)*r,vida:1,dec:.008+Math.random()*.008,color:c.color});
   }
  };
  const cuadro=t=>{
   if(!vivo)return;
   raf=requestAnimationFrame(cuadro);
   if(t-ult>cada){ult=t;lanzar();if(cada<900&&Math.random()<.5)lanzar();}
   cx.globalCompositeOperation="destination-out";cx.fillStyle="rgba(0,0,0,.22)";cx.fillRect(0,0,w,h);
   cx.globalCompositeOperation="lighter";
   for(let i=cohetes.length-1;i>=0;i--){
    const c=cohetes[i];const y0=c.y;c.y+=c.vy;c.vy*=.985;
    cx.strokeStyle=c.color;cx.globalAlpha=.85;cx.lineWidth=1.6;cx.beginPath();cx.moveTo(c.x,y0+8);cx.lineTo(c.x,c.y);cx.stroke();
    if(c.y<=c.alto||c.vy>-1.2){explotar(c);cohetes.splice(i,1);}
   }
   for(let i=parts.length-1;i>=0;i--){
    const p=parts[i];p.px=p.x;p.py=p.y;p.vx*=.982;p.vy=p.vy*.982+.028;p.x+=p.vx;p.y+=p.vy;p.vida-=p.dec;
    if(p.vida<=0){parts.splice(i,1);continue;}
    cx.globalAlpha=Math.max(p.vida,0);cx.strokeStyle=p.color;cx.lineWidth=1.4;
    cx.beginPath();cx.moveTo(p.px,p.py);cx.lineTo(p.x,p.y);cx.stroke();
   }
   cx.globalAlpha=1;
  };
  raf=requestAnimationFrame(cuadro);
  let s3=null;
  const parar=()=>{vivo=false;cancelAnimationFrame(raf);window.removeEventListener("resize",medir);};
  // Con la escena 3D, los fuegos los dibuja ella (en profundidad) y este lienzo se quita.
  return {intensidad(ms){cada=ms;ult=0;s3?.accion("fuegos",ms);},parar,usar3D(s){s3=s;parar();cv.remove();s.accion("fuegos",cada);}};
 }
 const divisor=padre=>{const d=el("div","fa-divisor",padre);el("i","",d);d.setAttribute("aria-hidden","true");return d;};
 // Lo que falta para el 1 de enero a las 00:00 (hora del teléfono).
 function falta(nuevo){
  const ms=Math.max(0,new Date(nuevo,0,1,0,0,0).getTime()-ahora());
  const seg=Math.ceil(ms/1000);
  return {ms,horas:Math.floor(seg/3600),min:Math.floor(seg%3600/60),seg:seg%60,total:seg};
 }
 const dos=n=>String(n).padStart(2,"0");
 function anillo(padre){
  const caja=el("div","fa-anillo",padre);
  const svg=document.createElementNS(NS,"svg");svg.setAttribute("viewBox","0 0 120 120");svg.setAttribute("aria-hidden","true");
  const circ=(cls)=>{const c=document.createElementNS(NS,"circle");c.setAttribute("cx","60");c.setAttribute("cy","60");c.setAttribute("r","54");c.setAttribute("class",cls);svg.appendChild(c);return c;};
  circ("fa-pista");const arco=circ("fa-arco");
  caja.appendChild(svg);
  const centro=el("div","fa-centro",caja);
  return {caja,arco,num:el("b","fa-num",centro),uni:el("small","fa-uni",centro)};
 }
 const CIRC=2*Math.PI*54;
 function cuentaRegresiva(capa,caja,t,quien,alTerminar){
  const box=el("div","fa-cuenta",caja);
  el("p","fa-kicker",box,"Un nuevo comienzo");
  const a=anillo(box);
  const pila=quien.split(" ")[0];
  el("p","fa-faltan",box,(pila?pila+", esto":"Esto")+" falta para recibir el "+t.nuevo);
  const fila=el("div","fa-cajas",box);
  const celda=txt=>{const c=el("div","",fila);const b=el("b","",c,"00");el("small","",c,txt);return b;};
  const H=celda("horas"),M=celda("min"),S=celda("seg");
  el("p","fa-adios",box,"Adiós, "+(t.nuevo-1));
  divisor(box);
  let previo=null;
  const pintar=()=>{
   const f=falta(t.nuevo);
   H.textContent=dos(f.horas);M.textContent=dos(f.min);S.textContent=dos(f.seg);
   const [n,u]=f.total>=3600?[f.horas,f.horas===1?"hora":"horas"]:f.total>=60?[f.min,f.min===1?"minuto":"minutos"]:[f.seg,f.seg===1?"segundo":"segundos"];
   a.num.textContent=String(n);a.uni.textContent=u;
   a.arco.style.strokeDasharray=CIRC.toFixed(1);
   a.arco.style.strokeDashoffset=(CIRC*(1-(f.ms%60000)/60000)).toFixed(1);
   const final=f.total<=10&&f.total>0;
   box.classList.toggle("fa-ultimos",final);
   if(final&&previo!==f.total){a.num.classList.remove("fa-late");void a.num.offsetWidth;a.num.classList.add("fa-late");capa._3d?.accion("segundo",f.total);}
   previo=f.total;
   if(f.ms<=0)alTerminar();
   return f;
  };
  return pintar;
 }
 function felizAnio(caja,anio,quien){
  caja.replaceChildren();
  const box=el("div","fa-final",caja);
  const pila=quien.split(" ")[0];
  el("h2","fa-feliz",box,"¡Feliz Año Nuevo!");
  el("div","fa-anio",box,String(anio));
  divisor(box);
  const p=el("p","fa-deseo",box,"Que este año llegue lleno de");
  el("br","",p);el("b","",p,"salud, amor y alegría.");
  el("p","fa-brindis",box,"¡Por un año increíble"+(pila?", "+pila:"")+"!");
  el("p","fa-firma",box,"Privada Beteles · Administración Residencial");
 }
 // Aniversario en tres actos:
 // 1) Las estrellas vuelan y forman la casa de la privada como constelación; se encienden sus ventanas.
 // 2) Un contador recorre los días de la plataforma y aparecen sus hitos (casas, accesos, pagos, Coral).
 // 3) Celebración: años en el anillo dorado, "¡Feliz aniversario!" y el crédito del fundador.
 // Tocar durante los actos 1 y 2 salta a la celebración; tocar en ella cierra.
 const CASA={
  lineas:[[[40,62],[100,16],[160,62]],[[52,62],[52,130],[148,130],[148,62]],[[90,130],[90,100],[110,100],[110,130]],[[128,46],[128,26],[140,26],[140,55]],[[24,130],[176,130]]],
  ventanas:[[62,74],[120,74],[62,103],[120,103]]
 };
 function constelacion(padre){
  const svg=document.createElementNS(NS,"svg");svg.setAttribute("viewBox","0 0 200 150");svg.setAttribute("class","fa-constelacion");svg.setAttribute("aria-hidden","true");
  const add=(tag,attrs)=>{const n=document.createElementNS(NS,tag);for(const k in attrs)n.setAttribute(k,attrs[k]);svg.appendChild(n);return n;};
  const luna=add("path",{d:"M178 14a11 11 0 1 0 8 18a9 9 0 1 1 -8 -18z",class:"fa-luna"});luna.style.animationDelay=".2s";
  CASA.ventanas.forEach(([x,y],i)=>{const v=add("rect",{x,y,width:18,height:14,rx:2,class:"fa-ventana"});v.style.animationDelay=(2.3+i*.25).toFixed(2)+"s";});
  const puerta=add("rect",{x:91,y:101,width:18,height:28,rx:2,class:"fa-ventana fa-puerta"});puerta.style.animationDelay="3.3s";
  CASA.lineas.forEach((l,i)=>{const p=add("polyline",{points:l.map(q=>q.join(",")).join(" "),pathLength:"100",class:"fa-trazo"});p.style.animationDelay=(1.2+i*.18).toFixed(2)+"s";});
  const vistos=new Set();let k=0;
  CASA.lineas.flat().forEach(([x,y])=>{
   const id=x+","+y;if(vistos.has(id))return;vistos.add(id);
   const c=add("circle",{cx:x,cy:y,r:2.6,class:"fa-estrella"});
   const a=Math.random()*Math.PI*2,r=140+Math.random()*120;
   c.style.setProperty("--dx",(Math.cos(a)*r).toFixed(0)+"px");c.style.setProperty("--dy",(Math.sin(a)*r).toFixed(0)+"px");
   c.style.animationDelay=(k++*.05).toFixed(2)+"s, "+(1.4+Math.random()*2).toFixed(2)+"s";
  });
  // Un cometa recorre el techo cuando la casa ya está dibujada.
  const cometa=add("circle",{r:2.2,class:"fa-cometa"});
  const mov=document.createElementNS(NS,"animateMotion");
  mov.setAttribute("dur","2.4s");mov.setAttribute("begin","2.6s");mov.setAttribute("repeatCount","indefinite");
  mov.setAttribute("path","M40 62 L100 16 L160 62 L148 62 L148 130 L52 130 L52 62 Z");
  cometa.appendChild(mov);
  padre.appendChild(svg);
  return svg;
 }
 function diasDesdeInicio(){
  const i=new Date(INICIO_PLATAFORMA.anio,INICIO_PLATAFORMA.mes-1,INICIO_PLATAFORMA.dia,12);
  const h=hoy();const f=new Date(h.getFullYear(),h.getMonth(),h.getDate(),12);
  return Math.max(0,Math.round((f-i)/86400000));
 }
 // Iconos de línea dorada (sin emojis) para los hitos del aniversario.
 const ICONOS={
  casa:[["path",{d:"M4 11.5 12 4.5l8 7V20H4z"}],["path",{d:"M10 20v-5.5h4V20"}]],
  candado:[["rect",{x:5,y:11,width:14,height:9,rx:2}],["path",{d:"M8 11V8.5a4 4 0 0 1 8 0V11"}],["path",{d:"M12 14.5v2"}]],
  tarjeta:[["rect",{x:3,y:6,width:18,height:12,rx:2}],["path",{d:"M3 10h18M6.5 14.5h4"}]],
  coral:[["path",{d:"M12 3.5l1.9 6.6 6.6 1.9-6.6 1.9L12 20.5l-1.9-6.6L3.5 12l6.6-1.9z"}],["path",{d:"M18.5 3.5v3M17 5h3"}]]
 };
 function icono(padre,nombre){
  const svg=document.createElementNS(NS,"svg");svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("class","fa-icono");svg.setAttribute("aria-hidden","true");
  for(const [tag,attrs] of ICONOS[nombre]){const n=document.createElementNS(NS,tag);for(const k in attrs)n.setAttribute(k,attrs[k]);svg.appendChild(n);}
  padre.appendChild(svg);return svg;
 }
 function aniversario(caja,t,quien,ctl){
  const escenario=el("div","fa-escenario",caja);
  // Acto 1: la constelación de la privada.
  const a1=el("div","fa-acto fa-acto1",escenario);
  el("p","fa-kicker",a1,"7 · septiembre · 2026");
  constelacion(a1);
  const elDia=hoy().getDate()===INICIO_PLATAFORMA.dia;
  el("p","fa-narra",a1,(elDia?"Un día como hoy":"Un 7 de septiembre")+" se encendió una luz en Privada Beteles…");
  el("p","fa-nace",a1,"Nació Administración Residencial");
  // Acto 2: los días y los hitos.
  const a2=el("div","fa-acto fa-acto2",escenario);
  el("p","fa-kicker",a2,anioTxt(t.anios)+" contigo");
  const cont=el("div","fa-contador",a2);
  const num=el("b","",cont,"0");el("small","",cont,"días cuidando la privada");
  const hitos=el("div","fa-hitos",a2);
  [["casa","Casas"],["candado","Accesos"],["tarjeta","Pagos"],["coral","Coral"]].forEach(([ic,txt],i)=>{
   const h=el("div","fa-hito",hitos);h.style.animationDelay=(.5+i*.35).toFixed(2)+"s";
   icono(el("span","",h),ic);el("small","",h,txt);
  });
  el("p","fa-narra",a2,"Cada acceso, cada pago y cada respuesta de Coral escribieron esta historia.");
  // Acto 3: la celebración.
  const a3=el("div","fa-acto fa-acto3 fa-final fa-aniv",escenario);
  el("p","fa-kicker",a3,"Administración Residencial");
  const a=anillo(a3);a.caja.classList.add("fa-anillo-lleno");
  a.num.textContent=String(t.anios);a.uni.textContent=t.anios===1?"año":"años";
  el("h2","fa-feliz",a3,"¡Feliz aniversario!");
  divisor(a3);
  const p=el("p","fa-deseo",a3,"La plataforma de Privada Beteles cumple");
  el("br","",p);el("b","",p,anioTxt(t.anios)+" de servicio.");
  const fund=el("div","fa-fundador",a3);
  el("small","",fund,"✦ Fundador ✦");
  el("b","",fund,FUNDADOR.nombre);
  el("span","",fund,FUNDADOR.rol+" · desde el 7 de septiembre de 2026");
  const gracias=el("div","fa-gracias",a3);
  el("p","fa-gracias-titulo",gracias,"Con agradecimiento por su contribución a Privada Beteles");
  AGRADECIMIENTOS.forEach((x,i)=>{
   const c=el("div","fa-gracias-item",gracias);c.style.animationDelay=(1.9+i*.45).toFixed(2)+"s";
   el("b","",c,x.nombre);el("span","fa-gracias-rol",c,x.rol);el("span","fa-gracias-motivo",c,x.motivo(t.anios));
  });
  el("p","fa-brindis",a3,"¡Felicidades, equipo!");
  el("p","fa-brindis-sub",a3,"Gracias por su compromiso.");
  // Guion de los actos.
  const total=diasDesdeInicio();
  let acto=0;
  const ir=n=>{
   if(n<=acto)return;acto=n;ctl.acto3D?.(n);
   [a1,a2,a3].forEach((x,i)=>x.classList.toggle("fa-activo",i===n-1));
   if(n===2&&!reducido()){
    const t0=performance.now();
    ctl.intervalo(setInterval(()=>{const k=Math.min(1,(performance.now()-t0)/1800);num.textContent=String(Math.round(total*(1-Math.pow(1-k,3))));},40));
   }else num.textContent=String(total);
   if(n===3){ctl.fuegos(320);ctl.cerrarEn(18000);}
  };
  if(reducido())ir(3);
  else{ir(1);ctl.timer(setTimeout(()=>ir(2),4600));ctl.timer(setTimeout(()=>ir(3),8800));}
  return {saltar(){if(acto<3){ir(3);return true;}return false;}};
 }

 let abierto=null,timers=[],relojCuenta=0,pendiente=0,actos=[],intervalos=[];
 function cerrar(){
  if(!abierto)return;
  const capa=abierto;abierto=null;
  timers.forEach(clearTimeout);timers=[];clearInterval(relojCuenta);relojCuenta=0;
  actos.forEach(clearTimeout);actos=[];intervalos.forEach(clearInterval);intervalos=[];
  capa._fuegos?.parar();
  capa._restaurar?.();
  capa.classList.add("fest-saliendo");
  setTimeout(()=>{capa._3d?.parar();capa._3d=null;capa.remove();},reducido()?0:450);
 }
 const cerrarEn=ms=>{timers.forEach(clearTimeout);timers=[setTimeout(cerrar,ms)];};
 function mostrar(t,nombre,opc={}){
  if(abierto||!t?.tipo)return false;
  const capa=el("div","fest-capa-fondo fest-tipo-"+t.tipo,document.body);
  capa.setAttribute("role","status");capa.setAttribute("aria-live","polite");
  abierto=capa;
  const caja=el("div","fest-caja",capa);
  const quien=String(nombre||"").trim();
  let espera=t.tipo==="pino"?4200:t.tipo==="tema"?6500:7500;
  if(t.tipo==="tema"){
   if(!escenaTema(capa,caja,t.tema,quien)){capa.remove();abierto=null;return false;}
   if(capa.classList.contains("f3-con-3d"))espera=9000;
  }else if(t.tipo==="cuenta"||t.tipo==="anio"||t.tipo==="aniversario"){
   capa.classList.add("fa-noche");
   estrellas(capa,reducido()?40:90);
   capa._fuegos=fuegosArtificiales(capa);
   caja.classList.add("fa-caja");
   if(t.tipo!=="aniversario"){
    // El año en cifras de oro 3D: el que se va durante la cuenta y, al llegar a cero, el nuevo.
    capa._modo3D=t.tipo==="anio"?"feliz":"cuenta";
    const anio3D=t.tipo==="anio"?t.anio:t.nuevo;
    capa._al3D=s=>capa._fuegos.usar3D?.(s);
    montar3D(capa,"anio",()=>({anio:anio3D,modo:capa._modo3D}));
   }
   if(t.tipo==="aniversario"){
    capa.classList.add("fa-tipo-aniv");
    capa._fuegos.intensidad(1400);
    // Casa de Privada Beteles en 3D (constelación); el acto actual se lee al montar.
    capa._al3D=s=>capa._fuegos.usar3D?.(s);
    montar3D(capa,"aniversario",()=>({anios:t.anios,acto:capa._acto3D||1}));
    const guion=aniversario(caja,t,quien,{
     acto3D:n=>{capa._acto3D=n;capa._3d?.accion("acto",n);},
     timer:x=>actos.push(x),intervalo:x=>intervalos.push(x),
     fuegos:ms=>capa._fuegos.intensidad(ms),cerrarEn:ms=>{if(abierto===capa)cerrarEn(ms);}});
    capa._saltar=()=>guion.saltar();
    espera=0;
   }else if(t.tipo==="anio"){
    felizAnio(caja,t.anio,quien);capa._fuegos.intensidad(450);espera=11000;
   }else{
    capa._fuegos.intensidad(1600);
    const celebrar=()=>{
     clearInterval(relojCuenta);relojCuenta=0;
     capa._modo3D="feliz";capa._3d?.accion("llegar");
     capa.classList.add("fa-destello");
     felizAnio(caja,t.nuevo,quien);
     el("small","fest-toca",caja,"Toca para continuar");
     capa._fuegos.intensidad(380);
     try{decorarLogos(temporada());}catch{}
     cerrarEn(14000);
    };
    const pintar=cuentaRegresiva(capa,caja,t,quien,celebrar);
    const f=pintar();
    if(abierto===capa&&f.ms>0){
     relojCuenta=setInterval(()=>{if(abierto===capa)pintar();},250);
     // En los últimos 2 minutos se queda abierta hasta llegar a cero.
     espera=f.ms<=120000?0:9000;
    }else espera=0;
   }
  }else{
   // Pino 3D con esferas, foquitos, regalos y nieve; sin 3D, el pino dibujado.
   const con3D=montar3D(capa,"navidad",{corto:t.tipo==="pino"},()=>{nieve(capa,reducido()?0:40);pino(caja);});
   if(con3D)espera=t.tipo==="pino"?6500:9000;
   if(t.tipo==="navidad"){
    el("h2","fest-texto",caja,(t.nochebuena?"¡Feliz Nochebuena":"¡Feliz Navidad")+(quien?", "+quien:"")+"!");
    el("p","fest-sub",caja,"Te desea Privada Beteles");
   }else el("p","fest-sub fest-solo",caja,"Felices fiestas"+(quien?", "+quien:""));
  }
  if(!caja.querySelector(".fest-toca"))el("small","fest-toca",caja,"Toca para continuar");
  capa.addEventListener("click",()=>{if(capa._saltar?.())return;cerrar();});
  if(espera)cerrarEn(espera);
  return true;
 }

 // Se muestra cada vez que la persona inicia sesión o abre la plataforma.
 function iniciar(){
  const t=temporada();
  decorarLogos(t);
  if(!t?.tipo||typeof profile==="undefined"||!profile)return false;
  const nombre=String(profile.nombre||"").trim().split(/\s+/).slice(0,2).join(" ");
  const opc={};
  // 31 de diciembre con la app abierta: a las 23:59 se abre sola la cuenta regresiva para ver llegar el año.
  clearTimeout(pendiente);pendiente=0;
  if(t.tipo==="cuenta"){
   const a1=falta(t.nuevo).ms-60000;
   if(a1>0&&a1<36*3600000)pendiente=setTimeout(()=>{const x=temporada();if(x?.tipo==="cuenta")mostrar(x,nombre,opc);},a1);
  }
  return mostrar(t,nombre,opc);
 }
 // ---------------- Ventana de Sistema Admin: ver los eventos por adelantado ----------------
 // Cada vista previa simula la fecha (y hora) del evento solo mientras la animación está abierta;
 // al cerrarla todo vuelve a la fecha real. No cambia nada para los demás.
 const domingoPadre=a=>{for(let d=15;d<=21;d++)if(new Date(a,5,d,12).getDay()===0)return d;return 15;};
 const EVENTOS=[
  {id:"pino",emoji:"🎄",nombre:"Temporada navideña",cuando:"Del 1 al 29 de diciembre (pino y gorrito en el logo)",fecha:a=>[a,12,1]},
  {id:"nochebuena",emoji:"🌟",nombre:"Nochebuena",cuando:"24 de diciembre",fecha:a=>[a,12,24]},
  {id:"navidad",emoji:"🎅",nombre:"Navidad",cuando:"25 de diciembre",fecha:a=>[a,12,25]},
  {id:"cuenta",emoji:"⏳",nombre:"Cuenta regresiva para el año nuevo",cuando:"30 y 31 de diciembre",fecha:a=>[a,12,30,18,20,0]},
  {id:"llegada",emoji:"🎆",nombre:"Llegada del año nuevo (últimos segundos)",cuando:"31 de diciembre a las 23:59 (se abre sola si la app está abierta)",fecha:a=>[a,12,31,23,59,50],proxima:a=>[a,12,31]},
  {id:"anio",emoji:"🥂",nombre:"¡Feliz Año Nuevo!",cuando:"1 de enero (y el año bajo el logo todo enero)",fecha:a=>[a,1,1]},
  {id:"reyes",emoji:"👑",nombre:"Día de Reyes",cuando:"6 de enero",fecha:a=>[a,1,6]},
  {id:"valentin",emoji:"❤️",nombre:"San Valentín",cuando:"14 de febrero",fecha:a=>[a,2,14]},
  {id:"pascua",emoji:"🐰",nombre:"Pascua",cuando:"Domingo de Resurrección (cambia cada año)",fecha:a=>{const [m,d]=pascua(a);return [a,m,d];}},
  {id:"nino",emoji:"🎈",nombre:"Día del Niño",cuando:"30 de abril",fecha:a=>[a,4,30]},
  {id:"madres",emoji:"💐",nombre:"Día de las Madres",cuando:"10 de mayo",fecha:a=>[a,5,10]},
  {id:"padre",emoji:"👔",nombre:"Día del Padre",cuando:"Tercer domingo de junio",fecha:a=>[a,6,domingoPadre(a)]},
  {id:"aniversario",emoji:"🎉",nombre:"Aniversario de la plataforma",cuando:"Del 1 al 15 de septiembre (empezó el 7 de septiembre de 2026)",
   fecha:a=>[Math.max(a,INICIO_PLATAFORMA.anio+1),9,7],hasta:a=>[a,9,ANIVERSARIO_HASTA]},
  {id:"halloween",emoji:"🎃",nombre:"Halloween",cuando:"31 de octubre",fecha:a=>[a,10,31]},
  {id:"muertos",emoji:"💀",nombre:"Día de Muertos",cuando:"1 y 2 de noviembre",fecha:a=>[a,11,1],hasta:a=>[a,11,2]}
 ];
 const aFecha=([a,m,d,h=12,mi=0,se=0])=>new Date(a,m-1,d,h,mi,se);
 const soloDia=f=>new Date(f.getFullYear(),f.getMonth(),f.getDate()).getTime();
 // Próxima vez que toca (con la fecha real del teléfono): en curso, hoy o los días que faltan.
 function proximo(ev,base=new Date()){
  const hoyMs=soloDia(base);
  for(const a of [base.getFullYear(),base.getFullYear()+1,base.getFullYear()+2]){
   const ini=aFecha((ev.proxima||ev.fecha)(a)), fin=ev.hasta?aFecha(ev.hasta(ini.getFullYear())):ini;
   if(ev.id==="aniversario"){const i9=aFecha([ini.getFullYear(),9,1]);if(soloDia(fin)>=hoyMs)return {fecha:i9<=base?base:i9,dias:Math.max(0,Math.round((soloDia(i9)-hoyMs)/864e5)),curso:soloDia(i9)<=hoyMs};}
   else if(ev.id==="pino"){const f29=aFecha([a,12,29]);if(soloDia(f29)>=hoyMs)return {fecha:ini,dias:Math.max(0,Math.round((soloDia(ini)-hoyMs)/864e5)),curso:soloDia(ini)<=hoyMs};}
   else if(soloDia(fin)>=hoyMs)return {fecha:ini,dias:Math.max(0,Math.round((soloDia(ini)-hoyMs)/864e5)),curso:soloDia(ini)<hoyMs};
  }
  return null;
 }
 function vistaPrevia(id){
  const ev=EVENTOS.find(x=>x.id===id);if(!ev||abierto)return false;
  const p=proximo(ev);const anio=p?p.fecha.getFullYear():new Date().getFullYear();
  const objetivo=aFecha(ev.fecha(ev.id==="aniversario"?anio:anio));
  const antes=desfase;
  desfase=objetivo.getTime()-Date.now();
  const nombre=String((typeof profile!=="undefined"&&profile?.nombre)||"").trim().split(/\s+/).slice(0,2).join(" ");
  const ok=mostrar(temporada(),nombre,{});
  if(!ok){desfase=antes;return false;}
  abierto._restaurar=()=>{desfase=antes;try{decorarLogos(temporada());}catch{}};
  abierto.classList.add("fest-vista-previa");
  el("span","fest-etiqueta-previa",abierto,"Vista previa · "+ev.nombre);
  return true;
 }
 const FMT=new Intl.DateTimeFormat("es-MX",{weekday:"short",day:"numeric",month:"short",year:"numeric"});
 // Miniatura 3D de cada fecha para la ventana (el emoji queda solo como respaldo sin 3D).
 const NOCHE=["#1b2152","#06071a"],VERDE=["#14503a","#050c14"];
 function mini3D(ev,fecha){
  const a=(fecha||hoy()).getFullYear();
  if(ev.id==="pino")return {tema:"navidad",opc:{corto:true},fondo:VERDE};
  if(ev.id==="nochebuena"||ev.id==="navidad")return {tema:"navidad",opc:{},fondo:VERDE};
  if(ev.id==="cuenta")return {tema:"anio",opc:{modo:"cuenta",anio:a+1,t:4},fondo:NOCHE};
  if(ev.id==="llegada")return {tema:"anio",opc:{modo:"feliz",anio:a+1,t:2.1},fondo:NOCHE};
  if(ev.id==="anio")return {tema:"anio",opc:{modo:"feliz",anio:a,t:5},fondo:NOCHE};
  if(ev.id==="aniversario")return {tema:"aniversario",opc:{anios:Math.max(1,a-INICIO_PLATAFORMA.anio),acto:2,t:6},fondo:["#23205a","#05051a"]};
  return TEMAS[ev.id]?{tema:ev.id,opc:{},fondo:TEMAS[ev.id].fondo}:null;
 }
 async function pintarMiniaturas(cont,lista){
  const turno=cont._turnoMini=(cont._turnoMini||0)+1;
  let m;
  try{m=await cargar3D();}catch{lista.forEach(x=>{x.ic.textContent=x.ev.emoji;});return;}
  for(const x of lista){
   if(cont._turnoMini!==turno)return;
   await new Promise(ok=>requestAnimationFrame(()=>setTimeout(ok,0)));
   try{
    const url=await m.miniatura(x.mini.tema,x.mini.opc,128);
    if(cont._turnoMini!==turno)return;
    const img=new Image();img.alt="";img.decoding="async";img.src=url;
    x.ic.replaceChildren(img);
   }catch{x.ic.textContent=x.ev.emoji;}
  }
  if(cont._turnoMini===turno)m.liberarMiniaturas?.();
 }
 function panel(cont=document.getElementById("festivoPanelLista")){
  if(!cont)return;
  cont.replaceChildren();
  const filas=EVENTOS.map(ev=>({ev,p:proximo(ev)})).sort((x,y)=>(x.p?.curso?-1:0)-(y.p?.curso?-1:0)||(x.p?.fecha??0)-(y.p?.fecha??0));
  const minis=[];
  filas.forEach(({ev,p})=>{
   const c=el("div","fest-panel-item"+(p?.curso||p?.dias===0?" fest-panel-ahora":""),cont);
   const ic=el("span","fest-panel-emoji",c);ic.setAttribute("aria-hidden","true");
   const mini=puede3D()?mini3D(ev,p?.fecha):null;
   if(mini){ic.classList.add("fest-panel-mini");ic.style.background=`radial-gradient(circle at 50% 35%,${mini.fondo[0]},${mini.fondo[1]})`;minis.push({ev,ic,mini});}
   else ic.textContent=ev.emoji;
   const txt=el("div","fest-panel-txt",c);
   el("b","",txt,ev.nombre);
   el("small","",txt,ev.cuando);
   const est=p?.curso?"🟢 En curso":p?.dias===0?"🟢 ¡Hoy!":p?("Próxima: "+FMT.format(p.fecha)+" · "+(p.dias===1?"falta 1 día":"faltan "+p.dias+" días")):"—";
   el("span","fest-panel-cuando",txt,est);
   const b=el("button","fest-panel-ver",c,"▶ Ver ahora");b.type="button";
   b.setAttribute("aria-label","Ver ahora: "+ev.nombre);
   b.addEventListener("click",()=>vistaPrevia(ev.id));
  });
  if(minis.length)pintarMiniaturas(cont,minis);
 }
 window.festivoEventos=EVENTOS;
 window.festivoProximo=proximo;
 window.festivoVistaPrevia=vistaPrevia;
 window.festivoPanel=panel;
 window.festivoIniciar=iniciar;
 window.festivoTemporada=temporada;
 window.festivoMostrar=mostrar;
 window.festivoTemas=TEMAS;
 window.festivoAgradecimientos=AGRADECIMIENTOS;
 if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",()=>decorarLogos(temporada()));
 else decorarLogos(temporada());
})();
