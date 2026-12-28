/* Mapa de la calle en «Historial por casa» (solo Administración y Sistema Admin).
   Pares arriba (40–66), nones abajo (41–65) y el terreno de pasto al final. El color del techo dice
   cómo está la casa; al tocarla se abre su historial. Usa los datos que la app ya cargó. */
(function(){
 "use strict";
 const ARRIBA=[40,42,44,46,48,50,52,54,56,58,60,62,64,66];
 const ABAJO=[41,43,45,47,49,51,53,55,57,59,61,63,65];
 const ESTADOS={
  corriente:{txt:"Al corriente",icono:"✅"},
  debe:{txt:"Con saldo pendiente",icono:"🟡"},
  vencida:{txt:"Cuota vencida",icono:"🔴"},
  suspendida:{txt:"Acceso suspendido",icono:"⛔"},
  sinregistro:{txt:"Sin registrar",icono:"⚪"}};
 // Datos globales de la app (scripts clásicos comparten el ámbito global).
 const G={
  casas:()=>typeof casas!=="undefined"?casas:[],
  profiles:()=>typeof profiles!=="undefined"?profiles:[],
  controles:()=>typeof controles!=="undefined"?controles:[],
  profile:()=>typeof profile!=="undefined"?profile:null,
  resumenDeudaCasa:()=>typeof resumenDeudaCasa==="function"?resumenDeudaCasa:null,
  renderHistorial:()=>typeof renderHistorial==="function"?renderHistorial:null};
 const g=n=>G[n]?.();
 const lista=n=>{const v=g(n);return Array.isArray(v)?v:[];};
 const pesos=n=>new Intl.NumberFormat("es-MX",{style:"currency",currency:"MXN",maximumFractionDigits:0}).format(n||0);

 // Estado de una casa a partir de cuotas, pagos y controles ya cargados.
 function estadoCasa(numero){
  const casa=lista("casas").find(c=>String(c.numero)===String(numero));
  if(!casa)return {numero,estado:"sinregistro",casa:null,deuda:0,residentes:0};
  const r=typeof g("resumenDeudaCasa")==="function"?g("resumenDeudaCasa")(casa.id):{deuda:0,vencidas:0,pendientes:0};
  const residentes=lista("profiles").filter(p=>String(p.casa_id)===String(casa.id)&&p.rol==="residente"&&p.activo!==false).length;
  const suspendida=lista("controles").some(c=>String(c.casa_id)===String(casa.id)&&c.estado==="suspendido");
  const estado=suspendida?"suspendida":r.vencidas>0?"vencida":r.deuda>0.009?"debe":"corriente";
  return {numero,estado,casa,deuda:r.deuda||0,vencidas:r.vencidas||0,residentes};
 }
 function seleccionada(){return document.getElementById("histResidente")?.value||"";}
 function abrir(x){
  const sel=document.getElementById("histResidente");
  if(!sel||!x.casa)return;
  sel.value=String(x.casa.id);
  if(typeof g("renderHistorial")==="function")g("renderHistorial")();
  document.getElementById("fichaCasa")?.scrollIntoView({behavior:"smooth",block:"start"});
 }
 function casaEl(x,abajo){
  const e=ESTADOS[x.estado];
  const titulo="Casa "+x.numero+" · "+e.txt+(x.deuda>0.009?" · "+pesos(x.deuda):"")+(x.casa?" · "+(x.residentes===1?"1 residente":x.residentes+" residentes"):"");
  const b=document.createElement("button");
  b.type="button";
  b.className="mc-lote mc-"+x.estado+(abajo?" mc-abajo":"")+(x.casa&&String(x.casa.id)===seleccionada()?" mc-sel":"");
  b.title=titulo;b.setAttribute("aria-label",titulo);
  if(!x.casa)b.disabled=true;
  b.innerHTML='<span class="mc-cochera" aria-hidden="true"></span><span class="mc-techo" aria-hidden="true"><span class="mc-num"></span></span>'+
   (x.casa&&!x.residentes?'<span class="mc-vacia" aria-hidden="true" title="Sin residentes">∅</span>':"");
  b.querySelector(".mc-num").textContent=x.numero;
  b.onclick=()=>abrir(x);
  return b;
 }
 function render(){
  const root=document.getElementById("mapaCasasRoot");
  const rol=g("profile")?.rol;
  if(!root)return;
  if(rol!=="owner"&&rol!=="admin"){root.hidden=true;return;}
  root.hidden=false;
  const arriba=ARRIBA.map(n=>estadoCasa(n)),abajo=ABAJO.map(n=>estadoCasa(n)),todas=[...arriba,...abajo];
  const cuenta=k=>todas.filter(x=>x.estado===k).length;
  const fila=(xs,ab)=>{const f=document.createElement("div");f.className="mc-fila"+(ab?" mc-fila-abajo":"");xs.forEach(x=>f.append(casaEl(x,ab)));return f;};
  const calle=document.createElement("div");calle.className="mc-calle";calle.innerHTML='<span>CALLE</span>';
  const casasEl=document.createElement("div");casasEl.className="mc-casas";casasEl.append(fila(arriba,false),calle,fila(abajo,true));
  const pasto=document.createElement("div");pasto.className="mc-pasto";pasto.innerHTML='<span>TERRENO<br>DE PASTO</span>';
  const plano=document.createElement("div");plano.className="mc-plano";plano.append(casasEl,pasto);
  const scroll=document.createElement("div");scroll.className="mc-scroll";scroll.append(plano);
  const ley=document.createElement("div");ley.className="mc-leyenda";
  for(const k of ["corriente","debe","vencida","suspendida"]){const s=document.createElement("span");s.innerHTML='<i class="mc-dot mc-'+k+'"></i>';s.append(ESTADOS[k].txt+" ("+cuenta(k)+")");ley.append(s);}
  const v=document.createElement("span");v.textContent="∅ Sin residentes";ley.append(v);
  const enc=document.createElement("div");enc.className="mc-enc";
  enc.innerHTML='<div><h3>🏘️ Mapa de la privada</h3><p class="muted">Toca una casa para ver su historial.</p></div>';
  const chip=document.createElement("span");chip.className="mc-chip";chip.textContent=todas.filter(x=>x.casa).length+" casas · 2 filas";enc.append(chip);
  const desliza=document.createElement("p");desliza.className="mc-desliza";desliza.textContent="↔️ Desliza el mapa para ver todas las casas.";
  root.replaceChildren(enc,desliza,scroll,ley);
  // En pantallas angostas, deja visible la casa elegida.
  const sel=scroll.querySelector(".mc-sel");
  if(sel&&scroll.scrollWidth>scroll.clientWidth)scroll.scrollLeft=Math.max(0,sel.offsetLeft-scroll.clientWidth/2+sel.offsetWidth/2);
 }
 if(typeof window!=="undefined"){
  window.mapaCasasRender=render;
  window.mapaCasasEstado=numero=>{const x=estadoCasa(numero);return x.casa?{estado:x.estado,...ESTADOS[x.estado]}:null;};
 }
 if(typeof module!=="undefined")module.exports={ARRIBA,ABAJO,ESTADOS};
})();
