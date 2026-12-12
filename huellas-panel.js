// Panel único de huellas digitales (Administración / Sistema Admin), organizado como «Controles»:
// lista agrupada por casa (desplegable), orden menor/mayor y búsqueda. Junta las huellas de las
// cuentas (solicitudes_huella) y las de personas sin cuenta (huella_personas).
// Solo dibuja: las acciones usan las funciones existentes y el servidor vuelve a validar todo.
(()=>{
 "use strict";
 const $=id=>document.getElementById(id);
 const DEDOS=[
  ["indice_derecho","Índice der. 🚗 Portón"],
  ["indice_izquierdo","Índice izq. 🚶 Peatonal"],
  ["pulgar_derecho","Pulgar der. 🚛 2 hojas"]
 ];
 const VIGENTES=["pendiente_captura","registrada","error"];
 const limpiar=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const uuid=s=>String(s??"").replace(/[^0-9a-f-]/gi,"");
 const normal=s=>String(s??"").normalize("NFD").replace(/[̀-ͯ]/g,"").toLowerCase().trim();
 const coll=new Intl.Collator("es",{numeric:true,sensitivity:"base"});
 const leer=(f,def)=>{try{const v=f();return v??def;}catch(_){return def;}};
 const fecha=s=>{const d=new Date(s||"");return isNaN(d)?"":d.toLocaleString("es-MX");};
 const esAdmin=()=>["admin","owner"].includes(leer(()=>profile?.rol,""));
 const rolTexto=r=>r==="owner"?"Sistema Admin":r==="admin"?"Administración":r==="persona"?"Sin cuenta":"Residente";
 const estadoTexto=e=>e==="registrada"?"✅ Registrada":e==="pendiente_captura"?"⏳ Pendiente de captura":e==="error"?"⚠️ Error en la captura":e;

 function puedeEliminarPendiente(x){
  const p=leer(()=>profile,null);
  return p?.rol==="owner"&&p.activo===true&&p.estado_registro==="aprobado"&&x.estado==="pendiente_captura";
 }
 function puedeRegistrarCuenta(uid,dedo,rol){
  if(dedo==="pulgar_derecho"&&!["admin","owner"].includes(rol))return false;
  const sel=$("bioResidente");
  return !!sel&&[...sel.options].some(o=>o.value===uid);
 }

 // Agrupa todo por casa. Las cuentas administrativas sin casa van en su propio grupo.
 function agrupar(){
  const sols=leer(()=>bioSolicitudesActuales,[]);
  const perfiles=leer(()=>profiles,[]);
  const pd=window.huellaPersonasDatos?.()||{};
  const personas=Array.isArray(pd.personas)?pd.personas:[];
  const grupos=new Map();
  const grupo=(casaId,numero)=>{
   const clave=casaId?String(casaId):"administracion";
   if(!grupos.has(clave))grupos.set(clave,{clave,casaId:casaId||null,admin:!casaId,
    numero:casaId?(numero||leer(()=>casaNumero(casaId),"")||""):"",gente:new Map()});
   return grupos.get(clave);
  };
  for(const x of (Array.isArray(sols)?sols:[])){
   if(!VIGENTES.includes(x.estado))continue;
   const perfil=perfiles.find(p=>p.id===x.residente_id);
   const rol=perfil?.rol||"residente";
   const casaId=x.casa_id||(rol==="residente"?perfil?.casa_id:null);
   const g=grupo(casaId);
   const clave="c:"+x.residente_id;
   if(!g.gente.has(clave))g.gente.set(clave,{tipo:"cuenta",id:String(x.residente_id),nombre:perfil?.nombre||"Residente",rol,huellas:{}});
   const persona=g.gente.get(clave);
   if(!persona.huellas[x.dedo])persona.huellas[x.dedo]=x; // la lista viene de la más reciente a la más antigua
  }
  for(const p of personas){
   const g=grupo(p.casa_id,p.casa);
   const huellas={};
   for(const h of (Array.isArray(p.huellas)?p.huellas:[]))if(VIGENTES.includes(h.estado)&&!huellas[h.dedo])huellas[h.dedo]=h;
   g.gente.set("p:"+p.id,{tipo:"persona",id:String(p.id),nombre:p.nombre||"Persona",nota:p.nota||"",rol:"persona",huellas});
  }
  return {grupos:[...grupos.values()],error:[window.huellasPanelError,pd.error].filter(Boolean).join(" · ")};
 }

 function celda(persona,dedo){
  const h=persona.huellas[dedo];
  if(persona.tipo==="persona"){
   if(dedo==="pulgar_derecho")return '<span class="muted">—</span>';
   if(h?.estado==="registrada")return `✅ Registrada${h.ultimo_uso_at?`<div class="muted" style="font-size:12px">Último uso: ${limpiar(fecha(h.ultimo_uso_at))}</div>`:""}
    <div style="margin-top:6px"><button type="button" class="danger mini" onclick="huellaBorrar('${uuid(h.id)}')">🗑️ Borrar</button></div>`;
   return (h?`<div class="muted" style="font-size:12px">${limpiar(estadoTexto(h.estado))}</div>`:"")
    +`<button type="button" class="primary mini" onclick="huellaPersonaRegistrar('${uuid(persona.id)}','${dedo}')">🖐️ Capturar</button>`;
  }
  if(h){
   const acciones=leer(()=>bioAccionesHuella(h,false),"");
   const borrar=puedeEliminarPendiente(h)?`<div style="margin-top:6px"><button type="button" class="danger mini" onclick="eliminarSolicitudHuellaSistemaAdmin('${uuid(h.id)}')">🗑️ Eliminar solicitud</button></div>`:"";
   return `${limpiar(estadoTexto(h.estado))}<div style="margin-top:6px">${acciones}</div>${borrar}`;
  }
  return puedeRegistrarCuenta(persona.id,dedo,persona.rol)
   ?`<button type="button" class="mini" onclick="huellasPanelRegistrar('${uuid(persona.id)}','${dedo}')">➕ Registrar</button>`
   :'<span class="muted">—</span>';
 }

 function resumen(g){
  let reg=0,pend=0,err=0;
  for(const p of g.gente.values())for(const h of Object.values(p.huellas)){
   if(h.estado==="registrada")reg++;else if(h.estado==="error")err++;else pend++;
  }
  const n=g.gente.size;
  return `${n} persona${n===1?"":"s"} · ${reg} registrada${reg===1?"":"s"} · ${pend} pendiente${pend===1?"":"s"}`+(err?` · ⚠️ ${err} con error`:"");
 }

 function tablaGrupo(g){
  const dedos=DEDOS.filter(([d])=>d!=="pulgar_derecho"||g.admin);
  const gente=[...g.gente.values()].sort((a,b)=>(a.tipo===b.tipo?0:a.tipo==="cuenta"?-1:1)||coll.compare(a.nombre,b.nombre));
  const filas=gente.map(p=>{
   const acciones=p.tipo==="persona"
    ?`<div class="actions"><button type="button" class="mini" onclick="huellaPersonaEditar('${uuid(p.id)}')">✏️ Editar</button>
      <button type="button" class="danger mini" onclick="huellaPersonaBaja('${uuid(p.id)}')">Dar de baja</button></div>`
    :'<span class="muted">Cuenta</span>';
   return `<tr><td><strong>${limpiar(p.nombre)}</strong><div class="muted" style="font-size:12px">${rolTexto(p.rol)}${p.nota?" · "+limpiar(p.nota):""}</div></td>`
    +dedos.map(([d])=>`<td>${celda(p,d)}</td>`).join("")+`<td>${acciones}</td></tr>`;
  }).join("");
  return `<div class="table"><table><thead><tr><th>Persona</th>${dedos.map(([,t])=>`<th>${t}</th>`).join("")}<th>Acciones</th></tr></thead><tbody>${filas}</tbody></table></div>`;
 }

 function pendientes(grupos){
  const filas=[];
  for(const g of grupos)for(const p of g.gente.values())for(const [dedo,titulo] of DEDOS){
   const h=p.huellas[dedo];
   if(!h||h.estado==="registrada")continue;
   const accion=p.tipo==="persona"
    ?`<button type="button" class="primary mini" onclick="huellaPersonaRegistrar('${uuid(p.id)}','${dedo}')">🖐️ Capturar</button>`
    :leer(()=>bioAccionesHuella(h,false),"")+(puedeEliminarPendiente(h)?` <button type="button" class="danger mini" onclick="eliminarSolicitudHuellaSistemaAdmin('${uuid(h.id)}')">🗑️ Eliminar</button>`:"");
   filas.push({orden:g.admin?"":String(g.numero),html:`<tr><td>${g.admin?"Administración":"Casa "+limpiar(g.numero)}</td><td>${limpiar(p.nombre)}<div class="muted" style="font-size:12px">${rolTexto(p.rol)}</div></td><td>${titulo}</td><td>${limpiar(estadoTexto(h.estado))}${h.created_at?`<div class="muted" style="font-size:12px">${limpiar(fecha(h.created_at))}</div>`:""}</td><td>${accion}</td></tr>`});
  }
  filas.sort((a,b)=>coll.compare(a.orden,b.orden));
  return filas.length
   ?`<div class="table"><table><thead><tr><th>Casa</th><th>Persona</th><th>Dedo</th><th>Estado</th><th>Acción</th></tr></thead><tbody>${filas.map(f=>f.html).join("")}</tbody></table></div>`
   :'<p class="muted">✅ No hay huellas pendientes de captura.</p>';
 }

 function render(){
  const caja=$("huellasPorCasa");
  if(!caja||!esAdmin())return;
  const {grupos,error}=agrupar();
  const modo=$("ordenHuellas")?.value||"asc";
  const q=normal($("buscarHuellas")?.value);
  const abiertas=new Set([...caja.querySelectorAll("details[open]")].map(d=>d.dataset.casa));
  const lista=grupos.filter(g=>!q||normal(g.admin?"administracion sistema admin":"casa "+g.numero).includes(q)
    ||[...g.gente.values()].some(p=>normal(p.nombre).includes(q)))
   .sort((a,b)=>{
    if(a.admin!==b.admin)return a.admin?-1:1;
    const r=coll.compare(String(a.numero),String(b.numero));
    return modo==="desc"?-r:r;
   });
  caja.innerHTML=lista.map(g=>`<details data-casa="${limpiar(g.clave)}"${abiertas.has(g.clave)||q?" open":""} style="border:1px solid #334155;border-radius:12px;margin-top:10px;padding:14px">`
    +`<summary style="cursor:pointer"><strong>${g.admin?"🛡️ Administración y Sistema Admin":"Casa "+limpiar(g.numero||"sin número")}</strong> <span class="muted">— ${resumen(g)}</span></summary>`
    +tablaGrupo(g)+`</details>`).join("")
   ||`<p class="muted">${q?"No hay casas ni personas que coincidan con la búsqueda.":"Todavía no hay huellas registradas ni solicitudes."}</p>`;
  const pend=$("huellasPendientes");
  if(pend)pend.innerHTML=pendientes(grupos);
  let nPend=0;for(const g of grupos)for(const p of g.gente.values())for(const h of Object.values(p.huellas))if(h.estado!=="registrada")nPend++;
  window.huellasSeccionesContador?.(nPend);
  const estado=$("huellasPanelEstado");
  if(estado){
   let reg=0;for(const g of grupos)for(const p of g.gente.values())for(const h of Object.values(p.huellas))if(h.estado==="registrada")reg++;
   const casasN=grupos.filter(g=>!g.admin).length;
   estado.textContent=error||`${reg} huella${reg===1?"":"s"} registrada${reg===1?"":"s"} en ${casasN} casa${casasN===1?"":"s"}.`;
  }
 }

 window.huellasPanelRender=render;
 // Registrar desde la lista: selecciona a la persona en «Registrar huella a una cuenta» y lanza la captura.
 window.huellasPanelRegistrar=(uid,dedo)=>{
  const sel=$("bioResidente");
  if(!sel||![...sel.options].some(o=>o.value===uid)){alert("No puedes registrar huellas de esta cuenta.");return;}
  sel.value=uid;
  leer(()=>actualizarSeleccionBiometrica(),null);
  window.huellaAdminRegistrar?.(dedo);
 };
})();
