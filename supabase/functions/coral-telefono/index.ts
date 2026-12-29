// Coral por teléfono: atiende las llamadas entrantes al número de la privada (webhook de voz de Twilio).
// Residentes: solo teléfonos VERIFICADOS de una casa y solo datos de esa casa.
// Personal: Sistema Admin (su teléfono verificado) y administradores (celular que registra Sistema Admin).
// Cada perfil puede pedir por teléfono lo que su rol permite en la app: Coral lee la acción en voz alta,
// la persona la confirma marcando SU clave de 6 dígitos y se ejecuta con la sesión de esa persona
// (mismos permisos y auditoría que en la app). Por teléfono no se borra nada.
// El portón solo lo abre Sistema Admin y siempre con su clave de 6 dígitos marcada en el teclado.
// Nunca guarda ni dice el número de quien llama.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { agenteTelefono } from "./agente.ts";
import { ejecutar, paraVoz, permitida, textoError, textoHecho } from "./acciones.ts";

const xml=(s:string,status=200)=>new Response(s,{status,headers:{"Content-Type":"application/xml; charset=utf-8"}});
const authToken=()=>Deno.env.get("TWILIO_AUTH_TOKEN")||"";
const VOZ_TWILIO=(()=>{const v=(Deno.env.get("TWILIO_VOZ")||"").trim();return /^(Polly|Google)\.[A-Za-z0-9-]{2,60}$/.test(v)?v:"Polly.Mia-Neural";})();
const esc=(s:string)=>String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
const say=(t:string)=>'<Say language="es-MX" voice="'+VOZ_TWILIO+'">'+esc(t)+'</Say>';
const base=()=>new URL("/functions/v1/coral-telefono",Deno.env.get("SUPABASE_URL")||"https://invalid.example").href;
const urlPaso=(paso:string,vacio=0)=>base()+"?paso="+paso+(vacio?"&vacio="+vacio:"");
const colgar=(t:string)=>xml("<Response>"+say(t)+"<Hangup/></Response>");
const HINTS="cuánto debo, mi saldo, fecha límite, comprobante, mis pagos, cómo pago, reporte de mantenimiento, fuga de agua, reservar el portón, avisos, eventos, reglamento";
const HINTS_PERSONAL="casa cuarenta, casa cincuenta, casa sesenta, resumen, cobranza, cuánto se cobró, comprobantes por revisar, quién debe más, suspendidas, gastos del mes, registra un pago, aprueba el comprobante, publica un aviso, registra un paquete";
const preguntar=(t:string,vacio=0,hints=HINTS)=>xml('<Response><Gather input="speech" language="es-MX" speechTimeout="auto" actionOnEmptyResult="true" method="POST" hints="'+esc(hints)+'" action="'+esc(urlPaso("pregunta",vacio))+'">'+say(t)+'</Gather>'+say("No escuché tu respuesta. Hasta luego.")+'<Hangup/></Response>');

// ===== Portón: solo Sistema Admin, con clave en el teclado =====
const pedirClave=(t:string)=>xml('<Response><Gather input="dtmf" numDigits="6" finishOnKey="" timeout="10" actionOnEmptyResult="true" method="POST" action="'+esc(urlPaso("clave"))+'">'+say(t)+'</Gather><Hangup/></Response>');
const SIN_CLAVE="Todavía no has creado tu clave para abrir el portón por teléfono. Créala en la aplicación, en la sección de Coral por teléfono. ¿Te ayudo con otra cosa?";
const BLOQUEADA="Por seguridad, la apertura por teléfono está bloqueada durante una hora. Puedes abrir desde la aplicación, o crear una clave nueva ahí para desbloquearla. ¿Te ayudo con otra cosa?";
function pideAbrir(m:string){
 return /\b(abre|abreme|abrenos|abreles?|abrelo|abra|abras|abrir|abrirme)\b/.test(m)&&/\b(porton|puerta|entrada|reja)\b/.test(m)&&
  !/\b(no|como|cuando|cuantas|cuantos|quien|quienes|por que|deja de)\b/.test(m);
}
async function iniciarApertura(db:any,callSid:string,m:string,ask:(t:string,v?:number)=>Response){
 if(/\b(peatonal|dos hojas|2 hojas|ambas hojas|puerta)\b/.test(m))return ask("Por teléfono solo puedo abrir el portón de vehículos. Si es el que quieres, di: abre el portón.");
 const {data,error}=await db.rpc("coral_tel_porton_abrir",{p_call_sid:callSid,p_clave:null});
 if(error)throw Error(error.message);
 if(data?.motivo==="sin_clave")return ask(SIN_CLAVE);
 if(data?.motivo==="bloqueada")return ask(BLOQUEADA);
 if(data?.motivo!=="pide_clave")return ask("No puedo abrir el portón en esta llamada. ¿Te ayudo con otra cosa?");
 return pedirClave("Asegúrate de que el paso esté libre y marca en el teclado tu clave de seis dígitos. Al terminar de marcarla, abro el portón.");
}
async function abrirPorton(db:any,callSid:string,digitos:string,ask:(t:string,v?:number)=>Response){
 if(!/^\d{6}$/.test(digitos))return ask("No recibí los seis dígitos, así que no abrí el portón. Si quieres intentarlo otra vez, di: abre el portón.");
 const {data,error}=await db.rpc("coral_tel_porton_abrir",{p_call_sid:callSid,p_clave:digitos});
 if(error)throw Error(error.message);
 if(!data?.ok){
  if(data?.motivo==="clave")return pedirClave("Clave incorrecta. "+(num(data.restantes)===1?"Te queda un intento":"Te quedan "+num(data.restantes)+" intentos")+". Márcala otra vez.");
  if(data?.motivo==="bloqueada")return ask(BLOQUEADA);
  if(data?.motivo==="sin_clave")return ask(SIN_CLAVE);
  if(data?.motivo==="reglas")return ask("No abrí el portón. "+String(data.detalle||"").replace(/ESP32/g,"El equipo")+" ¿Te ayudo con otra cosa?");
  return ask("No puedo abrir el portón en esta llamada. ¿Te ayudo con otra cosa?");
 }
 const fin=Date.now()+9000;
 while(Date.now()<fin){
  await dormir(700);
  const {data:e}=await db.rpc("coral_tel_porton_estado",{p_call_sid:callSid,p_comando:data.comando});
  if(e==="pulse_confirmed")return ask("Listo, el equipo confirmó la orden de abrir el portón. ¿Algo más?");
  if(e==="expired"||e==="cancelled"||e==="unconfirmed")break;
 }
 return ask("Mandé la orden, pero el equipo no la confirmó. Revisa si el portón se movió antes de intentarlo otra vez. ¿Algo más?");
}

// ===== Acciones por teléfono: se confirman con la clave de la persona =====
// La clave se marca en el teclado (nunca en voz alta). Asterisco o silencio cancelan.
const pedirConfirmacion=(t:string)=>xml('<Response><Gather input="dtmf" numDigits="6" finishOnKey="*" timeout="12" actionOnEmptyResult="true" method="POST" action="'+esc(urlPaso("confirmar"))+'">'+say(t)+'</Gather>'+say("No recibí tu clave, así que no hice ningún cambio. Hasta luego.")+'<Hangup/></Response>');
const DONDE_CLAVE="en la aplicación, en Teléfonos, pestaña Coral por teléfono";
const SIN_CLAVE_ACCION="Para hacer cambios por teléfono primero necesitas crear tu clave de Coral "+DONDE_CLAVE+". Mientras, puedes hacerlo directamente en la aplicación. ¿Te ayudo con otra cosa?";
const BLOQUEADA_ACCION="Por seguridad, los cambios por teléfono están bloqueados durante una hora por claves incorrectas. Puedes hacerlo en la aplicación, o crear una clave nueva ahí para desbloquearlos. ¿Te ayudo con otra cosa?";
const CONFIRMA=" Para confirmar, marca en el teclado tu clave de Coral de seis dígitos. Para cancelar, marca asterisco.";
// Sesión de la persona que confirmó, para que la acción pase por SUS permisos (RLS) y su auditoría.
// Se crea solo después de validar su clave y se cierra al terminar.
async function sesionDe(db:any,uid:string){
 const url=Deno.env.get("SUPABASE_URL")||"",anon=Deno.env.get("SUPABASE_ANON_KEY")||"";
 if(!url||!anon)throw Error("sin_sesion");
 const opt={auth:{persistSession:false,autoRefreshToken:false}};
 const {data:u,error:e1}=await db.auth.admin.getUserById(uid);
 if(e1||!u?.user?.email)throw Error("sin_sesion");
 const {data:l,error:e2}=await db.auth.admin.generateLink({type:"magiclink",email:u.user.email});
 const hash=l?.properties?.hashed_token;
 if(e2||!hash)throw Error("sin_sesion");
 const {data:s,error:e3}=await createClient(url,anon,opt).auth.verifyOtp({token_hash:hash,type:"magiclink"});
 const jwt=s?.session?.access_token;
 if(e3||!jwt||s?.user?.id!==uid)throw Error("sin_sesion");
 return {dbu:createClient(url,anon,{...opt,global:{headers:{Authorization:"Bearer "+jwt}}}),cerrar:async()=>{try{await db.auth.admin.signOut(jwt,"local");}catch{/* vence sola */}}};
}
async function confirmarAccion(db:any,callSid:string,id:any,digitos:string,ask:(t:string,v?:number)=>Response){
 const ctx=id.contexto&&typeof id.contexto==="object"?id.contexto:{};
 const p=ctx.propuesta,hist=Array.isArray(ctx.hist)?ctx.hist:[];
 const guardar=(r:string,extra:any={})=>db.rpc("coral_tel_guardar_contexto",{p_call_sid:callSid,p_contexto:{casa:ctx.casa??null,tema:"accion",hist:[...hist,{p:"(confirmación por teclado)",r:r.slice(0,400)}].slice(-4),...extra}});
 const terminar=async(r:string)=>{await guardar(r);return ask(r.endsWith("?")?r:r+" ¿Algo más?");};
 if(!p?.id||!p?.nombre||!(Number(p.vence)>Date.now()))return await terminar("Esa solicitud ya venció, así que no hice ningún cambio. Si todavía la quieres, pídemela otra vez.");
 if(!/^\d{6}$/.test(digitos))return await terminar("Cancelado. No hice ningún cambio.");
 // La acción se preparó para quien llama en ESTA llamada (mismo perfil y, si es casa, la misma casa).
 if(p.rol!==id.rol||(id.rol==="residente"&&p.casa_id!==id.casa_id)||!permitida(id.rol,p.nombre))return await terminar("No puedo hacer ese cambio en esta llamada.");
 const {data:v,error}=await db.rpc("coral_tel_confirmar",{p_call_sid:callSid,p_accion:p.nombre,p_clave:digitos});
 if(error)throw Error(error.message);
 if(!v?.ok){
  if(v?.motivo==="clave")return pedirConfirmacion("Clave incorrecta. "+(num(v.restantes)===1?"Te queda un intento":"Te quedan "+num(v.restantes)+" intentos")+". Márcala otra vez, o marca asterisco para cancelar.");
  if(v?.motivo==="bloqueada")return await terminar(BLOQUEADA_ACCION);
  if(v?.motivo==="sin_clave")return await terminar(SIN_CLAVE_ACCION);
  if(v?.motivo==="ambigua")return await terminar("Esa clave la tienen dos personas de tu casa, así que no hice ningún cambio. Que una de ellas la cambie en la aplicación.");
  return await terminar("No puedo hacer ese cambio en esta llamada.");
 }
 // El perfil sale de la base de datos (la clave dice quién es), no de la llamada.
 if(v.rol!==p.rol||!permitida(v.rol,p.nombre))return await terminar("Tu perfil no tiene permiso para hacer eso.");
 await guardar("(confirmada)"); // la acción preparada se usa una sola vez
 let texto:string,hecho=false,tarde=false;
 const resultado=(ok:boolean)=>db.rpc("coral_tel_accion_resultado",{p_call_sid:callSid,p_accion:p.nombre,p_usuario:v.usuario_id,p_ok:ok});
 const tarea=(async()=>{
  const s=await sesionDe(db,v.usuario_id);
  try{const r=await ejecutar({db,dbu:s.dbu,uid:v.usuario_id,rol:v.rol,casa_id:id.casa_id??null,casa:id.casa??null},p);hecho=true;return textoHecho(p.nombre,r);}
  finally{await s.cerrar();}
 })();
 try{
  texto=await Promise.race([tarea,dormir(11000).then(()=>{throw Error("tiempo");})]) as string;
 }catch(e){
  const m=String((e as Error)?.message||"");
  if(m==="tiempo"){
   // Sigue en segundo plano y la bitácora guarda cómo terminó de verdad.
   tarde=true;texto="La orden se mandó pero está tardando en confirmarse. Revisa en la aplicación antes de pedirla otra vez.";
   const rt=(globalThis as any).EdgeRuntime;if(rt?.waitUntil)rt.waitUntil(tarea.then(()=>resultado(true),()=>resultado(false)));
  }else{texto=textoError(e);console.error("coral-telefono accion:",p.nombre,"no se completó");}
 }
 if(!tarde)await resultado(hecho);
 return await terminar(texto+(hecho&&v.nombre?" Gracias, "+String(v.nombre).replace(/^./,(x:string)=>x.toUpperCase())+".":""));
}

async function firmaValida(req:Request,params:URLSearchParams):Promise<boolean>{
 const recibida=req.headers.get("X-Twilio-Signature")||"";
 if(!recibida||authToken().length<20)return false;
 let texto=base()+new URL(req.url).search;
 for(const k of Array.from(new Set(params.keys())).sort())texto+=k+(params.get(k)||"");
 const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(authToken()),{name:"HMAC",hash:"SHA-1"},false,["sign"]);
 const mac=new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(texto)));
 const esperada=btoa(String.fromCharCode(...mac));
 if(esperada.length!==recibida.length)return false;
 let d=0;for(let i=0;i<esperada.length;i++)d|=esperada.charCodeAt(i)^recibida.charCodeAt(i);
 return d===0;
}

const num=(x:unknown)=>Number(x)||0;
const pesos=(x:number)=>new Intl.NumberFormat("es-MX",{maximumFractionDigits:2}).format(x)+" pesos";
const dia=(iso:string)=>{try{return new Intl.DateTimeFormat("es-MX",{weekday:"long",day:"numeric",month:"long",timeZone:"UTC"}).format(new Date(String(iso).slice(0,10)+"T00:00:00Z"));}catch{return String(iso);}};
const hoyMx=()=>new Intl.DateTimeFormat("en-CA",{year:"numeric",month:"2-digit",day:"2-digit",timeZone:"America/Mexico_City"}).format(new Date());
const sumarDias=(iso:string,n:number)=>{const d=new Date(String(iso).slice(0,10)+"T00:00:00Z");d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
const diasEntre=(a:string,b:string)=>Math.round((Date.parse(b+"T00:00:00Z")-Date.parse(a+"T00:00:00Z"))/86400000);
const ESTADO:Record<string,string>={pendiente:"en revisión",aprobado:"aprobado",rechazado:"rechazado",cancelado:"cancelado"};

// Cuotas pendientes con la misma regla de corte que la plataforma: vencimiento + días de gracia.
function calcularPendientes(cuotas:any[],pagos:any[],hoy:string){
 const aplicado=new Map<string,number>();
 for(const x of pagos)aplicado.set(String(x.cuota_id),num(aplicado.get(String(x.cuota_id)))+num(x.monto));
 const lista:any[]=[];
 for(const x of cuotas){
  if(x.archivada||x.oculta_por_retiro_integracion)continue;
  const pendiente=Math.max(0,num(x.monto)-num(aplicado.get(String(x.id))));
  if(pendiente<=.009)continue;
  const gracia=x.dias_gracia!==null&&x.dias_gracia!==undefined&&Number.isFinite(Number(x.dias_gracia))?Number(x.dias_gracia):10;
  const corte=x.vencimiento?sumarDias(x.vencimiento,gracia):null;
  lista.push({casa_id:x.casa_id,concepto:x.concepto||"Cuota",pendiente,corte,ultimo:corte?sumarDias(corte,-1):null,suspende:!!corte&&corte<=hoy,dias:corte?diasEntre(hoy,corte):null});
 }
 return lista.sort((a,b)=>String(a.corte||"9999").localeCompare(String(b.corte||"9999")));
}
const CUOTAS_CAMPOS="id,casa_id,concepto,monto,vencimiento,dias_gracia,archivada,oculta_por_retiro_integracion";
// Datos de UNA casa.
async function datosCasa(db:any,casaId:string){
 const hoy=hoyMx();
 const [c,q,p,r]=await Promise.all([
  db.from("casas").select("numero,pagado_hasta").eq("id",casaId).limit(1),
  db.from("cuotas").select(CUOTAS_CAMPOS).eq("casa_id",casaId).limit(1000),
  db.from("pagos").select("cuota_id,monto,fecha").eq("casa_id",casaId).order("fecha",{ascending:false}).limit(3000),
  db.from("reportes_pago").select("estado,monto,created_at,motivo_rechazo").eq("casa_id",casaId).order("created_at",{ascending:false}).limit(3)]);
 for(const x of [c,q,p,r])if(x.error)throw Error(x.error.message);
 const lista=calcularPendientes(q.data,p.data,hoy);
 return {hoy,casa:c.data[0]?.numero,pagado_hasta:c.data[0]?.pagado_hasta||null,lista,
  total:lista.reduce((s,x)=>s+x.pendiente,0),suspendido:lista.some(x=>x.suspende),
  proxima:lista.find(x=>x.corte&&!x.suspende)||null,ultimoPago:p.data[0]||null,reportes:r.data};
}
// ===== Solo personal (Sistema Admin y administradores) =====
const listaCasas=(xs:any[],n=8)=>xs.slice(0,n).map(x=>String(x)).join(", ")+(xs.length>n?" y "+(xs.length-n)+" más":"");
const inicioMes=(hoy:string)=>hoy.slice(0,8)+"01";
const inicioSemana=(hoy:string)=>{const d=new Date(hoy+"T00:00:00Z");return sumarDias(hoy,-((d.getUTCDay()+6)%7));};
// Foto de toda la privada, con una sola carga por pregunta.
async function fotoPrivada(db:any,rol:string){
 const hoy=hoyMx(),mes=inicioMes(hoy),desde=sumarDias(mes,-40);
 const [c,q,p,r,g,v]=await Promise.all([
  db.from("casas").select("id,numero,activo").limit(1000),
  db.from("cuotas").select(CUOTAS_CAMPOS).limit(8000),
  db.from("pagos").select("cuota_id,casa_id,monto,fecha,metodo").limit(30000),
  db.from("reportes_pago").select("casa_id,monto,created_at,estado,fecha_pago").eq("estado","pendiente").order("created_at",{ascending:true}).limit(300),
  rol==="owner"?db.from("gastos").select("fecha,categoria,concepto,monto").gte("fecha",desde).limit(2000):Promise.resolve({data:[],error:null}),
  db.from("visitas").select("fecha,estado").eq("fecha",hoy).limit(500)]);
 for(const x of [c,q,p,r,g,v])if(x.error)throw Error(x.error.message);
 const nombre=new Map<string,string>(c.data.map((x:any)=>[x.id,String(x.numero)]));
 const porCasa=new Map<string,any>();
 for(const x of calcularPendientes(q.data,p.data,hoy)){
  if(!x.casa_id||!nombre.has(x.casa_id))continue;
  const k=porCasa.get(x.casa_id)||{casa:nombre.get(x.casa_id),total:0,cuotas:0,suspendida:false,corte:null,ultimo:null};
  k.total+=x.pendiente;k.cuotas++;
  if(x.suspende)k.suspendida=true;else if(x.corte&&(!k.corte||x.corte<k.corte)){k.corte=x.corte;k.ultimo=x.ultimo;}
  porCasa.set(x.casa_id,k);
 }
 const deudas=[...porCasa.values()].sort((a,b)=>b.total-a.total);
 const pagos=p.data.filter((x:any)=>x.fecha).map((x:any)=>({casa:nombre.get(x.casa_id)??"?",monto:num(x.monto),fecha:String(x.fecha).slice(0,10),metodo:x.metodo||""}))
  .sort((a:any,b:any)=>b.fecha.localeCompare(a.fecha));
 return {hoy,mes,rol,casas:c.data.filter((x:any)=>x.activo!==false).length,nombre,deudas,pagos,
  comprobantes:r.data.map((x:any)=>({casa:nombre.get(x.casa_id)??"?",monto:num(x.monto),enviado:String(x.created_at).slice(0,10)})),
  gastos:g.data.map((x:any)=>({fecha:String(x.fecha).slice(0,10),categoria:x.categoria||"Otros",concepto:x.concepto||"",monto:num(x.monto)})),
  visitasHoy:v.data.length};
}
function periodo(m:string,hoy:string){
 if(/\bantier\b|\bantes de ayer\b/.test(m))return {desde:sumarDias(hoy,-2),hasta:sumarDias(hoy,-2),txt:"antier"};
 if(/\bayer\b/.test(m))return {desde:sumarDias(hoy,-1),hasta:sumarDias(hoy,-1),txt:"ayer"};
 if(/\bsemana pasada\b/.test(m)){const s=inicioSemana(hoy);return {desde:sumarDias(s,-7),hasta:sumarDias(s,-1),txt:"la semana pasada"};}
 if(/\b(semana|7 dias|siete dias)\b/.test(m))return {desde:inicioSemana(hoy),hasta:hoy,txt:"esta semana"};
 if(/\bmes pasado\b/.test(m)){const f=sumarDias(inicioMes(hoy),-1);return {desde:inicioMes(f),hasta:f,txt:"el mes pasado"};}
 if(/\b(mes|mensual)\b/.test(m))return {desde:inicioMes(hoy),hasta:hoy,txt:"este mes"};
 if(/\b(ano|anual)\b/.test(m))return {desde:hoy.slice(0,4)+"-01-01",hasta:hoy,txt:"este año"};
 if(/\bhoy\b/.test(m))return {desde:hoy,hasta:hoy,txt:"hoy"};
 return null;
}
function textoCobranza(f:any,per:any){
 const xs=f.pagos.filter((x:any)=>x.fecha>=per.desde&&x.fecha<=per.hasta);
 if(!xs.length)return "No hay pagos registrados "+per.txt+".";
 const casas=[...new Set(xs.map((x:any)=>x.casa))];
 return (xs.length===1?"Se registró 1 pago":"Se registraron "+xs.length+" pagos")+" "+per.txt+", por "+pesos(xs.reduce((s:number,x:any)=>s+x.monto,0))+
  ", de "+(casas.length===1?"la casa ":"las casas ")+listaCasas(casas)+".";
}
function textoGastos(f:any,per:any){
 const xs=f.gastos.filter((x:any)=>x.fecha>=per.desde&&x.fecha<=per.hasta);
 if(!xs.length)return "No hay gastos registrados "+per.txt+".";
 const cat=new Map<string,number>();for(const x of xs)cat.set(x.categoria,num(cat.get(x.categoria))+x.monto);
 const top=[...cat.entries()].sort((a,b)=>b[1]-a[1]).slice(0,3).map(([k,v])=>k+", "+pesos(v)).join("; ");
 const cap=per.txt.charAt(0).toUpperCase()+per.txt.slice(1);
 return cap+" se gastaron "+pesos(xs.reduce((s:number,x:any)=>s+x.monto,0))+" en "+xs.length+(xs.length===1?" movimiento":" movimientos")+". Lo principal: "+top+".";
}
function textoResumen(f:any){
 if(!f.deudas.length)return "Buenas noticias: ninguna casa tiene adeudo en este momento.";
 const total=f.deudas.reduce((s:number,x:any)=>s+x.total,0);
 const susp=f.deudas.filter((x:any)=>x.suspendida);
 const prox=f.deudas.filter((x:any)=>!x.suspendida&&x.corte&&diasEntre(f.hoy,x.corte)<=10).sort((a:any,b:any)=>a.corte.localeCompare(b.corte));
 let t=f.deudas.length+" de "+f.casas+" casas tienen adeudo, por un total de "+pesos(total)+".";
 t+=susp.length?" Con acceso suspendido: "+susp.length+(susp.length===1?" casa, la ":" casas: ")+listaCasas(susp.map((x:any)=>x.casa))+".":" Ninguna casa está suspendida.";
 if(prox.length)t+=" En los próximos 10 días llegan a su corte: "+listaCasas(prox.map((x:any)=>x.casa))+".";
 if(f.comprobantes.length)t+=" Además, hay "+f.comprobantes.length+(f.comprobantes.length===1?" comprobante":" comprobantes")+" por revisar.";
 return t;
}
function textoTop(f:any){
 if(!f.deudas.length)return "Ninguna casa tiene adeudo en este momento.";
 const t=f.deudas.slice(0,5).map((x:any)=>"la "+x.casa+", "+pesos(x.total)+(x.suspendida?", suspendida":""));
 return "Las casas que más deben son: "+t.join("; ")+".";
}
function textoComprobantesPend(f:any){
 const xs=f.comprobantes;
 if(!xs.length)return "No hay comprobantes pendientes de revisar.";
 return "Hay "+xs.length+(xs.length===1?" comprobante":" comprobantes")+" por revisar, por "+pesos(xs.reduce((s:number,x:any)=>s+x.monto,0))+
  ". El más antiguo llegó el "+dia(xs[0].enviado)+". Son de: casa "+listaCasas([...new Set(xs.map((x:any)=>x.casa))])+". Puedes revisarlos en la aplicación, en Cuotas, Pagos reportados.";
}
const DECENAS:Record<string,number>={cuarenta:40,cincuenta:50,sesenta:60};
const UNIDADES:Record<string,number>={uno:1,un:1,una:1,dos:2,tres:3,cuatro:4,cinco:5,seis:6,siete:7,ocho:8,nueve:9};
// Número de casa dicho en la frase. Fuera de 40–66 solo cuenta si dijo «casa».
function casaMencionada(m:string){
 // No toma montos ni cantidades («cincuenta pesos», «45 días») como número de casa.
 const esCantidad=(x:RegExpExecArray)=>/^\s+(pesos|mil|dias|cuotas|pagos|por ciento)\b/.test(m.slice(x.index+x[0].length));
 for(const x of m.matchAll(/\b(cuarenta|cincuenta|sesenta)(?:\s+y\s+(uno|un|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve))?\b/g))
  if(!esCantidad(x as RegExpExecArray))return DECENAS[x[1]]+(x[2]?UNIDADES[x[2]]:0);
 const c=m.match(/\bcasa\s*(?:numero\s*)?(\d{1,3})\b/);if(c)return Number(c[1]);
 for(const x of m.matchAll(/(?:^|\b(?:la|el|numero|de)\s+)(\d{2})\b/g)){
  const n=Number(x[1]);if(n>=40&&n<=66&&!esCantidad(x as RegExpExecArray))return n;
 }
 return null;
}
const SEGUIMIENTO=/^(y |y la |y el |y de |y que tal |que tal |ahora )|\b(esa casa|esa misma|la misma|de ella|su (saldo|deuda|corte|fecha|comprobante|pago|ultimo))\b/;
const AYUDA_PERSONAL="Puedo decirte el saldo de cualquier casa, el resumen de adeudos y cortes, las casas que más deben, lo cobrado hoy, en la semana o en el mes, y los comprobantes por revisar.";
function textoDeCasa(d:any,casa:number,tipo:string){
 return tipo==="fecha"?textoFecha(d).replace(/Te quedan/,"A la casa "+casa+" le quedan").replace(/Hoy es tu/,"Hoy es el").replace(/^No tienes cuotas pendientes, así que no tienes/,"La casa "+casa+" no tiene cuotas pendientes, así que no tiene").replace(/^Tu fecha/,"Su fecha").replace(/^Tus cuotas/,"Sus cuotas"):
  tipo==="comprobante"?"Casa "+casa+". "+textoComprobante(d).replace(/^Tu /,"Su ").replace(/^No has enviado comprobantes de pago\..*$/,"No ha enviado comprobantes de pago."):
  tipo==="pagos"?"Casa "+casa+". "+textoPagos(d).replace(/^Tu /,"Su ").replace(/ Tienes/," Tiene"):
  textoSaldo(d).replace(/^Estás al corriente: /,"Está al corriente: ").replace(" tu pago."," su pago.").replace(" Tu fecha límite para pagar"," Su fecha límite para pagar");
}
async function respuestaPersonal(db:any,id:any,pregunta:string,tipo:string,ctx:any):Promise<{r?:string,tema?:string,casa?:number,agente?:boolean}>{
 const m=norm(pregunta);
 if(/\b(quien te (creo|hizo|programo|desarrollo)|tu creador|quien eres|como te llamas)\b/.test(m))
  return {r:id.rol==="owner"?"Soy Coral, y tú eres mi creador. Creaste esta plataforma y me diste vida para ayudarte a administrar la privada.":"Soy Coral, la asistente de la privada. Me creó Sistema Admin, el creador de esta plataforma.",tema:"identidad"};
 if(BORRAR.test(m))return {r:"Por teléfono no borro registros. Eso se hace en la aplicación, y solo Sistema Admin puede eliminar pagos y deudas.",tema:"accion"};
 if(pideAbrir(m))return {r:"Por teléfono, el portón solo lo abre Sistema Admin. Puedes abrirlo desde la aplicación, en Control digital.",tema:"accion"};
 // Pedir que haga algo: lo prepara el agente y se confirma con la clave de quien llama.
 if(PIDE_ACCION.test(m)||/\b(abre|abrir|llama a)\b/.test(m))return {agente:true,casa:casaMencionada(m)??undefined};
 // Temas de otras secciones de la app (controles, residentes, paquetes…): los resuelve el agente.
 if(/\b(control\w*|residente\w*|vive\w*|viven|nombres?|incidente\w*|paquete\w*|huella\w*|multa\w*|avisos?|reportes? de mantenimiento|mantenimiento|evento\w*|reservaci\w*|esp32|porton|sensor\w*|temperatura|placas?|pases?)\b/.test(m))
  return {agente:true,casa:casaMencionada(m)??undefined};
 // 1) Una casa: dicha ahora, o la anterior si es una pregunta de seguimiento («¿y cuándo es su corte?»).
 let casa=casaMencionada(m);
 const general=/\b(resumen|privada|todas|cuantas casas|quienes|que casas|cuales casas|cobr\w*|recaud\w*|gast\w*|comprobantes por revisar|mas deben?|deben? mas|deudores|morosos)\b/.test(m);
 if(casa===null&&ctx.casa&&!general&&(SEGUIMIENTO.test(m)||["saldo","fecha","pagos","comprobante"].includes(tipo))&&!/\b(mi casa|debo|mi saldo|mis)\b/.test(m))casa=Number(ctx.casa);
 if(casa!==null){
  if(casa<40||casa>66)return {r:"Solo hay casas de la 40 a la 66. ¿Qué casa quieres consultar?",tema:ctx.tema};
  const c=await db.from("casas").select("id").eq("numero",String(casa)).limit(2);
  if(c.error)throw Error(c.error.message);
  if(c.data.length!==1)return {r:"No encontré la casa "+casa+" registrada.",tema:ctx.tema};
  // Algo distinto de saldo, corte, pagos o comprobante («los controles de la 63»): lo resuelve el agente.
  if(tipo==="otro"&&!/^(y )?(la |el |casa )?(numero )?\w+( y \w+)?$/.test(m))return {agente:true,casa};
  // «¿y la 53?»: repite el último tema sobre otra casa.
  const t=["saldo","fecha","pagos","comprobante"].includes(tipo)?tipo:(["saldo","fecha","pagos","comprobante"].includes(ctx.tema)?ctx.tema:"saldo");
  const d=await datosCasa(db,c.data[0].id);
  return {r:textoDeCasa(d,casa,t),tema:t,casa};
 }
 // 2) Toda la privada.
 const f=await fotoPrivada(db,id.rol);
 const per=periodo(m,f.hoy);
 if(/\b(comprobante|comprobantes|por revisar|pagos reportados|reportes de pago)\b/.test(m))return {r:textoComprobantesPend(f),tema:"comprobantes"};
 if(/\b(gasto|gastos|gastamos|gastado|egreso|egresos)\b/.test(m)){
  if(id.rol!=="owner")return {r:"Los gastos solo los puede consultar Sistema Admin, en Finanzas.",tema:"gastos"};
  return {r:textoGastos(f,per||{desde:f.mes,hasta:f.hoy,txt:"este mes"}),tema:"gastos"};
 }
 if(/\b(cobr\w*|recaud\w*|ingres\w*|entr(o|aron)|pagaron|quien(es)? pag\w*|cuanto (se )?(ha )?pag\w*|pagos de (hoy|ayer|la semana|este mes|el mes))\b/.test(m)||(per&&/\bpag/.test(m)))
  return {r:textoCobranza(f,per||{desde:f.hoy,hasta:f.hoy,txt:"hoy"}),tema:"cobranza"};
 if(/\b(mas deben?|deben? mas|mayor(es)? deudas?|mas atrasad\w*|deudores|morosos|peores|top)\b/.test(m))return {r:textoTop(f),tema:"top"};
 if(/\bvisitas?\b/.test(m)&&/\bhoy\b/.test(m))return {r:f.visitasHoy?"Hoy hay "+f.visitasHoy+(f.visitasHoy===1?" visita registrada.":" visitas registradas."):"Hoy no hay visitas registradas.",tema:"visitas"};
 if(/\b(resumen|cortes?|suspendid\w*|proxim\w*|deuda total|quien(es)? debe\w*|cuanto (se )?debe la privada|como (va|esta|vamos) (la privada|todo)?|adeudos|novedades|pendientes)\b/.test(m))return {r:textoResumen(f),tema:"resumen"};
 if(["saldo","fecha","pagos"].includes(tipo)&&id.casa_id&&/\b(debo|mi casa|mi saldo|mis pagos|mi ultimo|mi corte|mi fecha)\b/.test(m)){
  const d=await datosCasa(db,id.casa_id);
  return {r:tipo==="fecha"?textoFecha(d):tipo==="pagos"?textoPagos(d):textoSaldo(d),tema:tipo,casa:Number(d.casa)||undefined};
 }
 // 3) Todo lo demás lo resuelve el agente, con las mismas herramientas que Coral en la app.
 return {agente:true};
}
function textoSaldo(d:any){
 if(!d.lista.length)return "Estás al corriente: la casa "+d.casa+" no tiene cuotas pendientes.";
 let t="La casa "+d.casa+" tiene un saldo pendiente de "+pesos(d.total)+", en "+d.lista.length+(d.lista.length===1?" cuota.":" cuotas.");
 if(d.suspendido)t+=" El acceso digital está suspendido por adeudo; se reactiva solo en cuanto se registra o se aprueba tu pago.";
 if(d.proxima)t+=" Tu fecha límite para pagar es el "+dia(d.proxima.ultimo)+".";
 return t;
}
function textoFecha(d:any){
 if(!d.lista.length)return "No tienes cuotas pendientes, así que no tienes fecha límite por ahora. Recuerda que la cuota mensual vence el último día de cada mes.";
 if(d.proxima){
  const n=d.proxima.dias;
  return (d.suspendido?"El acceso digital ya está suspendido por una cuota vencida. ":"")+(n<=1?"Hoy es tu último día para pagar ":"Te quedan "+n+" días para pagar ")+d.proxima.concepto+", de "+pesos(d.proxima.pendiente)+". El último día es el "+dia(d.proxima.ultimo)+(d.suspendido?".":"; a partir del "+dia(d.proxima.corte)+" se suspendería el acceso digital.");
 }
 if(d.suspendido)return "Tu fecha límite ya pasó y el acceso digital está suspendido. Se reactiva en cuanto se registra o se aprueba tu pago.";
 return "Tus cuotas pendientes no tienen fecha de vencimiento registrada.";
}
function textoComprobante(d:any){
 const u=d.reportes[0];
 if(!u)return "No has enviado comprobantes de pago. Cuando pagues, súbelo en la aplicación, en Cuotas, Reportar pago.";
 let t="Tu último comprobante, de "+pesos(num(u.monto))+", enviado el "+dia(u.created_at)+", está "+(ESTADO[u.estado]||u.estado)+".";
 if(u.estado==="rechazado"&&u.motivo_rechazo)t+=" El motivo fue: "+String(u.motivo_rechazo).slice(0,140)+". Puedes enviar uno nuevo.";
 if(u.estado==="pendiente")t+=" Administración lo revisará pronto.";
 return t;
}
function textoPagos(d:any){
 const u=d.ultimoPago;
 if(!u)return "No tengo pagos registrados para la casa "+d.casa+".";
 return "Tu último pago registrado fue de "+pesos(num(u.monto))+", el "+dia(u.fecha)+"."+(d.pagado_hasta?" Tienes pagado hasta el "+dia(d.pagado_hasta)+".":"");
}
const COMO_PAGAR="Puedes pagar por transferencia o depósito. En la aplicación, en Cuotas, Mis mensualidades, ves cuánto debes y los datos para pagar. Después sube tu comprobante en Reportar pago y Administración lo revisa.";
const AYUDA="Por teléfono puedo decirte tu saldo, tu fecha límite de pago, el estado de tu comprobante y tu último pago.";
// Pedir que Coral haga algo (no solo consultar). Si se cuela una pregunta, igual la atiende el agente.
const PIDE_ACCION=/\b(registra\w*|apunta\w*|anota\w*|aprueba\w*|aprobar|rechaza\w*|manda\w*|envia\w*|publica\w*|crea|crear|creame|agenda\w*|levanta\w*|reporta|reportar|reportame|reservar?\b|reservame|aparta\w*|cancela\w*|marca\w*|suspende\w*|reactiva\w*|otorga\w*|revoca\w*|inicia\w*|deten\w*|cambia\w*|ensena\w*|quiero (reportar|reservar|levantar|cancelar|registrar|apartar))\b/;
const BORRAR=/\b(borra|borrar|borrame|borres|elimina|eliminar|eliminame|elimines|quita la deuda|quita el pago|quitame la deuda)\b/;

const norm=(s:string)=>s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9\s]/g," ").replace(/\s+/g," ").trim();
function intencion(t:string){
 const m=norm(t);
 if(!m)return "vacio";
 if(/^(no|nada|ninguna|adios|bye|gracias|muchas gracias|no gracias|es todo|eso es todo|nada mas|ya no|hasta luego|ya)( gracias| es todo| nada mas| adios)*$/.test(m))return "despedida";
 if(/^(si|claro|sip|aja|si por favor|si tengo una duda|si tengo dudas|tengo una duda|una pregunta|si una pregunta)$/.test(m))return "afirmacion";
 if(/\b(comprobante|transferencia que envie|revisaron|aprobaron|rechazaron|reporte de pago)\b/.test(m))return "comprobante";
 if(/\b(como|donde|a que cuenta|clabe|metodo|metodos|forma de pago|formas de pago)\b.*\bpag/.test(m))return "como_pagar";
 if(/\b(ultimo pago|mis pagos|pague|pagado|pagos)\b/.test(m))return "pagos";
 if(/\b(cuando|fecha|limite|vence|vencimiento|cort|suspend|bloque)/.test(m))return "fecha";
 if(/\b(debo|deuda|adeudo|saldo|pendiente|cuanto (tengo que |le )?(pag|deb)|estado de cuenta|al corriente)/.test(m))return "saldo";
 return "otro";
}


// ===== Agente en segundo plano =====
// Twilio espera la respuesta como máximo 15 segundos, y el agente puede tardar más (consulta varias
// tablas). Se lanza en segundo plano y la llamada vuelve a preguntar por el resultado con <Redirect>.
const dormir=(ms:number)=>new Promise(r=>setTimeout(r,ms));
const NO_PUDE="No pude encontrar esa información por teléfono. Puedes revisarla en la aplicación o preguntarme de otra forma.";
const redirigir=(q:string,n:number,texto="")=>xml("<Response>"+(texto?say(texto):"")+'<Redirect method="POST">'+esc(urlPaso("espera")+"&q="+q+"&n="+n)+"</Redirect></Response>");
const punto=(t:string)=>/[.!?]$/.test(t)?t:t+".";
async function lanzarAgente(db:any,callSid:string,id:any,pregunta:string,ctx:any,previo:any[]){
 const key=Deno.env.get("OPENAI_API_KEY"),personal=id.rol!=="residente";
 if(!key)return preguntar((personal?AYUDA_PERSONAL:AYUDA)+" ¿Algo más?",0,personal?HINTS_PERSONAL:HINTS);
 const q=crypto.randomUUID().replace(/-/g,"").slice(0,12);
 const base={casa:ctx.casa??null,tema:"agente",hist:previo.slice(-4)};
 await db.rpc("coral_tel_guardar_contexto",{p_call_sid:callSid,p_contexto:{...base,pendiente:q}});
 const tarea=(async()=>{
  let r:{texto?:string,propuesta?:any}|null=null;
  try{r=await agenteTelefono({db,key,modelo:Deno.env.get("CORAL_TEL_MODELO")||"gpt-4.1",fetch,datosCasa},id,pregunta,ctx);}
  catch(e){console.error("coral-telefono agente:",String((e as Error)?.message||e).slice(0,160));}
  let texto=r?.texto||NO_PUDE,extra:any={};
  if(r?.propuesta){
   // Antes de leer la acción, revisa que quien llama tenga clave y no esté bloqueado.
   const p=r.propuesta,{data:k}=await db.rpc("coral_tel_confirmar",{p_call_sid:callSid,p_accion:p.nombre,p_clave:null});
   if(k?.motivo==="pide_clave"){
    // La memoria de la llamada tiene un tope de tamaño: lo muy largo (un aviso enorme) se hace en la app.
    if(new TextEncoder().encode(JSON.stringify(p)).length>7000)texto="Es demasiado largo para hacerlo por teléfono. Hazlo en la aplicación, por favor.";
    else{texto="Esto es lo que voy a hacer: "+punto(paraVoz(p.resumen))+CONFIRMA;extra={propuesta:p};}
   }else texto=k?.motivo==="sin_clave"?SIN_CLAVE_ACCION:k?.motivo==="bloqueada"?BLOQUEADA_ACCION:"No puedo hacer cambios en esta llamada. Puedes hacerlo en la aplicación.";
  }
  // Si Coral terminó con una pregunta suya («¿lo reporto?»), el «sí» o el «no» siguiente es la respuesta.
  const espera=!extra.propuesta&&/\?$/.test(texto)&&!/(algo mas|otra cosa|en que mas te ayudo)\?$/.test(norm(texto)+"?");
  await db.rpc("coral_tel_guardar_contexto",{p_call_sid:callSid,p_contexto:{...base,hist:[...previo,{p:pregunta.slice(0,200),r:texto.slice(0,400)}].slice(-4),
   resultado:{q,r:texto,confirmar:!!extra.propuesta},...extra,...(espera?{espera_respuesta:true}:{})}});
 })();
 const rt=(globalThis as any).EdgeRuntime;
 if(rt?.waitUntil)rt.waitUntil(tarea);
 return redirigir(q,1,"Déjame revisar.");
}
async function esperarRespuesta(db:any,callSid:string,url:URL,ask:(t:string,v?:number)=>Response){
 const q=url.searchParams.get("q")||"",n=Number(url.searchParams.get("n")||1);
 if(!/^[0-9a-f]{12}$/.test(q)||!(n>=1&&n<=5))return ask("¿En qué más te ayudo?");
 const fin=Date.now()+9000;
 while(Date.now()<fin){
  const {data}=await db.rpc("coral_tel_leer_contexto",{p_call_sid:callSid});
  if(data?.resultado?.q===q){const r=String(data.resultado.r);
   if(data.resultado.confirmar&&data.propuesta)return pedirConfirmacion(r);
   return ask(r.endsWith("?")?r:r+" ¿Algo más?");}
  if(data?.pendiente!==q&&data?.resultado?.q!==q)return ask("¿En qué más te ayudo?");
  await dormir(800);
 }
 if(n>=5)return ask("Esta consulta está tardando más de lo normal. Puedes revisarla en la aplicación. ¿Te ayudo con otra cosa?");
 return redirigir(q,n+1,n===1?"Sigo revisando, un momento.":"");
}

Deno.serve(async(req)=>{
 if(req.method!=="POST")return xml("<Response><Hangup/></Response>",405);
 if(!(req.headers.get("Content-Type")||"").includes("application/x-www-form-urlencoded"))return xml("<Response><Hangup/></Response>",415);
 const params=new URLSearchParams(await req.text());
 if(!(await firmaValida(req,params)))return xml("<Response><Hangup/></Response>",403);
 const url=new URL(req.url),paso=url.searchParams.get("paso")||"inicio",vacio=Number(url.searchParams.get("vacio")||0);
 const supabaseUrl=Deno.env.get("SUPABASE_URL")||"",service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
 if(!supabaseUrl||!service)return colgar("Hola, soy Coral. Por ahora no puedo atender llamadas. Intenta más tarde.");
 const db=createClient(supabaseUrl,service,{auth:{persistSession:false,autoRefreshToken:false}});
 try{
  // Se identifica la casa en CADA paso, a partir del número que llama: no se confía en datos de la URL.
  const {data:id,error}=await db.rpc("coral_tel_identificar",{p_numero:params.get("From")||"",p_call_sid:params.get("CallSid")||""});
  if(error)throw Error(error.message);
  if(!id?.ok){
   if(id?.motivo==="limite_llamadas")return colgar("Hola, soy Coral. Ya se hicieron varias consultas de tu casa en la última hora. Intenta más tarde o revisa la aplicación.");
   if(id?.motivo==="limite_preguntas")return colgar("Por seguridad, terminamos esta llamada. Puedes volver a llamar o revisar todo en la aplicación. Hasta luego.");
   if(id?.motivo==="no_registrado")return colgar("Hola, soy Coral, la asistente de Privada Valle de los Beteles. Este teléfono no está registrado ni verificado en ninguna casa. Para consultar tu saldo por teléfono, registra tu número en la aplicación, en Teléfonos del interfón. Hasta luego.");
   return colgar("Hola, soy Coral. Por ahora no puedo atender tu llamada. Intenta más tarde.");
  }
  const personal=id.rol==="owner"||id.rol==="admin";
  const ask=(t:string,v=0)=>preguntar(t,v,personal?HINTS_PERSONAL:HINTS);
  const nombre=String(id.nombre||"").replace(/^./,(x:string)=>x.toUpperCase());
  if(paso==="inicio"&&id.rol==="owner")
   return ask("Hola"+(nombre?" "+nombre:"")+", soy Coral. Qué gusto escucharte, mi creador. Te reconocí como Sistema Admin. ¿En qué te ayudo con la privada? Pregúntame lo que necesites o pídeme que lo haga: registrar un pago, aprobar comprobantes, publicar un aviso y mucho más.");
  if(paso==="inicio"&&id.rol==="admin")
   return ask("Hola"+(nombre?" "+nombre:"")+", soy Coral. Te reconocí como Administración. ¿En qué te ayudo con la privada? Pregúntame lo que necesites, como cualquier casa o la cobranza, o pídeme que registre un pago o publique un aviso.");
  if(paso==="inicio")
   return ask("Hola, soy Coral, la asistente de Privada Valle de los Beteles. Te reconocí como la casa "+id.casa+". ¿Tienes alguna duda sobre tu domicilio? Con gusto te ayudo; puedes preguntarme cuánto debes o tu fecha límite, o pedirme que levante un reporte de mantenimiento.");
  const callSid=params.get("CallSid")||"";
  if(paso==="espera")return await esperarRespuesta(db,callSid,url,ask);
  if(paso==="confirmar")return await confirmarAccion(db,callSid,id,String(params.get("Digits")||""),ask);
  if(paso==="clave"){
   if(id.rol!=="owner")return colgar("Esa opción no está disponible. Hasta luego.");
   return await abrirPorton(db,callSid,String(params.get("Digits")||""),ask);
  }
  const pregunta=String(params.get("SpeechResult")||"").trim();
  const tipo=intencion(pregunta);
  if(tipo==="vacio"){
   if(vacio>=1)return colgar("No te escuché. Puedes volver a llamar cuando quieras. Hasta luego.");
   return ask(personal?"Disculpa, no te escuché bien. ¿Qué quieres consultar? Por ejemplo: cuánto debe la casa 52, o cuánto se cobró este mes.":"Disculpa, no te escuché bien. ¿Tienes alguna duda sobre tu domicilio? Puedes decirme, por ejemplo: cuánto debo.",vacio+1);
  }
  const ctx=id.contexto&&typeof id.contexto==="object"?id.contexto:{};
  const previo=(Array.isArray(ctx.hist)?ctx.hist:[]);
  const m=norm(pregunta);
  // Coral había hecho una pregunta suya («¿quieres que lo reporte?»): el sí o el no le responde a ella.
  if(ctx.espera_respuesta&&/^(no|no gracias|mejor no|no por ahora|asi dejalo|dejalo asi)$/.test(m)){
   await db.rpc("coral_tel_guardar_contexto",{p_call_sid:callSid,p_contexto:{casa:ctx.casa??null,tema:null,hist:previo}});
   return ask("De acuerdo, no hago nada. ¿Te ayudo con otra cosa?");
  }
  if(ctx.espera_respuesta&&tipo==="afirmacion")return await lanzarAgente(db,callSid,id,pregunta,ctx,previo);
  if(tipo==="afirmacion")return ask("Claro, dime, ¿cuál es tu duda?");
  if(tipo==="despedida")return colgar("Con gusto. Que tengas un excelente día. Hasta luego.");
  if(id.rol==="owner"&&pideAbrir(m))return await iniciarApertura(db,callSid,m,ask);
  if(personal){
   const res=await respuestaPersonal(db,id,pregunta,tipo,ctx);
   if(res.agente)return await lanzarAgente(db,callSid,id,pregunta,{...ctx,casa:res.casa??ctx.casa??null},previo);
   const r=res.r||AYUDA_PERSONAL;
   const hist=[...previo,{p:pregunta.slice(0,200),r:r.slice(0,400)}].slice(-4);
   await db.rpc("coral_tel_guardar_contexto",{p_call_sid:callSid,p_contexto:{casa:res.casa??ctx.casa??null,tema:res.tema||null,hist}});
   return ask(r.endsWith("?")?r:r+" ¿Algo más?");
  }
  // Residente: solo su casa.
  if(pideAbrir(m))return ask("Por teléfono, el portón solo lo abre Sistema Admin. Tú puedes abrirlo desde la aplicación, en Control digital. ¿Te ayudo con otra cosa?");
  if(BORRAR.test(m))return ask("Por teléfono no borro registros. Si necesitas corregir algo, hazlo en la aplicación o con Administración. ¿Te ayudo con otra cosa?");
  // Lo que no sea saldo, fecha, comprobante o pagos (o pedir que haga algo) lo resuelve el agente.
  if(Deno.env.get("OPENAI_API_KEY")&&(tipo==="otro"||tipo==="como_pagar"||PIDE_ACCION.test(m)))
   return await lanzarAgente(db,callSid,id,pregunta,{...ctx,casa:id.casa},previo);
  const d=await datosCasa(db,id.casa_id);
  const r=tipo==="saldo"?textoSaldo(d):tipo==="fecha"?textoFecha(d):tipo==="comprobante"?textoComprobante(d):
   tipo==="pagos"?textoPagos(d):tipo==="como_pagar"?COMO_PAGAR:AYUDA;
  await db.rpc("coral_tel_guardar_contexto",{p_call_sid:callSid,p_contexto:{casa:id.casa??null,tema:tipo,hist:[...previo,{p:pregunta.slice(0,200),r:r.slice(0,400)}].slice(-4)}});
  return ask(r+" ¿Te ayudo con algo más?");
 }catch(e){
  console.error("coral-telefono:",String((e as Error)?.message||e).slice(0,160));
  return colgar("Lo siento, tuve un problema para consultar la información. Intenta de nuevo en unos minutos.");
 }
});
