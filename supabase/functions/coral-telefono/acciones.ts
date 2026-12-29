// Acciones de Coral por teléfono, según el perfil de quien llama.
// * preparar(): valida los datos y arma el resumen que Coral lee en voz alta. No cambia nada.
// * ejecutar(): corre SOLO después de que la persona marcó su clave, y con SU sesión (dbu): así
//   aplican los mismos permisos (RLS), reglas y auditoría que en la aplicación.
// Por teléfono no se borra nada ni se cambian roles, cuentas o contraseñas, y el portón sigue con
// su propio flujo (solo Sistema Admin).
// deno-lint-ignore-file no-explicit-any
import { ACCIONES } from "../coral-nube/acciones.ts";

async function ok(p:any):Promise<any>{const r=await p;if(r.error)throw Error(r.error.message);return r.data;}
const S=(description:string)=>({type:"string",description});
const E=(...v:string[])=>({type:"string",enum:v});
const txt=(v:any,max:number,campo:string,opcional=false)=>{const t=String(v??"").trim().replace(/\s+/g," ");if(!t&&!opcional)throw Error("Falta: "+campo+".");if(t.length>max)throw Error(campo+" es demasiado largo (máximo "+max+" caracteres).");return t||null;};
const hoyMx=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const fecha=(v:any,campo="la fecha")=>{const t=String(v??"");if(!/^\d{4}-\d{2}-\d{2}$/.test(t)||isNaN(+new Date(t+"T12:00:00Z")))throw Error("Indica "+campo+" como AAAA-MM-DD.");return t;};
const hora=(v:any,campo:string)=>{const t=String(v??"").trim();if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(t))throw Error("Indica "+campo+" como HH:MM, en formato de 24 horas.");return t;};

const CAT_MANT=["Portón","Iluminación","Agua / fuga","Limpieza","Seguridad","Áreas comunes","Otro"];
const CAT_INC=["Convivencia","Ruido","Estacionamiento","Mascotas","Seguridad","Daños","Reglamento","Otro"];
const PRIO=["normal","alta","urgente"];
type C={db:any,dbu:any,uid:string|null,casa_id?:string|null,casa?:string|null};
type A={d:string,p:any,r?:string[],vigencia?:number,preparar:(c:C,a:any)=>Promise<{args:any,resumen:string}>,ejecutar:(c:C,x:any,id:string)=>Promise<any>};

// Del residente: solo para SU casa (la casa sale de la identificación de la llamada, nunca del modelo).
const RESIDENTE:Record<string,A>={
 mantenimiento_reportar:{d:"Levanta un reporte de mantenimiento (una falla) de la casa del residente.",
  p:{categoria:E(...CAT_MANT),descripcion:S("Qué pasa y dónde, con las palabras del residente"),prioridad:E(...PRIO)},r:["categoria","descripcion"],
  async preparar(c,a){
   const x={casa_id:c.casa_id,unidad:c.casa,categoria:CAT_MANT.includes(a.categoria)?a.categoria:"Otro",descripcion:txt(a.descripcion,1000,"la descripción"),prioridad:PRIO.includes(a.prioridad)?a.prioridad:"normal"};
   return {args:x,resumen:`Levantar un reporte de mantenimiento de la casa ${c.casa}\nCategoría: ${x.categoria}\nPrioridad: ${x.prioridad}\nDescripción: ${x.descripcion}`};},
  async ejecutar(c,x){await ok(c.dbu.from("reportes_mantenimiento").insert({...x,residente_id:c.uid,estado:"pendiente",foto_path:null,creado_por:c.uid}));return {registrado:true};}},
 incidente_reportar:{d:"Reporta un incidente de convivencia, ruido, estacionamiento, mascotas, seguridad, daños o reglamento. Solo lo ve Administración.",
  p:{categoria:E(...CAT_INC),prioridad:E(...PRIO),titulo:S("Asunto corto"),descripcion:S("Qué pasó, cuándo y dónde"),persona_involucrada:S("Opcional: casa o persona involucrada, solo si el residente la dijo")},r:["categoria","titulo","descripcion"],
  async preparar(c,a){
   const x={casa_id:c.casa_id,categoria:CAT_INC.includes(a.categoria)?a.categoria:"Otro",prioridad:PRIO.includes(a.prioridad)?a.prioridad:"normal",
    titulo:txt(a.titulo,160,"el asunto"),descripcion:txt(a.descripcion,2000,"la descripción"),persona_involucrada:txt(a.persona_involucrada,160,"la persona involucrada",true)};
   return {args:x,resumen:`Reportar un incidente privado a Administración\nCategoría: ${x.categoria}\nPrioridad: ${x.prioridad}\nAsunto: ${x.titulo}\nDescripción: ${x.descripcion}`};},
  async ejecutar(c,x){await ok(c.dbu.from("incidentes").insert({...x,reportado_por:c.uid,estado:"nuevo"}));return {registrado:true};}},
 reservacion_solicitar:{d:"Solicita reservar el portón para un evento de la casa. Queda pendiente de aprobación.",
  p:{fecha:S("AAAA-MM-DD"),hora_inicio:S("HH:MM, 24 horas"),hora_fin:S("HH:MM, 24 horas"),notas:S("Opcional")},r:["fecha","hora_inicio","hora_fin"],
  async preparar(c,a){
   const x={fecha:fecha(a.fecha),inicio:hora(a.hora_inicio,"la hora de inicio"),fin:hora(a.hora_fin,"la hora de fin"),notas:txt(a.notas,300,"las notas",true)};
   if(x.fin<=x.inicio)throw Error("La hora de fin debe ser después de la de inicio, el mismo día.");
   if(x.fecha<hoyMx())throw Error("Esa fecha ya pasó.");
   const cruce=await ok(c.db.from("reservaciones").select("id").eq("fecha",x.fecha).eq("area","Portón").in("estado",["pendiente","aprobada"]).lt("hora_inicio",x.fin).gt("hora_fin",x.inicio).limit(1));
   if(cruce.length)throw Error("Ese horario se cruza con otra reservación del portón. Ofrece otro horario.");
   return {args:x,resumen:`Solicitar la reservación del portón para la casa ${c.casa}\nFecha: ${x.fecha}\nDe ${x.inicio} a ${x.fin}${x.notas?"\nNotas: "+x.notas:""}\nQueda pendiente hasta que Administración la apruebe.`};},
  async ejecutar(c,x,id){return await ok(c.dbu.rpc("ia_residente_reservar",{p_fecha:x.fecha,p_inicio:x.inicio,p_fin:x.fin,p_notas:x.notas||"",p_solicitud_id:id}));}},
 reservacion_cancelar_mia:{d:"Cancela una reservación de la casa del residente por su id (búscalo con mi_casa).",
  p:{id:S("id de la reservación")},r:["id"],
  async preparar(c,a){
   const r=(await ok(c.db.from("reservaciones").select("id,area,fecha,hora_inicio,hora_fin,estado").eq("id",String(a.id||"")).eq("casa_id",c.casa_id).in("estado",["pendiente","aprobada"]).limit(1)))[0];
   if(!r)throw Error("No encontré esa reservación pendiente o aprobada de tu casa.");
   return {args:{id:r.id},resumen:`Cancelar la reservación de ${r.area||"Portón"}\nFecha: ${r.fecha}\nDe ${String(r.hora_inicio).slice(0,5)} a ${String(r.hora_fin).slice(0,5)}`};},
  async ejecutar(c,x){return await ok(c.dbu.rpc("ia_residente_cancelar_reservacion",{p_reservacion_id:x.id}));}},
};

// Qué puede hacer cada perfil por teléfono. Sale de los permisos reales de la plataforma (RLS y
// funciones): lo que la base de datos solo deja a Sistema Admin no se ofrece a administradores.
// Los gastos son solo de Sistema Admin. Nada de borrar.
export const PERMISOS:Record<string,string[]>={
 owner:["aviso_publicar","evento_crear","evento_cancelar","reservacion_resolver","reservacion_cancelar","mantenimiento_estado","incidente_estado",
  "paquete_registrar","paquete_entregar","gasto_registrar","cuota_crear","pago_registrar","comprobante_resolver","controles_casa","prorroga",
  "ventana_porton","mensaje_residente","conocimiento_guardar"],
 admin:["aviso_publicar","evento_crear","paquete_registrar","cuota_crear","pago_registrar","comprobante_resolver"],
 residente:Object.keys(RESIDENTE)};
const definicion=(rol:string,n:string):A|undefined=>rol==="residente"?RESIDENTE[n]:(ACCIONES as any)[n];
export const permitida=(rol:string,n:string)=>(PERMISOS[rol]||[]).includes(n)&&!!definicion(rol,n);

const T=(name:string,description:string,properties:any={},required:string[]=[])=>({type:"function",function:{name,description,parameters:{type:"object",properties,required}}});
export function herramientasAccion(rol:string){
 return (PERMISOS[rol]||[]).filter(n=>definicion(rol,n)).map(n=>{const a=definicion(rol,n)!;
  return T("accion_"+n,a.d+" Solo PREPARA la acción: Coral la lee en voz alta y la persona la confirma marcando su clave.",a.p,a.r||[]);});
}

// Prepara (sin cambiar nada) la acción pedida por quien llama.
export async function preparar(db:any,id:{rol:string,casa_id?:string|null,casa?:string|null},nombre:string,args:any){
 if(!permitida(id.rol,nombre))throw Error("Esa acción no está disponible por teléfono para tu perfil.");
 if(id.rol==="residente"&&!id.casa_id)throw Error("No identifiqué tu casa.");
 const a=definicion(id.rol,nombre)!;
 const r=await a.preparar({db,dbu:null,uid:null,casa_id:id.casa_id??null,casa:id.casa??null},args&&typeof args==="object"?args:{});
 return {id:crypto.randomUUID(),nombre,args:r.args,resumen:String(r.resumen),rol:id.rol,casa_id:id.casa_id??null,vence:Date.now()+(a.vigencia||180000)};
}

// Ejecuta una acción ya confirmada con la clave, con la sesión de la persona que la confirmó.
export async function ejecutar(c:{db:any,dbu:any,uid:string,rol:string,casa_id?:string|null,casa?:string|null},p:any){
 if(!p?.nombre||p.rol!==c.rol||!permitida(c.rol,p.nombre))throw Error("Tu perfil no tiene permiso para hacer eso.");
 return await definicion(c.rol,p.nombre)!.ejecutar({db:c.db,dbu:c.dbu,uid:c.uid,casa_id:c.casa_id??null,casa:c.casa??null},p.args,p.id);
}

const HECHO:Record<string,string>={
 aviso_publicar:"Listo, publiqué el aviso para toda la privada.",evento_crear:"Listo, creé el evento.",evento_cancelar:"Listo, cancelé el evento.",
 reservacion_resolver:"Listo, resolví la reservación.",reservacion_cancelar:"Listo, cancelé la reservación.",
 mantenimiento_estado:"Listo, actualicé el reporte de mantenimiento.",incidente_estado:"Listo, actualicé el incidente.",
 paquete_registrar:"Listo, registré el paquete.",paquete_entregar:"Listo, marqué el paquete como entregado.",gasto_registrar:"Listo, registré el gasto.",
 cuota_crear:"Listo, creé la cuota.",pago_registrar:"Listo, registré el pago.",comprobante_resolver:"Listo, resolví el comprobante.",
 controles_casa:"Listo, actualicé los controles de la casa.",prorroga:"Listo, actualicé los días adicionales.",ventana_porton:"Listo, ya quedó el modo del portón.",
 mensaje_residente:"Listo, envié el mensaje.",conocimiento_guardar:"Listo, ya se lo enseñé a Coral de la app.",
 mantenimiento_reportar:"Listo, levanté tu reporte de mantenimiento. Administración le dará seguimiento.",
 incidente_reportar:"Listo, reporté el incidente a Administración de forma privada.",
 reservacion_solicitar:"Listo, solicité la reservación del portón. Queda pendiente hasta que Administración la apruebe.",
 reservacion_cancelar_mia:"Listo, cancelé tu reservación."};
export function textoHecho(nombre:string,r:any){
 let t=HECHO[nombre]||"Listo, ya quedó hecho.";
 if(nombre==="pago_registrar"&&r?.ya_registrado)t="Ese pago ya estaba registrado, así que no lo dupliqué.";
 if(nombre==="reservacion_solicitar"&&r?.duplicada)t="Esa reservación ya estaba solicitada.";
 return t;
}
export function textoError(e:unknown){
 const m=String((e as Error)?.message||e||"").replace(/ESP32/g,"el equipo").replace(/\s+/g," ").trim();
 if(/row-level security|permission denied|42501/i.test(m))return "Tu perfil no tiene permiso para hacer eso. Si lo necesitas, pídeselo a Sistema Admin.";
 if(!m||/fetch|network|timeout|abort|sin_sesion/i.test(m))return "No pude completarlo en este momento, así que no se hizo. Inténtalo en la aplicación.";
 return "No se hizo: "+m.slice(0,180)+(/[.!?]$/.test(m.slice(0,180))?"":".");
}

// El resumen de una acción, listo para leerse en voz alta.
const MESES=["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"];
export function paraVoz(t:string){
 return String(t||"")
  .replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g,(_m,y,mo,d)=>Number(d)+" de "+(MESES[Number(mo)-1]||mo)+" de "+y)
  .replace(/\$\s?([\d,]+)\.00\b/g,"$1 pesos").replace(/\$\s?([\d,]+\.\d{2})/g,"$1 pesos").replace(/\bMXN\b/g,"")
  .replace(/\s*→\s*/g," a ").replace(/\s*·\s*/g,", ")
  .replace(/\b([A-ZÁÉÍÓÚÑ]{3,})\b/g,m=>m.toLowerCase())
  .replace(/[*#_`|<>]/g,"").replace(/\s*\n+\s*/g,". ").replace(/:\s*\./g,":").replace(/\.(\s*\.)+/g,".").replace(/\s+/g," ").trim().slice(0,650);
}
