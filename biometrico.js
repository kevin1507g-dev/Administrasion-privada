/* Huellas por cuenta. La captura la hace el lector R503 Pro (ESP32) por orden remota: ver huellas-lector.js. */
let bioSolicitudesEnCarga=false, bioSolicitudGuardando=false, bioSolicitudesActuales=[];
// Índice derecho → portón; índice izquierdo → puerta peatonal (próximamente hasta que Sistema Admin la habilite).
// Pulgar derecho → portón 2 hojas: solo cuentas de Administración y Sistema Admin.
const bioNombresDedo={indice_derecho:'Índice derecho · Portón',indice_izquierdo:'Índice izquierdo · Puerta peatonal',pulgar_derecho:'Pulgar derecho · Portón 2 hojas'};
function actualizarBotonesHuella(){
 const residente=profile?.rol==='residente';
 const casa=profile?.casa_id?casaPorId(profile.casa_id):null;
 const autorizada=!!(residente && user?.id && casa && casa.activo!==false
    && profile.activo!==false && profile.estado_registro==='aprobado');
 const consentimiento=!!document.getElementById('bioConsentimiento')?.checked;
 const info=document.getElementById('bioMiCasa');
 if(info && residente)info.textContent=autorizada
    ?'Casa '+casaNumero(profile.casa_id)+' · '+(profile.nombre||'Residente')
    :'Tu cuenta debe estar aprobada y vinculada a una casa activa.';
 for(const [dedo,id] of [['indice_derecho','bioSolicitarDerecho'],['indice_izquierdo','bioSolicitarIndice']]){
   const btn=document.getElementById(id);
   if(!btn)continue;
   const existente=bioSolicitudesActuales.some(x=>x.residente_id===user?.id && x.dedo===dedo
     && ['pendiente_captura','registrada'].includes(x.estado));
   btn.disabled=!autorizada||!consentimiento||bioSolicitudGuardando||bioSolicitudesEnCarga||existente;
   btn.textContent=existente?'Solicitud existente':('Solicitar '+(dedo==='indice_izquierdo'?'índice izquierdo':'índice derecho'));
 }
}
function bioNombreEstado(estado){
 return estado==='pendiente_captura'?'Pendiente: captúrala en el lector':
        estado==='registrada'?'✅ Registrada':
        estado==='cancelada'?'Cancelada / borrada':estado==='error'?'Error en la captura: intenta de nuevo':estado;
}
async function cargarSolicitudesHuellas(){
 if(bioSolicitudesEnCarga || !profile || !user || !['owner','admin','residente'].includes(profile.rol))return;
 bioSolicitudesEnCarga=true;
 actualizarBotonesHuella();
 try{
   const {data,error}=await sb.from('solicitudes_huella')
      .select('id,residente_id,casa_id,dedo,estado,created_at,ultimo_uso_at')
      .is('persona_id',null) // Las personas sin cuenta tienen su propia tabla (huellas-personas.js)
      .order('created_at',{ascending:false}).limit(250);
   if(error)throw error;
   bioSolicitudesActuales=data||[];
   const propias=bioSolicitudesActuales.filter(x=>x.residente_id===user?.id);
   const body=document.getElementById('bioMisSolicitudes');
   if(body && profile.rol==='residente'){
     body.innerHTML=propias.map(x=>`<tr>
       <td>${esc(bioNombresDedo[x.dedo]||x.dedo)}</td>
       <td>${esc(bioNombreEstado(x.estado))}</td>
       <td>${esc(new Date(x.created_at).toLocaleString('es-MX'))}</td>
       <td>${bioAccionesHuella(x,true)}</td>
     </tr>`).join('')||'<tr><td colspan="4" class="muted">Aún no has solicitado huellas.</td></tr>';
   }
   const adminBody=document.getElementById('bioAdminSolicitudes');
   if(adminBody && isAdminProfileRole(profile.rol)){
     adminBody.innerHTML=bioSolicitudesActuales.map(x=>{
       const residente=profiles.find(p=>p.id===x.residente_id);
       const puedeEliminar=profile?.rol==='owner' && profile.activo===true &&
         profile.estado_registro==='aprobado' && x.estado==='pendiente_captura';
       return `<tr>
         <td>${esc(residente?.nombre||'Residente')}
           <div style="margin-top:9px">${bioAccionesHuella(x,false)}</div>
           ${puedeEliminar?`<div style="margin-top:9px">
             <button type="button" class="danger mini" onclick="eliminarSolicitudHuellaSistemaAdmin('${x.id}')">🗑️ Eliminar solicitud</button>
           </div>`:''}
         </td>
         <td>${esc(x.casa_id?casaNumero(x.casa_id):(residente?.rol==='owner'?'Sistema Admin':residente?.rol==='admin'?'Administración':'—'))}</td>
         <td>${esc(bioNombresDedo[x.dedo]||x.dedo)}</td>
         <td>${esc(bioNombreEstado(x.estado))}</td>
         <td>${esc(new Date(x.created_at).toLocaleString('es-MX'))}</td>
       </tr>`;
     }).join('')||'<tr><td colspan="5" class="muted">Todavía no hay solicitudes de huellas.</td></tr>';
   }
 }catch(e){
   const msg='No se pudieron consultar las solicitudes: '+(e?.message||'verifica Supabase');
   const propia=document.getElementById('bioResidenteMensaje');
   if(propia && profile.rol==='residente')propia.textContent=msg;
   const adminBody=document.getElementById('bioAdminSolicitudes');
   if(adminBody && isAdminProfileRole(profile.rol))adminBody.innerHTML='<tr><td colspan="5" class="muted">'+esc(msg)+'</td></tr>';
   bioSolicitudesActuales=[];
 }finally{bioSolicitudesEnCarga=false;actualizarBotonesHuella();window.solicitudesUnificadasActualizar?.();}
}
// Botones por huella: capturar en el lector (pendiente o con error), borrar (registrada) y cancelar la solicitud.
function bioAccionesHuella(x,propia){
 const id=String(x.id).replace(/[^0-9a-f-]/gi,'');
 const botones=[];
 if(['pendiente_captura','error'].includes(x.estado))
  botones.push(`<button type="button" class="primary mini" onclick="huellaCapturar('${id}')">🖐️ Capturar en el lector</button>`);
 if(x.estado==='registrada'){
  botones.push(`<button type="button" class="danger mini" onclick="huellaBorrar('${id}')">🗑️ Borrar huella</button>`);
  if(x.ultimo_uso_at)botones.push(`<div class="muted" style="font-size:12px">Último uso: ${esc(new Date(x.ultimo_uso_at).toLocaleString('es-MX'))}</div>`);
 }
 if(propia&&x.estado==='pendiente_captura')
  botones.push(`<button type="button" class="mini" onclick="cancelarSolicitudHuella('${id}')">Cancelar solicitud</button>`);
 return botones.join(' ')||'—';
}
async function solicitarHuellaResidente(dedo){
 if(profile?.rol!=='residente'||!user?.id||bioSolicitudGuardando||bioSolicitudesEnCarga)return;
 if(!Object.prototype.hasOwnProperty.call(bioNombresDedo,dedo)||dedo==='pulgar_derecho')return;
 const casa=profile.casa_id?casaPorId(profile.casa_id):null;
 const msg=document.getElementById('bioResidenteMensaje');
 if(!casa || casa.activo===false || profile.activo===false || profile.estado_registro!=='aprobado'){
   if(msg)msg.textContent='Necesitas una cuenta aprobada y una casa activa.';return;
 }
 if(!document.getElementById('bioConsentimiento')?.checked){
   if(msg)msg.textContent='Confirma que solicitas registrar tu propia huella.';return;
 }
 bioSolicitudGuardando=true;actualizarBotonesHuella();
 try{
   const {error}=await sb.from('solicitudes_huella').insert({
     residente_id:user.id,casa_id:profile.casa_id,dedo,estado:'pendiente_captura'
   });
   if(error)throw error;
   if(msg)msg.textContent='Solicitud guardada para tu casa. Tu huella queda pendiente de capturarse en el lector físico R503Pro.';
   await cargarSolicitudesHuellas();
 }catch(e){
   if(msg)msg.textContent=e?.code==='23505'?'Ya existe una solicitud vigente para ese dedo.':
     'No se pudo registrar: '+(e?.message||'intenta de nuevo');
 }finally{bioSolicitudGuardando=false;actualizarBotonesHuella();}
}
async function cancelarSolicitudHuella(id){
 if(profile?.rol!=='residente'||!user?.id||bioSolicitudGuardando)return;
 const item=bioSolicitudesActuales.find(x=>x.id===id && x.residente_id===user.id);
 if(!item||item.estado!=='pendiente_captura')return;
 if(!confirm('¿Cancelar esta solicitud que todavía no ha sido capturada?'))return;
 bioSolicitudGuardando=true;actualizarBotonesHuella();
 const msg=document.getElementById('bioResidenteMensaje');
 try{
   const {data,error}=await sb.from('solicitudes_huella').delete()
     .eq('id',id).eq('residente_id',user.id).eq('estado','pendiente_captura').select('id');
   if(error)throw error;
   if(!data?.length)throw Error('La solicitud ya no está pendiente o no tienes permiso para cancelarla.');
   if(msg)msg.textContent='Solicitud pendiente cancelada.';
   await cargarSolicitudesHuellas();
 }catch(e){if(msg)msg.textContent='No se pudo cancelar: '+(e?.message||'intenta de nuevo');}
 finally{bioSolicitudGuardando=false;actualizarBotonesHuella();}
}

/* La política RLS existente sólo autoriza al propietario (Sistema Admin)
   a eliminar solicitudes en estado pendiente_captura. No modifica
   huellas inscritas, plantillas biométricas ni al R503Pro. */
let bioEliminacionOwnerBusy=false;
async function eliminarSolicitudHuellaSistemaAdmin(id){
 if(bioEliminacionOwnerBusy||bioSolicitudesEnCarga||!user||
    profile?.rol!=='owner'||profile?.activo!==true||
    profile?.estado_registro!=='aprobado')return;
 const solicitud=bioSolicitudesActuales.find(x=>x.id===id);
 if(!solicitud||solicitud.estado!=='pendiente_captura'){
  alert('Esta solicitud ya no está pendiente. Actualiza la lista.');
  return;
 }
 const nombre=profiles.find(p=>p.id===solicitud.residente_id)?.nombre||'Residente';
 const casa=casaNumero(solicitud.casa_id)||'sin número';
 if(!confirm('¿Eliminar esta solicitud de huella pendiente?\n\n'+
    nombre+' · Casa '+casa+'\n'+
    (bioNombresDedo[solicitud.dedo]||solicitud.dedo)+
    '\n\nLa petición desaparecerá de la lista, pero no se eliminarán huellas ya registradas en el lector.'))return;
 bioEliminacionOwnerBusy=true;
 try{
  const {data,error}=await sb.from('solicitudes_huella').delete()
   .eq('id',id).eq('estado','pendiente_captura').select('id');
  if(error)throw error;
  if(!data?.length)throw new Error('No se eliminó: la solicitud ya cambió de estado o no tienes permiso.');
  bioSolicitudesActuales=bioSolicitudesActuales.filter(x=>x.id!==id);
  await cargarSolicitudesHuellas();
  alert('✅ Solicitud pendiente eliminada. No se modificaron huellas físicas.');
 }catch(e){
  alert('No se pudo eliminar la solicitud: '+(e?.message||'Intenta de nuevo.'));
 }finally{
  bioEliminacionOwnerBusy=false;
 }
}
