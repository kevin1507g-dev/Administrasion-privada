// Personas SIN cuenta en la plataforma con huella en el lector, vinculadas a una casa que elige Administración.
// Sus aperturas siguen las reglas de esa casa (adeudo, control suspendido, mantenimiento) en el servidor.
(()=>{
 "use strict";
 const $=id=>document.getElementById(id);
 const esAdmin=()=>typeof profile!=="undefined"&&["admin","owner"].includes(profile?.rol);
 const limpiar=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const uuid=s=>String(s??"").replace(/[^0-9a-f-]/gi,"");
 let personas=[], editando=null, cargando=false;

 function llenarCasas(){
  const sel=$("huellaPersonaCasa");
  if(!sel)return;
  const lista=(typeof casas!=="undefined"&&Array.isArray(casas)?casas:[]).filter(c=>c.activo!==false)
   .sort((a,b)=>String(a.numero).localeCompare(String(b.numero),"es",{numeric:true}));
  const actual=sel.value;
  sel.innerHTML='<option value="">Selecciona la casa…</option>'+lista.map(c=>`<option value="${uuid(c.id)}">Casa ${limpiar(c.numero)}</option>`).join("");
  if(actual&&lista.some(c=>String(c.id)===actual))sel.value=actual;
 }
 function celdaDedo(p,dedo){
  const h=(p.huellas||[]).find(x=>x.dedo===dedo);
  const pid=uuid(p.id);
  if(h?.estado==="registrada"){
   return `✅ Registrada${h.ultimo_uso_at?`<div class="muted" style="font-size:12px">Último uso: ${limpiar(new Date(h.ultimo_uso_at).toLocaleString("es-MX"))}</div>`:""}
    <div style="margin-top:6px"><button type="button" class="danger mini" onclick="huellaBorrar('${uuid(h.id)}')">🗑️ Borrar</button></div>`;
  }
  const estado=h?.estado==="error"?'<div class="muted" style="font-size:12px">Error en la captura</div>':"";
  return `${estado}<button type="button" class="primary mini" onclick="huellaPersonaRegistrar('${pid}','${dedo}')">🖐️ Capturar</button>`
   +(dedo==="indice_izquierdo"?'<div class="muted" style="font-size:12px">Peatonal: próximamente</div>':"");
 }
 function pintar(){
  const body=$("huellaPersonasTabla");
  if(!body)return;
  body.innerHTML=personas.map(p=>`<tr>
    <td><strong>${limpiar(p.nombre)}</strong>${p.nota?`<div class="muted" style="font-size:12px">${limpiar(p.nota)}</div>`:""}</td>
    <td>Casa ${limpiar(p.casa)}</td>
    <td>${celdaDedo(p,"indice_derecho")}</td>
    <td>${celdaDedo(p,"indice_izquierdo")}</td>
    <td><button type="button" class="mini" onclick="huellaPersonaEditar('${uuid(p.id)}')">✏️ Editar</button>
      <button type="button" class="danger mini" onclick="huellaPersonaBaja('${uuid(p.id)}')">Dar de baja</button></td>
  </tr>`).join("")||'<tr><td colspan="5" class="muted">Todavía no hay personas sin cuenta.</td></tr>';
 }
 async function cargar(){
  if(!esAdmin()||cargando||!$("huellaPersonasTabla"))return;
  cargando=true;
  try{
   llenarCasas();
   const {data,error}=await sb.rpc("huella_personas_listar");
   if(error)throw error;
   personas=Array.isArray(data)?data:[];
   pintar();
  }catch(e){
   $("huellaPersonasTabla").innerHTML='<tr><td colspan="5" class="muted">'+limpiar("No se pudieron consultar: "+(e?.message||"intenta de nuevo"))+'</td></tr>';
  }finally{cargando=false;}
 }
 function mensaje(t){const m=$("huellaPersonaMensaje");if(m)m.textContent=t||"";}

 window.huellaPersonasCargar=cargar;
 window.huellaPersonaEditar=id=>{
  const p=personas.find(x=>x.id===id)||null;
  editando=p?p.id:null;
  llenarCasas();
  $("huellaPersonaCasa").value=p?p.casa_id:"";
  $("huellaPersonaNombre").value=p?p.nombre:"";
  $("huellaPersonaNota").value=p?(p.nota||""):"";
  $("huellaPersonaGuardarBtn").textContent=p?"💾 Guardar cambios":"➕ Agregar persona";
  $("huellaPersonaCancelarBtn").classList.toggle("hidden",!p);
  if(p)$("huellaPersonaNombre").focus();
  mensaje(p?"Editando a "+p.nombre+". Si cambias la casa, sus huellas pasan a la nueva casa.":"");
 };
 window.huellaPersonaGuardar=async()=>{
  if(!esAdmin())return;
  const casa=$("huellaPersonaCasa").value, nombre=$("huellaPersonaNombre").value.trim(), nota=$("huellaPersonaNota").value.trim();
  if(!casa)return mensaje("Selecciona la casa.");
  if(nombre.length<2)return mensaje("Escribe el nombre.");
  const btn=$("huellaPersonaGuardarBtn");btn.disabled=true;
  try{
   const {error}=await sb.rpc("huella_persona_guardar",{p_casa:casa,p_nombre:nombre,p_nota:nota||null,p_id:editando});
   if(error)throw error;
   const eraEdicion=!!editando;
   window.huellaPersonaEditar(null);
   mensaje(eraEdicion?"✅ Cambios guardados.":"✅ Persona agregada. Ahora pulsa «🖐️ Capturar» con la persona frente al lector.");
   await cargar();
  }catch(e){mensaje("No se pudo guardar: "+String(e?.message||"").replace(/^.*?ERROR:\s*/,""));}
  finally{btn.disabled=false;}
 };
 window.huellaPersonaBaja=async id=>{
  const p=personas.find(x=>x.id===id);
  if(!p||!confirm(`¿Dar de baja a ${p.nombre} (casa ${p.casa})?\n\nSus huellas dejan de abrir de inmediato y se borran del lector.`))return;
  try{
   const {error}=await sb.rpc("huella_persona_baja",{p_id:id});
   if(error)throw error;
   if(editando===id)window.huellaPersonaEditar(null);
   mensaje("Persona dada de baja. Sus huellas ya no abren.");
   await cargar();
  }catch(e){mensaje("No se pudo dar de baja: "+String(e?.message||"").replace(/^.*?ERROR:\s*/,""));}
 };

 // Se actualiza junto con las solicitudes de huellas (al abrir la sección y en el refresco automático).
 const original=window.cargarSolicitudesHuellas;
 if(typeof original==="function"){
  window.cargarSolicitudesHuellas=async(...args)=>{
   const r=await original(...args);
   if(esAdmin()&&$("biometrico")?.classList.contains("active"))cargar();
   return r;
  };
 }
})();
