/* Teléfonos: quién falta de registrar + llamadas automáticas de aviso antes del corte.
   Solo Sistema Admin / Administrador. Nunca recibe números completos (últimos 4). */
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
 const ESTADOS={
  sin_telefono:{t:"❌ Sin teléfono",c:"tp-rojo"},
  sin_verificar:{t:"⚠️ Registrado sin verificar",c:"tp-amarillo"},
  listo:{t:"✅ Verificado",c:"tp-verde"},
 };
 const money=n=>"$"+Number(n||0).toLocaleString("es-MX",{minimumFractionDigits:2,maximumFractionDigits:2});
 const fecha=s=>{if(!s)return "—";const [a,m,d]=String(s).slice(0,10).split("-");return d+"/"+m+"/"+a;};
 const err=e=>String(e?.message||e||"Error").replace(/^.*?:\s*/,"");

 // Resumen puro (probado en tests).
 function resumen(casas){
  const r={total:0,sin_telefono:0,sin_verificar:0,listo:0};
  for(const c of casas||[]){r.total++;if(r[c.estado]!=null)r[c.estado]++;}
  return r;
 }

 let filtro="faltan",datos=[];
 async function cargarPendientes(){
  const root=el("telefonosPendientesRoot");
  if(!root||!["owner","admin"].includes(rol()))return;
  root.replaceChildren(h("p",{class:"muted",text:"Cargando…"}));
  const {data,error}=await sb.rpc("telefonos_estado_casas");
  if(error){root.replaceChildren(h("p",{class:"tp-error",text:"No se pudo cargar: "+err(error)}));return;}
  datos=Array.isArray(data)?data:[];
  pintarPendientes();
 }
 function pintarPendientes(){
  const root=el("telefonosPendientesRoot");if(!root)return;
  const r=resumen(datos);
  const chip=(id,txt)=>h("button",{type:"button",class:"tp-chip"+(filtro===id?" tp-on":""),onclick:()=>{filtro=id;pintarPendientes();}},txt);
  const lista=datos.filter(c=>filtro==="todas"||(filtro==="faltan"?c.estado!=="listo":c.estado===filtro));
  const filas=lista.map(c=>{
   const e=ESTADOS[c.estado]||ESTADOS.sin_telefono;
   const res=(c.residentes||[]).length?(c.residentes||[]).join(", "):"Sin residentes registrados";
   const cont=(c.contactos||[]).map(t=>(t.slot==="principal"?"Principal":"Respaldo")+" ••"+(t.ultimos4||"????")+
     (t.verificado?" ✔":" (sin verificar)")+(t.consentimiento?"":" · sin consentimiento")).join(" · ");
   return h("div",{class:"tp-fila"},
    h("strong",{class:"tp-casa",text:"Casa "+c.casa}),
    h("span",{class:"tp-estado "+e.c,text:e.t}),
    h("div",{class:"tp-det"},h("div",{text:"👥 "+res}),cont?h("div",{class:"muted",text:"📞 "+cont}):null));
  });
  root.replaceChildren(
   h("div",{class:"tp-resumen"},
    h("div",{class:"tp-kpi tp-verde"},h("b",{text:String(r.listo)}),h("span",{text:"verificadas"})),
    h("div",{class:"tp-kpi tp-amarillo"},h("b",{text:String(r.sin_verificar)}),h("span",{text:"sin verificar"})),
    h("div",{class:"tp-kpi tp-rojo"},h("b",{text:String(r.sin_telefono)}),h("span",{text:"sin teléfono"}))),
   h("div",{class:"tp-chips"},chip("faltan","Faltan ("+(r.sin_telefono+r.sin_verificar)+")"),chip("sin_telefono","Sin teléfono"),
    chip("sin_verificar","Sin verificar"),chip("listo","Verificadas"),chip("todas","Todas")),
   filas.length?h("div",{class:"tp-lista"},filas):h("p",{class:"muted",text:"🎉 Ninguna casa en este filtro."}),
   h("div",{class:"tp-acciones"},
    h("button",{type:"button",class:"primary",disabled:!(r.sin_telefono+r.sin_verificar),onclick:recordar},"🔔 Recordar a las casas que faltan"),
    h("button",{type:"button",onclick:cargarPendientes},"🔄 Actualizar")),
   h("p",{id:"telefonosPendientesMsg",class:"muted",role:"status","aria-live":"polite"}));
 }
 async function recordar(ev){
  if(!confirm("¿Enviar una notificación a los residentes de las casas que aún no tienen teléfono verificado?"))return;
  ev.target.disabled=true;
  const {data,error}=await sb.rpc("telefonos_recordar_registro");
  const msg=el("telefonosPendientesMsg");
  if(msg)msg.textContent=error?"No se pudo enviar: "+err(error):"Recordatorio enviado a "+(data?.enviadas||0)+" residente(s).";
  ev.target.disabled=false;
 }

 // ---- Avisos de corte ----
 const ESTADO_LLAMADA={enviada:"📞 Llamada enviada",error:"⚠️ Error",sin_telefono:"❌ Sin teléfono verificado",pendiente:"⏳ Pendiente"};
 async function cargarCorte(){
  const root=el("corteLlamadasRoot");
  if(!root||!["owner","admin"].includes(rol()))return;
  root.replaceChildren(h("p",{class:"muted",text:"Cargando…"}));
  const {data,error}=await sb.rpc("corte_llamadas_panel");
  if(error){root.replaceChildren(h("p",{class:"tp-error",text:"No se pudo cargar: "+err(error)}));return;}
  pintarCorte(data||{});
 }
 function pintarCorte(d){
  const root=el("corteLlamadasRoot");if(!root)return;
  const cfg=d.config||{habilitado:false,dias_antes:[3,1]};
  const owner=rol()==="owner";
  const dias=new Set(cfg.dias_antes||[]);
  const chk=h("input",{type:"checkbox",id:"corteHabilitado",checked:!!cfg.habilitado,disabled:!owner});
  const diasBox=h("div",{class:"tp-chips"},[5,3,2,1].map(n=>h("label",{class:"tp-chip"},
   h("input",{type:"checkbox",value:String(n),checked:dias.has(n),disabled:!owner})," "+(n===1?"1 día antes":n+" días antes"))));
  const msg=h("p",{class:"muted",role:"status","aria-live":"polite"});
  const guardar=async()=>{
   const sel=[...diasBox.querySelectorAll("input:checked")].map(x=>Number(x.value));
   if(!sel.length){msg.textContent="Elige al menos un aviso.";return;}
   const {error}=await sb.rpc("corte_llamadas_configurar",{p_habilitado:chk.checked,p_dias:sel});
   msg.textContent=error?"No se guardó: "+err(error):"✅ Configuración guardada.";
  };
  const probar=async(ev)=>{
   if(!confirm("Se hará una llamada de prueba a TU teléfono verificado de Sistema Admin. ¿Continuar?"))return;
   ev.target.disabled=true;msg.textContent="Llamando…";
   try{
    const {data,error}=await sb.functions.invoke("corte-llamar-residente",{body:{modo:"prueba"}});
    let m=data?.mensaje||data?.error;
    if(error){try{m=(await error.context?.json())?.error||error.message;}catch(_){m=error.message;}}
    msg.textContent=(data?.ok?"✅ ":"⚠️ ")+(m||"Sin respuesta");
   }finally{ev.target.disabled=false;}
  };
  const prox=(d.proximas||[]).map(p=>h("div",{class:"tp-fila"},
   h("strong",{class:"tp-casa",text:"Casa "+p.casa}),
   h("span",{class:"tp-estado "+(p.con_telefono?"tp-verde":"tp-rojo"),text:p.con_telefono?"📞 Recibirá llamada":"❌ Sin teléfono verificado"}),
   h("div",{class:"tp-det"},h("div",{text:"Saldo "+money(p.saldo)+" · corte "+fecha(p.fecha_corte)+" (en "+p.dias+(p.dias===1?" día":" días")+")"}),
    p.prorroga?h("div",{class:"muted",text:"Tiene prórroga activa: no se llamará."}):null)));
  const hist=(d.historial||[]).map(x=>h("tr",{},
   h("td",{text:fecha(x.creado_at)}),h("td",{text:x.casa}),h("td",{text:fecha(x.fecha_corte)}),
   h("td",{text:money(x.saldo)}),h("td",{text:(ESTADO_LLAMADA[x.estado]||x.estado)+(x.ultimos4?" ••"+x.ultimos4:"")+(x.error?" · "+x.error:"")})));
  root.replaceChildren(
   h("div",{class:"tp-config"},
    h("label",{class:"tp-switch"},chk," Llamadas automáticas activadas"),
    h("div",{class:"muted",text:"¿Cuándo avisar?"}),diasBox,
    owner?h("div",{class:"tp-acciones"},
     h("button",{type:"button",class:"primary",onclick:guardar},"💾 Guardar"),
     h("button",{type:"button",onclick:probar},"🧪 Llamada de prueba a mi teléfono")):
     h("p",{class:"muted",text:"Solo Sistema Admin puede cambiar esta configuración."}),
    msg),
   h("h4",{text:"Próximos cortes (10 días)"}),
   prox.length?h("div",{class:"tp-lista"},prox):h("p",{class:"muted",text:"No hay casas con corte próximo."}),
   h("h4",{text:"Historial de llamadas"}),
   hist.length?h("div",{class:"tp-tabla"},h("table",{},
    h("thead",{},h("tr",{},["Fecha","Casa","Corte","Saldo","Resultado"].map(t=>h("th",{text:t})))),h("tbody",{},hist)))
    :h("p",{class:"muted",text:"Aún no hay llamadas registradas."}));
 }

 if(typeof window!=="undefined"){
  window.telefonosPendientesCargar=cargarPendientes;
  window.corteLlamadasCargar=cargarCorte;
 }
 if(typeof module!=="undefined")module.exports={resumen};
})();
