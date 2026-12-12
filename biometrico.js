/* Huellas por cuenta. La captura la hace el lector R503 Pro (ESP32) por orden remota: ver huellas-lector.js. */
let bioSolicitudesEnCarga=false, bioSolicitudGuardando=false, bioSolicitudesActuales=[];
// Índice derecho → portón; índice izquierdo → puerta peatonal (próximamente hasta que Sistema Admin la habilite).
// Pulgar derecho → portón 2 hojas: solo cuentas de Administración y Sistema Admin.
const bioNombresDedo={indice_derecho:'Índice derecho · Portón',indice_izquierdo:'Índice izquierdo · Puerta peatonal',pulgar_derecho:'Pulgar derecho · Portón 2 hojas'};
// Los residentes ya no solicitan huellas: la administración las registra en persona. Solo se muestra su casa.
function actualizarBotonesHuella(){
 if(profile?.rol!=='residente')return;
 const casa=profile?.casa_id?casaPorId(profile.casa_id):null;
 const info=document.getElementById('bioMiCasa');
 if(info)info.textContent=casa?'Casa '+casaNumero(profile.casa_id)+' · '+(profile.nombre||'Residente'):'Tu cuenta no está vinculada a una casa activa.';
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
   const propias=bioSolicitudesActuales.filter(x=>x.residente_id===user?.id && x.estado!=='cancelada');
   const body=document.getElementById('bioMisSolicitudes');
   if(body && profile.rol==='residente'){
     body.innerHTML=propias.map(x=>`<tr>
       <td>${esc(bioNombresDedo[x.dedo]||x.dedo)}</td>
       <td>${esc(bioNombreEstado(x.estado))}</td>
       <td>${esc(new Date(x.created_at).toLocaleString('es-MX'))}</td>
       <td>${bioAccionesHuella(x,true)}</td>
     </tr>`).join('')||'<tr><td colspan="4" class="muted">Aún no tienes huellas registradas. Pide el registro a la administración.</td></tr>';
   }
   window.huellasPanelError='';
 }catch(e){
   const msg='No se pudieron consultar las solicitudes: '+(e?.message||'verifica Supabase');
   const propia=document.getElementById('bioResidenteMensaje');
   if(propia && profile.rol==='residente')propia.textContent=msg;
   window.huellasPanelError=msg;
   bioSolicitudesActuales=[];
 }finally{bioSolicitudesEnCarga=false;actualizarBotonesHuella();window.solicitudesUnificadasActualizar?.();
   if(isAdminProfileRole(profile?.rol))window.huellasPanelRender?.();}
}
// Botones por huella: capturar en el lector (pendiente o con error), borrar (registrada) y cancelar la solicitud.
function bioAccionesHuella(x,propia){
 const id=String(x.id).replace(/[^0-9a-f-]/gi,'');
 const botones=[];
 if(!propia&&['pendiente_captura','error'].includes(x.estado))
  botones.push(`<button type="button" class="primary mini" onclick="huellaCapturar('${id}')">🖐️ Capturar en el lector</button>`);
 if(x.estado==='registrada'){
  botones.push(`<button type="button" class="danger mini" onclick="huellaBorrar('${id}')">🗑️ Borrar huella</button>`);
  if(x.ultimo_uso_at)botones.push(`<div class="muted" style="font-size:12px">Último uso: ${esc(new Date(x.ultimo_uso_at).toLocaleString('es-MX'))}</div>`);
 }
 return botones.join(' ')||'—';
}
// Los residentes ya no pueden solicitar ni cancelar solicitudes de huella (el servidor también lo bloquea).
async function solicitarHuellaResidente(){
 const msg=document.getElementById('bioResidenteMensaje');
 if(msg)msg.textContent='El registro de huellas lo hace la administración en persona.';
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
