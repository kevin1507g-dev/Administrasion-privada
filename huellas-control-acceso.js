// Control de acceso · Huellas por casa.
// Administración y Sistema Admin: ver las huellas registradas de cada casa y
// bloquear/desbloquear huellas individuales o todas las de una casa.
// Residente: consulta de solo lectura de las huellas de su casa.
// El bloqueo lo aplica el servidor (huella_acceso) en cada apertura: no borra
// la huella del lector y no requiere cambiar el firmware.
(function(){
 'use strict';
 const DEDOS={indice_derecho:'Índice derecho · Portón',indice_izquierdo:'Índice izquierdo · Peatonal',pulgar_derecho:'Pulgar derecho · Portón 2 hojas'};
 const TIPOS={residente:'Residente',familiar:'Familiar sin cuenta',admin:'Administrador',owner:'Sistema Admin',guardia:'Guardia'};
 let datos=[],cargando=false,ocupado=false,ultimoError='';
 const coll=new Intl.Collator('es',{numeric:true,sensitivity:'base'});

 const rol=()=>typeof profile!=='undefined'&&profile?profile.rol:null;
 const staff=()=>['admin','owner'].includes(rol());
 const e=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const fecha=v=>{const d=v?new Date(v):null;return d&&!isNaN(d)?d.toLocaleString('es-MX',{dateStyle:'medium',timeStyle:'short'}):'—';};

 function titular(h){
  return e(h.titular)+' <span class="muted">· '+e(TIPOS[h.tipo]||'Cuenta')+(h.nota?' ('+e(h.nota)+')':'')+'</span>';
 }
 function estado(h){
  if(!h.bloqueada)return '<span class="hca-ok">✅ Activa</span>';
  const quien=h.bloqueada_por_nombre?' por '+e(h.bloqueada_por_nombre):'';
  return '<span class="hca-bloq">🔒 Bloqueada</span><br><small class="muted">'+e(h.bloqueo_motivo||'')+quien+(h.bloqueada_el?' · '+e(fecha(h.bloqueada_el)):'')+'</small>';
 }
 function grupos(){
  const map=new Map();
  for(const h of datos){
   const k=String(h.casa_id||'sin-casa');
   if(!map.has(k))map.set(k,{clave:k,numero:h.casa_numero,items:[]});
   map.get(k).items.push(h);
  }
  return [...map.values()].sort((a,b)=>{
   const r=coll.compare(String(a.numero),String(b.numero));
   return document.getElementById('ordenControles')?.value==='desc'?-r:r;
  });
 }

 function pintarAdmin(){
  const box=document.getElementById('huellasCasaLista');
  const st=document.getElementById('huellasCasaEstado');
  if(!box||!st)return;
  if(ultimoError){st.textContent='No se pudo consultar: '+ultimoError;return;}
  const filtro=(document.getElementById('huellasCasaBuscar')?.value||'').trim().toLowerCase();
  const abiertas=new Set([...box.querySelectorAll('details[open]')].map(d=>d.dataset.casa));
  const lista=grupos().filter(g=>!filtro||('casa '+g.numero).toLowerCase().includes(filtro)||
   g.items.some(h=>String(h.titular).toLowerCase().includes(filtro)));
  const total=datos.length,bloq=datos.filter(h=>h.bloqueada).length;
  st.textContent=total+' huella(s) registradas · '+bloq+' bloqueada(s) · '+grupos().length+' casa(s)';
  box.innerHTML=lista.map(g=>{
   const b=g.items.filter(h=>h.bloqueada).length;
   const gestionables=g.items.filter(h=>h.puede_bloquear);
   const resumen=g.items.length+' huella'+(g.items.length===1?'':'s')+' · '+(g.items.length-b)+' activas · '+b+' bloqueadas';
   const filas=g.items.map(h=>{
    let accion='<span class="muted">—</span>';
    if(h.puede_bloquear)accion=h.bloqueada
     ?'<button type="button" data-hca="desbloquear" data-id="'+e(h.id)+'">🔓 Desbloquear</button>'
     :'<button type="button" class="danger" data-hca="bloquear" data-id="'+e(h.id)+'">🔒 Bloquear</button>';
    else if(h.tipo==='owner'||h.tipo==='admin')accion='<span class="muted">Solo Sistema Admin</span>';
    return '<tr'+(h.bloqueada?' class="hca-fila-bloq"':'')+'><td>'+titular(h)+'</td><td>'+e(DEDOS[h.dedo]||h.dedo)+(Number.isInteger(h.slot)?' <small class="muted">#'+h.slot+'</small>':'')+
     '</td><td>'+estado(h)+'</td><td>'+e(fecha(h.ultimo_uso_at))+'</td><td>'+accion+'</td></tr>';
   }).join('');
   const masivo=gestionables.length>1
    ?'<div class="actions hca-masivo">'+
      (gestionables.some(h=>!h.bloqueada)?'<button type="button" class="danger" data-hca="bloquear-casa" data-casa="'+e(g.clave)+'">🔒 Bloquear todas las huellas de la casa</button>':'')+
      (gestionables.some(h=>h.bloqueada)?'<button type="button" data-hca="desbloquear-casa" data-casa="'+e(g.clave)+'">🔓 Desbloquear todas</button>':'')+
     '</div>':'';
   return '<details class="hca-casa" data-casa="'+e(g.clave)+'"'+(abiertas.has(g.clave)||filtro?' open':'')+'>'+
    '<summary><strong>Casa '+e(g.numero)+'</strong> <span class="muted">— '+resumen+'</span>'+(b?' <span class="hca-bloq">🔒</span>':'')+'</summary>'+
    masivo+
    '<div class="table"><table><thead><tr><th>Titular</th><th>Dedo / acceso</th><th>Estado</th><th>Último uso</th><th>Acciones</th></tr></thead><tbody>'+filas+'</tbody></table></div></details>';
  }).join('')||'<p class="muted">'+(filtro?'Sin resultados para la búsqueda.':'No hay huellas registradas.')+'</p>';
 }

 function pintarResidente(){
  const body=document.getElementById('huellasMiCasaRows');
  if(!body)return;
  if(ultimoError){body.innerHTML='<tr><td colspan="3" class="muted">No se pudo consultar: '+e(ultimoError)+'</td></tr>';return;}
  body.innerHTML=datos.map(h=>'<tr><td>'+titular(h)+'</td><td>'+e(DEDOS[h.dedo]||h.dedo)+'</td><td>'+
   (h.bloqueada?'<span class="hca-bloq">🔒 Bloqueada</span>':'<span class="hca-ok">✅ Activa</span>')+'</td></tr>').join('')||
   '<tr><td colspan="3" class="muted">Tu casa no tiene huellas registradas. Pide el registro a la administración.</td></tr>';
 }

 function pintar(){staff()?pintarAdmin():pintarResidente();}

 async function cargar(){
  if(cargando||!rol()||typeof sb==='undefined')return;
  if(!['admin','owner','residente'].includes(rol()))return;
  cargando=true;
  try{
   const {data,error}=await sb.rpc('huella_control_casas');
   if(error)throw error;
   datos=Array.isArray(data)?data:[];ultimoError='';
  }catch(err){ultimoError=err?.message||'sin conexión';}
  finally{cargando=false;pintar();}
 }

 async function cambiar(ids,bloquear,texto){
  if(ocupado||!staff()||!ids.length)return;
  let motivo=null;
  if(bloquear){
   motivo=prompt(texto+'\n\nLa huella NO se borra del lector: solo deja de abrir hasta que la desbloquees.\n\nMotivo (opcional):','');
   if(motivo===null)return;
  }else if(!confirm(texto))return;
  ocupado=true;
  try{
   const {data,error}=await sb.rpc('huella_bloquear',{p_ids:ids,p_bloquear:bloquear,p_motivo:motivo||null});
   if(error)throw error;
   if(data?.omitidas)alert(data.omitidas+' huella(s) no se modificaron: solo Sistema Admin puede bloquear huellas de Sistema Admin o de otros administradores.');
  }catch(err){alert('No se pudo '+(bloquear?'bloquear':'desbloquear')+': '+(err?.message||'intenta de nuevo'));}
  finally{ocupado=false;await cargar();}
 }

 document.addEventListener('click',ev=>{
  const btn=ev.target.closest?.('[data-hca]');
  if(!btn||!document.getElementById('porton')?.contains(btn))return;
  const accion=btn.dataset.hca;
  if(accion==='bloquear'||accion==='desbloquear'){
   const h=datos.find(x=>x.id===btn.dataset.id);if(!h)return;
   const nombre=h.titular+' · '+(DEDOS[h.dedo]||h.dedo)+' · Casa '+h.casa_numero;
   cambiar([h.id],accion==='bloquear',(accion==='bloquear'?'¿Bloquear la huella de ':'¿Desbloquear la huella de ')+nombre+'?');
  }else if(accion==='bloquear-casa'||accion==='desbloquear-casa'){
   const bloquear=accion==='bloquear-casa';
   const items=datos.filter(x=>String(x.casa_id||'sin-casa')===btn.dataset.casa&&x.puede_bloquear&&x.bloqueada!==bloquear);
   if(!items.length)return;
   cambiar(items.map(x=>x.id),bloquear,(bloquear?'¿Bloquear ':'¿Desbloquear ')+items.length+' huella(s) de la Casa '+items[0].casa_numero+'?');
  }
 });
 document.addEventListener('input',ev=>{if(ev.target?.id==='huellasCasaBuscar')pintarAdmin();});
 document.addEventListener('change',ev=>{if(ev.target?.id==='ordenControles')pintarAdmin();});

 window.huellasControlAccesoCargar=cargar;
 window.huellasControlAccesoEstado=()=>({datos,ultimoError});
})();
