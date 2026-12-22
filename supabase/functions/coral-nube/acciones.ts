// Acciones de Coral en la plataforma. preparar() valida y describe; ejecutar() corre solo tras la
// aprobación del usuario y con SU sesión (dbu), para respetar permisos, reglas y auditoría de la app.
// deno-lint-ignore-file no-explicit-any
type C={db:any,dbu:any,uid:string};
async function ok(p:any):Promise<any>{const r=await p;if(r.error)throw Error(r.error.message);return r.data;}
const S=(description:string,extra:any={})=>({type:"string",description,...extra});
const E=(...v:string[])=>({type:"string",enum:v});
const txt=(v:any,max:number,campo:string,opcional=false)=>{const t=String(v??"").trim();if(!t&&!opcional)throw Error("Falta: "+campo+".");if(t.length>max)throw Error(campo+" es demasiado largo (máximo "+max+").");return t||null;};
const fecha=(v:any,campo="fecha")=>{const t=String(v??"");if(!/^\d{4}-\d{2}-\d{2}$/.test(t)||isNaN(+new Date(t+"T12:00:00Z")))throw Error("Indica "+campo+" como AAAA-MM-DD.");return t;};
const monto=(v:any)=>{const n=Number(v);if(!Number.isFinite(n)||n<=0||n>1e7||Math.abs(n*100-Math.round(n*100))>1e-5)throw Error("Monto no válido.");return Math.round(n*100)/100;};
const pesos=(n:any)=>new Intl.NumberFormat("es-MX",{style:"currency",currency:"MXN"}).format(Number(n));
const uno=async(q:any,que:string)=>{const d=await ok(q.limit(1));if(!d?.length)throw Error("No encontré "+que+".");return d[0];};
const casa=(c:C,n:any)=>uno(c.db.from("casas").select("id,numero,activo").eq("numero",String(n??"").trim()),"la casa "+String(n??"").slice(0,10));
const numeroDe=async(c:C,id:any)=>id?(await ok(c.db.from("casas").select("numero").eq("id",id).limit(1)))[0]?.numero??"?":"sin casa";
const tocada=async(q:any,que:string)=>{const d=await ok(q.select("id"));if(!d?.length)throw Error("No se cambió: "+que+" ya no está disponible.");return {cambiados:d.length};};
const dormir=(ms:number)=>new Promise(r=>setTimeout(r,ms));
type A={d:string,p:any,r?:string[],critica?:boolean,vigencia?:number,preparar:(c:C,a:any)=>Promise<{args:any,resumen:string}>,ejecutar:(c:C,x:any,id:string)=>Promise<any>};

export const ACCIONES:Record<string,A>={
 aviso_publicar:{d:"Publica un aviso para toda la privada.",p:{titulo:S("Título"),mensaje:S("Texto del aviso"),prioridad:E("alta","media","baja"),vence:S("AAAA-MM-DD, opcional")},r:["titulo","mensaje"],
  async preparar(_c,a){const x={titulo:txt(a.titulo,160,"título"),mensaje:txt(a.mensaje,2000,"mensaje"),prioridad:["alta","media","baja"].includes(a.prioridad)?a.prioridad:"media",vence:a.vence?fecha(a.vence):null};
   return {args:x,resumen:`Publicar aviso para TODA la privada\nTítulo: ${x.titulo}\nMensaje: ${x.mensaje}\nPrioridad: ${x.prioridad}${x.vence?"\nVence: "+x.vence:""}`};},
  async ejecutar(c,x){await ok(c.dbu.from("avisos_condominio").insert({...x,activo:true,creado_por:c.uid}));return {publicado:true};}},
 evento_crear:{d:"Crea un evento visible para los residentes.",p:{titulo:S("Título"),tipo:E("Fiesta","Junta","Otro"),fecha:S("AAAA-MM-DD"),hora:S("HH:MM, opcional"),lugar:S("Opcional"),descripcion:S("Opcional")},r:["titulo","fecha"],
  async preparar(_c,a){if(a.hora&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(a.hora))throw Error("Hora no válida (HH:MM).");
   const x={titulo:txt(a.titulo,160,"título"),tipo:["Fiesta","Junta","Otro"].includes(a.tipo)?a.tipo:"Otro",fecha:fecha(a.fecha),hora:a.hora||null,lugar:txt(a.lugar,160,"lugar",true),descripcion:txt(a.descripcion,2000,"descripción",true)};
   return {args:x,resumen:`Crear evento\n${x.titulo} (${x.tipo})\nFecha: ${x.fecha}${x.hora?" "+x.hora:""}${x.lugar?"\nLugar: "+x.lugar:""}${x.descripcion?"\n"+x.descripcion:""}`};},
  async ejecutar(c,x){await ok(c.dbu.from("eventos").insert({...x,creado_por:c.uid}));return {creado:true};}},
 evento_cancelar:{d:"Cancela un evento programado por su id.",p:{id:{type:"integer"}},r:["id"],
  async preparar(c,a){const e=await uno(c.db.from("eventos").select("id,titulo,fecha").eq("id",Number(a.id)).eq("estado","programado"),"ese evento programado");return {args:{id:e.id},resumen:`Cancelar evento\n${e.titulo}\nFecha: ${e.fecha}`};},
  async ejecutar(c,x){return await ok(c.dbu.rpc("sistema_admin_cancelar_evento",{p_evento_id:x.id}));}},
 reservacion_resolver:{d:"Aprueba o rechaza una reservación pendiente por su id.",critica:true,p:{id:S("id"),aprobar:{type:"boolean"}},r:["id","aprobar"],
  async preparar(c,a){const r=await uno(c.db.from("reservaciones").select("id,area,fecha,hora_inicio,hora_fin,casa_id,notas").eq("id",String(a.id)).eq("estado","pendiente"),"esa reservación pendiente"),ap=a.aprobar===true;
   return {args:{id:r.id,estado:ap?"aprobada":"rechazada"},resumen:`${ap?"APROBAR":"Rechazar"} reservación de ${r.area}\nCasa ${await numeroDe(c,r.casa_id)}\n${r.fecha}, ${r.hora_inicio} a ${r.hora_fin}${r.notas?"\nNotas: "+r.notas:""}${ap&&r.area==="Portón"?"\nOjo: el portón puede quedar en Modo Evento en ese horario.":""}`};},
  async ejecutar(c,x){return await tocada(c.dbu.from("reservaciones").update({estado:x.estado}).eq("id",x.id).eq("estado","pendiente"),"la reservación");}},
 reservacion_cancelar:{d:"Cancela una reservación aprobada por su id.",p:{id:S("id")},r:["id"],
  async preparar(c,a){const r=await uno(c.db.from("reservaciones").select("id,area,fecha,hora_inicio,hora_fin,casa_id").eq("id",String(a.id)).eq("estado","aprobada"),"esa reservación aprobada");return {args:{id:r.id},resumen:`Cancelar reservación de ${r.area}\nCasa ${await numeroDe(c,r.casa_id)}\n${r.fecha}, ${r.hora_inicio} a ${r.hora_fin}`};},
  async ejecutar(c,x){return await ok(c.dbu.rpc("sistema_admin_cancelar_reservacion",{p_reservacion_id:x.id}));}},
 mantenimiento_estado:{d:"Cambia el estado de un reporte de mantenimiento por su id.",p:{id:S("id"),estado:E("pendiente","en proceso","resuelto")},r:["id","estado"],
  async preparar(c,a){if(!["pendiente","en proceso","resuelto"].includes(a.estado))throw Error("Estado no válido.");const r=await uno(c.db.from("reportes_mantenimiento").select("id,unidad,categoria,descripcion,estado").eq("id",a.id),"ese reporte");
   return {args:{id:r.id,estado:a.estado},resumen:`Reporte de mantenimiento: ${r.categoria}\nCasa ${r.unidad||"?"}\n${String(r.descripcion).slice(0,200)}\nEstado: ${r.estado} → ${a.estado}`};},
  async ejecutar(c,x){return await tocada(c.dbu.from("reportes_mantenimiento").update({estado:x.estado,actualizado_en:new Date().toISOString()}).eq("id",x.id),"el reporte");}},
 incidente_estado:{d:"Cambia el estado de un incidente por su id.",p:{id:S("id"),estado:E("nuevo","en_revision","resuelto","cerrado")},r:["id","estado"],
  async preparar(c,a){if(!["nuevo","en_revision","resuelto","cerrado"].includes(a.estado))throw Error("Estado no válido.");const r=await uno(c.db.from("incidentes").select("id,titulo,casa_id,estado").eq("id",a.id),"ese incidente");
   return {args:{id:r.id,estado:a.estado},resumen:`Incidente: ${r.titulo}\nCasa ${await numeroDe(c,r.casa_id)}\nEstado: ${r.estado} → ${a.estado}`};},
  async ejecutar(c,x){return await tocada(c.dbu.from("incidentes").update({estado:x.estado,updated_at:new Date().toISOString()}).eq("id",x.id),"el incidente");}},
 paquete_registrar:{d:"Registra un paquete recibido para una casa.",p:{casa:S("Número de casa"),destinatario:S("Nombre"),empresa:S("Opcional"),guia:S("Opcional"),descripcion:S("Opcional")},r:["casa","destinatario"],
  async preparar(c,a){const k=await casa(c,a.casa),x={casa_id:k.id,unidad:k.numero,destinatario:txt(a.destinatario,120,"destinatario"),empresa:txt(a.empresa,80,"empresa",true),guia:txt(a.guia,80,"guía",true),descripcion:txt(a.descripcion,300,"descripción",true)};
   return {args:x,resumen:`Registrar paquete recibido\nCasa ${k.numero} · ${x.destinatario}${x.empresa?"\nEmpresa: "+x.empresa:""}${x.descripcion?"\n"+x.descripcion:""}`};},
  async ejecutar(c,x){await ok(c.dbu.from("paquetes").insert({...x,estado:"recibido",registrado_por:c.uid}));return {registrado:true};}},
 paquete_entregar:{d:"Marca un paquete como entregado por su id.",p:{id:S("id")},r:["id"],
  async preparar(c,a){const r=await uno(c.db.from("paquetes").select("id,unidad,destinatario,empresa").eq("id",a.id).eq("estado","recibido"),"ese paquete sin entregar");return {args:{id:r.id},resumen:`Marcar paquete como entregado\nCasa ${r.unidad} · ${r.destinatario}${r.empresa?" · "+r.empresa:""}`};},
  async ejecutar(c,x){return await tocada(c.dbu.from("paquetes").update({estado:"entregado",entregado_en:new Date().toISOString(),entregado_por:c.uid}).eq("id",x.id).eq("estado","recibido"),"el paquete");}},
 gasto_registrar:{d:"Registra un gasto del condominio.",critica:true,p:{fecha:S("AAAA-MM-DD"),categoria:E("Mantenimiento","Servicios","Seguridad","Limpieza","Reparaciones","Administración","Eventos","Otro"),concepto:S("Concepto"),monto:{type:"number"},proveedor:S("Opcional"),referencia:S("Opcional"),descripcion:S("Opcional")},r:["fecha","categoria","concepto","monto"],
  async preparar(c,a){const x={fecha:fecha(a.fecha),categoria:txt(a.categoria,40,"categoría"),concepto:txt(a.concepto,180,"concepto"),monto:monto(a.monto),proveedor:txt(a.proveedor,120,"proveedor",true),referencia:txt(a.referencia,120,"referencia",true),descripcion:txt(a.descripcion,500,"descripción",true)};
   const rep=await ok(c.db.from("gastos").select("id").eq("fecha",x.fecha).eq("monto",x.monto).limit(1));
   return {args:x,resumen:`Registrar gasto\n${x.concepto}\nMonto: ${pesos(x.monto)}\nFecha: ${x.fecha} · ${x.categoria}${x.proveedor?"\nProveedor: "+x.proveedor:""}${rep.length?"\nOJO: ya hay un gasto con la misma fecha y monto.":""}`};},
  async ejecutar(c,x){await ok(c.dbu.from("gastos").insert({...x,creado_por:c.uid}));return {registrado:true};}},
 cuota_crear:{d:"Crea UNA cuota por cobrar a una casa.",critica:true,p:{casa:S("Número de casa"),concepto:S("Concepto"),monto:{type:"number"},vencimiento:S("AAAA-MM-DD")},r:["casa","concepto","monto","vencimiento"],
  async preparar(c,a){const k=await casa(c,a.casa),x={casa_id:k.id,concepto:String(txt(a.concepto,180,"concepto")).replace(/\s+/g," "),monto:monto(a.monto),vencimiento:fecha(a.vencimiento,"vencimiento")};
   const q=await ok(c.db.from("cuotas").select("concepto").eq("casa_id",k.id).eq("vencimiento",x.vencimiento).limit(100));
   if(q.some((z:any)=>String(z.concepto).trim().toLowerCase()===x.concepto.toLowerCase()))throw Error("Ya existe esa cuota para la casa "+k.numero+".");
   return {args:x,resumen:`Crear cuota\nCasa ${k.numero}\n${x.concepto}\nMonto: ${pesos(x.monto)}\nVence: ${x.vencimiento}`};},
  async ejecutar(c,x){await ok(c.dbu.from("cuotas").insert({...x,residente_id:null,estado:"pendiente"}));return {creada:true};}},
 pago_registrar:{d:"Registra un pago recibido a una cuota pendiente por su id (consulta antes las cuotas de la casa).",critica:true,p:{cuota_id:{type:"integer"},monto:{type:"number"},metodo:S("Efectivo, Transferencia…"),referencia:S("Opcional")},r:["cuota_id","monto","metodo"],
  async preparar(c,a){const q=await uno(c.db.from("cuotas").select("id,concepto,monto,vencimiento,casa_id").eq("id",Number(a.cuota_id)).eq("estado","pendiente"),"esa cuota pendiente"),x={cuota_id:q.id,monto:monto(a.monto),metodo:txt(a.metodo,60,"método"),referencia:txt(a.referencia,250,"referencia",true)||""};
   return {args:x,resumen:`Registrar pago RECIBIDO\nCasa ${await numeroDe(c,q.casa_id)}\nCuota: ${q.concepto} (${pesos(q.monto)}, vence ${q.vencimiento})\nPago: ${pesos(x.monto)} · ${x.metodo}${x.referencia?"\nReferencia: "+x.referencia:""}`};},
  // El id de la orden evita registrar dos veces el mismo pago.
  async ejecutar(c,x,id){return await ok(c.dbu.rpc("registrar_pago_seguro",{p_cuota_id:x.cuota_id,p_monto:x.monto,p_metodo:x.metodo,p_referencia:x.referencia,p_solicitud_uuid:id}));}},
 comprobante_resolver:{d:"Aprueba o rechaza un comprobante de pago pendiente por su id.",critica:true,p:{id:S("id"),aprobar:{type:"boolean"},motivo:S("Obligatorio al rechazar; lo ve el residente")},r:["id","aprobar"],
  async preparar(c,a){const r=await uno(c.db.from("reportes_pago").select("id,casa_id,folio,monto,fecha_pago").eq("id",String(a.id)).eq("estado","pendiente"),"ese comprobante pendiente"),ap=a.aprobar===true,m=ap?null:txt(a.motivo,300,"motivo del rechazo");
   return {args:{id:r.id,aprobar:ap,motivo:m},resumen:`${ap?"APROBAR":"Rechazar"} comprobante\nCasa ${await numeroDe(c,r.casa_id)}\nMonto: ${pesos(r.monto)} · Folio ${r.folio||"?"} · ${r.fecha_pago||""}${ap?"\nVerifica antes en tu banco que el dinero llegó.":"\nMotivo: "+m}`};},
  async ejecutar(c,x){const r=await uno(c.db.from("reportes_pago").select("id").eq("id",x.id).eq("estado","pendiente"),"ese comprobante pendiente");await ok(c.dbu.rpc("resolver_reporte_pago",{p_id:r.id,p_aprobar:x.aprobar,p_motivo:x.motivo}));return {resuelto:true};}},
 controles_casa:{d:"Suspende o reactiva los controles digitales de una casa.",critica:true,p:{casa:S("Número de casa"),accion:E("suspender","reactivar")},r:["casa","accion"],
  async preparar(c,a){const k=await casa(c,a.casa),s=a.accion==="suspender";if(!s&&a.accion!=="reactivar")throw Error("Acción no válida.");
   const l=await ok(c.db.from("controles_residenciales").select("id,numero_control,bloqueo_owner").eq("casa_id",k.id).eq("estado",s?"activo":"suspendido").limit(50)),v=l.filter((z:any)=>!z.bloqueo_owner);
   if(!v.length)throw Error(l.length?"Tiene bloqueo exclusivo de Sistema Admin: quítalo en la app.":"La casa "+k.numero+" no tiene controles para "+a.accion+".");
   return {args:{ids:v.map((z:any)=>z.id),estado:s?"suspendido":"activo"},resumen:`${s?"SUSPENDER":"Reactivar"} controles de la casa ${k.numero}\nControles: ${v.map((z:any)=>z.numero_control).join(", ")}\n${s?"Los residentes no podrán usar el Control Digital. Verifica que tengan otra forma segura de entrar.":"Si la casa tiene adeudo vencido, el sistema puede volver a suspenderlos."}`};},
  async ejecutar(c,x){return await tocada(c.dbu.from("controles_residenciales").update({estado:x.estado,actualizado_por:c.uid,actualizado_en:new Date().toISOString()}).in("id",x.ids),"los controles");}},
 prorroga:{d:"Otorga o revoca días adicionales a una casa con adeudo para que no se suspenda su acceso.",critica:true,p:{casa:S("Número de casa"),accion:E("otorgar","revocar"),dias:{type:"integer",description:"1 a 365, al otorgar"}},r:["casa","accion"],
  async preparar(c,a){const k=await casa(c,a.casa),o=a.accion==="otorgar",n=Number(a.dias);if(!o&&a.accion!=="revocar")throw Error("Acción no válida.");if(o&&(!Number.isInteger(n)||n<1||n>365))throw Error("Indica de 1 a 365 días.");
   return {args:{casa_id:k.id,accion:a.accion,dias:o?n:null},resumen:o?`Otorgar ${n} día(s) adicionales a la casa ${k.numero}\nLa deuda sigue registrada.`:`Revocar los días adicionales de la casa ${k.numero}\nSi tiene adeudo, su acceso puede suspenderse.`};},
  async ejecutar(c,x){return await ok(c.dbu.rpc("controles_otorgar_dias_mora",{p_casa_id:x.casa_id,p_dias:x.dias,p_accion:x.accion}));}},
 porton_abrir:{d:"Solicita una apertura normal del portón. Solo si el usuario lo pide expresamente en su último mensaje.",critica:true,vigencia:90000,p:{},
  async preparar(c){const s=await ok(c.dbu.rpc("digital_access_status",{p_command:null}));if(!s?.allowed)throw Error(s?.reason||"El Control Digital no permite abrir ahora.");
   return {args:{},resumen:"ABRIR EL PORTÓN ahora\nConfirma que el paso está libre y que conoces a quien entra.\nEsta solicitud vence en 90 segundos."};},
  async ejecutar(c){const id=await ok(c.dbu.rpc("digital_access_request",{p_target:"porton"}));
   for(let i=0;i<14;i++){await dormir(1000);const s=await ok(c.dbu.rpc("digital_access_status",{p_command:id}));
    if(s?.command_state==="pulse_confirmed")return {confirmado:"El equipo confirmó el pulso. Esto no confirma la posición física del portón."};
    if(["expired","cancelled","unconfirmed"].includes(s?.command_state))throw Error("El equipo no confirmó la apertura.");}
   throw Error("Sin confirmación del equipo. Revisa el portón antes de intentar otra vez.");}},
 ventana_porton:{d:"Inicia o detiene el modo de recolección de basura o el de paquetería, que mantienen abierto el portón un tiempo.",critica:true,vigencia:90000,p:{tipo:E("basura","paqueteria"),accion:E("iniciar","detener")},r:["tipo","accion"],
  async preparar(_c,a){if(!["basura","paqueteria"].includes(a.tipo)||!["iniciar","detener"].includes(a.accion))throw Error("Opción no válida.");const n=a.tipo==="basura"?"recolección de basura":"paquetería";
   return {args:{tipo:a.tipo,accion:a.accion},resumen:a.accion==="iniciar"?`INICIAR modo ${n}\nEl portón puede quedar abierto durante la ventana configurada.`:`Detener modo ${n}`};},
  async ejecutar(c,x){return await ok(c.dbu.rpc(x.tipo==="basura"?"garbage_window_manage":"parcel_window_manage",{p_action:x.accion==="iniciar"?"start":"stop"}));}},
 mensaje_residente:{d:"Envía un mensaje privado de chat, a nombre del usuario, a un residente de una casa.",p:{casa:S("Número de casa"),nombre:S("Nombre del residente, si hay varios"),mensaje:S("Texto exacto")},r:["casa","mensaje"],
  async preparar(c,a){const k=await casa(c,a.casa),m=txt(a.mensaje,1000,"mensaje"),n=String(a.nombre||"").trim().toLowerCase();
   const l=(await ok(c.db.from("profiles").select("id,nombre").eq("casa_id",k.id).eq("rol","residente").eq("activo",true).limit(20))).filter((p:any)=>!n||String(p.nombre).toLowerCase().includes(n));
   if(l.length!==1)throw Error(l.length?"Hay varios residentes: "+l.map((p:any)=>p.nombre).join(", ")+". Pregunta a cuál.":"No encontré a ese residente activo.");
   return {args:{residente_id:l[0].id,mensaje:m},resumen:`Enviar mensaje privado\nPara: ${l[0].nombre} (casa ${k.numero})\nMensaje: ${m}`};},
  async ejecutar(c,x){let v=(await ok(c.dbu.from("chat_conversaciones").select("id").eq("residente_id",x.residente_id).eq("destinatario_rol","owner").limit(1)))[0];
   if(!v)v=await ok(c.dbu.from("chat_conversaciones").insert({residente_id:x.residente_id,destinatario_rol:"owner"}).select("id").single());
   await ok(c.dbu.from("chat_mensajes").insert({conversacion_id:v.id,autor_id:c.uid,mensaje:x.mensaje}));return {enviado:true};}},
 conocimiento_guardar:{d:"Enseña algo a la Coral de la app residencial: guarda una pregunta y respuesta oficial en Conocimientos de IA.",p:{titulo:S("Título corto"),pregunta:S("Pregunta como la haría un residente"),respuesta:S("Respuesta oficial"),categoria:S("Opcional"),audiencia:E("todos","administracion","residentes","sistema")},r:["titulo","pregunta","respuesta"],
  async preparar(_c,a){const roles:any={todos:["owner","admin","residente"],administracion:["owner","admin"],residentes:["owner","residente"],sistema:["owner"]},au=roles[a.audiencia]?a.audiencia:"todos";
   const x={titulo:txt(a.titulo,160,"título"),pregunta:txt(a.pregunta,500,"pregunta"),respuesta:txt(a.respuesta,6000,"respuesta"),categoria:txt(a.categoria,70,"categoría",true)||"General",roles:roles[au]};if(x.titulo!.length<4||x.categoria.length<2)throw Error("Título o categoría demasiado cortos.");
   return {args:x,resumen:`Enseñar a la Coral residencial\n${x.titulo}\nPregunta: ${x.pregunta}\nRespuesta: ${x.respuesta}\nLo verán: ${au}`};},
  async ejecutar(c,x){await ok(c.dbu.from("ia_conocimientos").insert({...x,tipo:"pregunta",contenido:"",activo:true,creado_por:c.uid,actualizado_por:c.uid}));return {guardado:true};}},
};
export const TOOLS_APP=Object.entries(ACCIONES).map(([n,x])=>({type:"function",function:{name:"app_"+n,description:x.d+" Requiere aprobación.",parameters:{type:"object",properties:x.p,required:x.r||[]}}}));
