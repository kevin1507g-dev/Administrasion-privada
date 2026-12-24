/* Control Digital desde Apple Watch / Atajos de iPhone. Solo Sistema Admin.
   El enlace secreto se muestra UNA vez al generarlo; el servidor solo guarda su huella. */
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
 const url=()=>(typeof SB_URL!=="undefined"?SB_URL:"")+"/functions/v1/porton-reloj";
 const fecha=iso=>{try{return new Intl.DateTimeFormat("es-MX",{dateStyle:"medium",timeStyle:"short"}).format(new Date(iso));}catch{return "";}};
 const NOMBRES={porton:"🚗 Portón",porton_2hojas:"🚛 2 hojas",peatonal:"🚶 Peatonal",basura_iniciar:"🚛 Basura",basura_detener:"⏹️ Basura",paqueteria_iniciar:"📦 Paquetería",paqueteria_detener:"⏹️ Paquetería",generar:"🔑 Enlace nuevo",revocar:"🚫 Enlace desactivado"};
 const ATAJOS=[["Abrir portón","porton"],["Abrir 2 hojas","2hojas"],["Camión de basura","basura"],["Paquetería","paqueteria"],["Estado del portón","estado"]];
 const copiar=async(t,b)=>{try{await navigator.clipboard.writeText(t);const o=b.textContent;b.textContent="✅ Copiado";setTimeout(()=>b.textContent=o,1600);}catch{prompt("Copia esto:",t);}};
 const campo=(etiqueta,valor)=>{const b=h("button",{type:"button",text:"📋 Copiar"});b.onclick=()=>copiar(valor,b);
  return h("div",{class:"crl-campo"},h("span",{class:"muted",text:etiqueta}),h("code",{text:valor}),b);};

 function guia(token){
  return h("div",{class:"crl-guia"},
   h("p",{},h("strong",{text:"Guárdalo ahora: este enlace no se vuelve a mostrar."})),
   campo("Dirección",url()),
   campo("Encabezado Authorization",token?"Bearer "+token:"(tu enlace)"),
   h("ol",{},
    h("li",{text:"En tu iPhone abre la app Atajos y toca «+» para crear un atajo nuevo."}),
    h("li",{text:"Agrega la acción «Obtener contenido de URL» y pega la Dirección."}),
    h("li",{text:"Toca la flecha para ver más opciones y en Método elige POST."}),
    h("li",{text:"En «Encabezados» toca «Agregar nuevo encabezado». Del lado izquierdo (Clave) escribe Authorization y del lado derecho (Texto) pega el Encabezado Authorization copiado."}),
    h("li",{text:"En «Solicitar cuerpo» elige JSON y toca «Agregar nuevo campo», tipo Texto. Clave: accion; Texto: el valor de la tabla de abajo (por ejemplo porton)."}),
    h("li",{text:"Agrega la acción «Mostrar resultado» para ver en el reloj si abrió."}),
    h("li",{text:"Ponle nombre (por ejemplo «Abrir portón»), y en sus detalles activa «Mostrar en el Apple Watch». Con Siri basta decir «Oye Siri, abrir portón»."})),
   h("table",{class:"crl-tabla"},h("tr",{},h("th",{text:"Atajo"}),h("th",{text:"accion"})),
    ...ATAJOS.map(([n,a])=>h("tr",{},h("td",{text:n}),h("td",{},h("code",{text:a}))))),
   h("p",{class:"muted",text:"Para cancelar una ventana usa basura_detener o paqueteria_detener. Aplican las mismas reglas del Control Digital: Modo Evento, ESP32 conectado y esperas entre órdenes. Cada uso queda en el historial a tu nombre."}));
 }
 async function cargar(token){
  const root=el("controlRelojRoot");
  if(!root||rol()!=="owner")return;
  const {data,error}=await sb.rpc("reloj_estado");
  if(error){root.replaceChildren(h("p",{class:"tp-error",text:"No se pudo cargar: "+err(error)}));return;}
  const msg=h("span",{class:"muted"});
  const generar=h("button",{type:"button",class:"primary",text:data.activo?"🔄 Generar enlace nuevo":"⌚ Generar enlace"});
  generar.onclick=async()=>{
   if(data.activo&&!confirm("El enlace actual dejará de funcionar y tendrás que actualizar tus atajos. ¿Continuar?"))return;
   generar.disabled=true;msg.textContent="Generando…";
   const r=await sb.rpc("reloj_generar");
   if(r.error){msg.textContent="❌ "+err(r.error);generar.disabled=false;return;}
   cargar(r.data);
  };
  const quitar=data.activo?h("button",{type:"button",text:"🚫 Desactivar",onclick:async()=>{
   if(!confirm("¿Desactivar el enlace? Tus atajos del reloj dejarán de abrir."))return;
   const r=await sb.rpc("reloj_revocar");
   if(r.error){msg.textContent="❌ "+err(r.error);return;}
   cargar();
  }}):null;
  const usos=(data.recientes||[]).map(u=>h("li",{text:(u.ok?"":"❌ ")+(NOMBRES[u.accion]||u.accion)+" · "+fecha(u.at)+(u.detalle&&!u.ok?" · "+u.detalle:"")}));
  root.replaceChildren(
   h("p",{},h("span",{class:"tp-estado "+(data.activo?"tp-verde":"tp-amarillo"),text:data.activo?"✅ Enlace activo":"⚠️ Sin enlace"}),
    data.activo?h("span",{class:"muted",text:" · Creado "+fecha(data.creado_at)+(data.ultimo_uso_at?" · Último uso "+fecha(data.ultimo_uso_at):" · Sin usar")}):null),
   h("div",{class:"crl-acciones"},generar,quitar,msg),
   token?guia(token):h("details",{},h("summary",{text:"¿Cómo se configura el atajo?"}),guia(null)),
   usos.length?h("details",{},h("summary",{text:"Usos recientes"}),h("ul",{class:"crl-usos"},usos)):null);
 }
 if(typeof window!=="undefined")window.controlRelojCargar=cargar;
 if(typeof module!=="undefined")module.exports={ATAJOS,NOMBRES};
})();
