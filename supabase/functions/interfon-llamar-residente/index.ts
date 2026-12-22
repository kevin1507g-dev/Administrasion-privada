// Portero Virtual → aviso por llamada de Twilio al residente de la casa seleccionada.
// Público (QR): verify_jwt=false. Principal y luego respaldo; si la casa no tiene teléfono verificado, Sistema Admin.
// Aviso por voz; el residente marca 1 para abrir (confirmando con 9) o 2 para rechazar. El visitante confirma su salida (notifica a la casa).
// La apertura usa la ventana de Paquetería con todas sus reglas (SQL). Nunca devuelve números al navegador.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const env=(k:string)=>Deno.env.get(k)||"";
const cors={
 "Access-Control-Allow-Origin":"*",
 "Access-Control-Allow-Methods":"POST, OPTIONS",
 "Access-Control-Allow-Headers":"authorization, apikey, x-client-info, content-type",
 "Cache-Control":"no-store",
};
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{
 status,headers:{...cors,"Content-Type":"application/json; charset=utf-8"}
});
const twimlEmpty=(status=200)=>new Response('<?xml version="1.0" encoding="UTF-8"?><Response/>',{
 status,headers:{"Content-Type":"application/xml; charset=utf-8"}
});

export const TIPOS:Record<string,string>={
 comida:"un repartidor de comida",
 paqueteria:"un repartidor de paquetería",
 farmacia:"un repartidor de farmacia",
 visita:"una visita",
 otro:"un proveedor o técnico",
};
export const CASA_RE=/^(4[0-9]|5[0-9]|6[0-6])$/;

// Texto declarado por el visitante → seguro para TTS dentro de XML.
export function limpiar(valor:unknown,max:number):string{
 return String(valor??"")
  .normalize("NFC")
  .replace(/[\u0000-\u001f\u007f-\u009f<>&"'`{}\[\]\\|^~]/g," ")
  .replace(/https?:\/\/\S+/gi," ")
  .replace(/\s+/g," ")
  .trim()
  .slice(0,max);
}

export function construirMensaje(casa:string,tipo:string,nombre:string,empresa:string,motivo:string):string{
 return "Aviso del Portero Virtual de Privada Valle de los Beteles para la casa "+casa+". "+
  "En la entrada se encuentra "+TIPOS[tipo]+". "+
  "Nombre declarado: "+nombre+". "+
  "Empresa declarada: "+empresa+". "+
  "Motivo: "+motivo+". "+
  "Al terminar el aviso podrá abrir el portón o rechazar la visita.";
}

// Voz natural (neuronal) para llamadas. Se puede cambiar con el secreto TWILIO_VOZ, p. ej. "Polly.Mia-Generative".
const VOZ_TWILIO=(()=>{const v=(globalThis.Deno?.env?.get("TWILIO_VOZ")||"").trim();return /^(Polly|Google)\.[A-Za-z0-9-]{2,60}$/.test(v)?v:"Polly.Mia-Neural";})();
const voz=(texto:string)=>'<Say language="es-MX" voice="'+VOZ_TWILIO+'">'+texto+'</Say>';
export const OPCIONES="Marque 1 para abrir el portón al visitante. Marque 2 para rechazar la visita.";
const MOTIVOS_VOZ:Record<string,string>={
 fuera_servicio:"el portero virtual está fuera de servicio",
 casa_no_disponible:"la casa no está disponible",
 control_suspendido:"el control de acceso de su casa está suspendido por la administración",
 adeudo:"el acceso digital de su casa está suspendido por saldo pendiente",
 equipo_no_disponible:"el equipo del portón no está conectado",
 espera:"se acaba de usar el portón; intente en unos segundos desde la plataforma",
 basura:"hay una ventana de camión de basura activa",
 mantenimiento:"el portón está en mantenimiento",
 reservacion:"hay una reservación del portón en este horario",
};
export const xmlAttr=(s:string)=>s.replace(/&/g,"&amp;").replace(/"/g,"&quot;").replace(/</g,"&lt;");
const menu=(accion:string)=>'<Gather input="dtmf" numDigits="1" timeout="8" method="POST" action="'+xmlAttr(accion)+'">'+voz(OPCIONES)+'</Gather>';
// accion = URL firmada a la que Twilio envía la tecla marcada.
export function twiml(mensaje:string,accion:string):string{
 return '<?xml version="1.0" encoding="UTF-8"?><Response><Pause length="1"/>'+voz(mensaje)+menu(accion)+
  voz("Repito.")+voz(mensaje)+menu(accion)+voz("No se recibió ninguna opción. Gracias.")+'<Hangup/></Response>';
}
// accion = URL del menú principal; confirmar = URL del paso de confirmación (tecla 9).
export function twimlTecla(respuesta:string,accion:string,confirmar="",extra:{minutos?:number,motivo?:string}={}):string{
 const min=Number.isInteger(extra.minutos)&&extra.minutos!>0?extra.minutos!:3;
 const cuerpo=respuesta==="rechazado"?voz("Visita rechazada. Avisaremos al visitante en la entrada. Gracias.")+'<Hangup/>'
  :respuesta==="confirmar_apertura"&&confirmar?'<Gather input="dtmf" numDigits="1" timeout="8" method="POST" action="'+xmlAttr(confirmar)+'">'+
    voz("Se abrirá el portón en modo paquetería por "+min+(min===1?" minuto":" minutos")+". Para confirmar, marque 9. Para cancelar, marque cualquier otra tecla.")+
    '</Gather>'+voz("No se confirmó la apertura. El portón permanece cerrado.")+menu(accion)+voz("Gracias.")+'<Hangup/>'
  :respuesta==="abierto"?voz("Listo. Se abrió el portón en modo paquetería por "+min+(min===1?" minuto":" minutos")+". Gracias.")+'<Hangup/>'
  :respuesta==="no_abrio"?voz("No fue posible abrir el portón porque "+(MOTIVOS_VOZ[extra.motivo||""]||"el sistema no lo permitió")+". Avisaremos al visitante. Gracias.")+'<Hangup/>'
  :respuesta==="apertura_fallida"?voz("Esta visita ya fue atendida. Gracias.")+'<Hangup/>'
  :respuesta==="cancelada"?voz("Apertura cancelada. El portón permanece cerrado.")+menu(accion)+voz("Gracias.")+'<Hangup/>'
  :respuesta==="otra"?voz("Opción no válida.")+menu(accion)+voz("Gracias.")+'<Hangup/>'
  :'<Hangup/>';
 return '<?xml version="1.0" encoding="UTF-8"?><Response>'+cuerpo+'</Response>';
}

const config=()=>({
 sid:env("TWILIO_ACCOUNT_SID"),token:env("TWILIO_AUTH_TOKEN"),from:env("TWILIO_VOICE_FROM"),
});
const twilioListo=()=>{
 const c=config();
 return /^AC[0-9a-f]{32}$/i.test(c.sid)&&c.token.length>=20&&/^\+[1-9]\d{7,14}$/.test(c.from);
};
const callbackUrl=(id:string,evento="estado",paso="")=>new URL(
 "/functions/v1/interfon-llamar-residente?evento="+evento+"&id="+id+(paso?"&paso="+paso:""),
 env("SUPABASE_URL")||"https://invalid.example"
).href;
const xmlResp=(s:string,status=200)=>new Response(s,{status,headers:{"Content-Type":"application/xml; charset=utf-8"}});

async function sha256Hex(texto:string){
 const buf=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(texto));
 return Array.from(new Uint8Array(buf),b=>b.toString(16).padStart(2,"0")).join("");
}

async function firmaTwilioValida(req:Request,params:URLSearchParams,url:string){
 const recibida=req.headers.get("X-Twilio-Signature")||"";
 const token=config().token;
 if(!recibida||!token)return false;
 let texto=url;
 for(const k of Array.from(new Set(params.keys())).sort())texto+=k+(params.get(k)||"");
 const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(token),{name:"HMAC",hash:"SHA-1"},false,["sign"]);
 const mac=new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(texto)));
 const esperada=btoa(String.fromCharCode(...mac));
 if(esperada.length!==recibida.length)return false;
 let diff=0;
 for(let i=0;i<esperada.length;i++)diff|=esperada.charCodeAt(i)^recibida.charCodeAt(i);
 return diff===0;
}

async function crearLlamada(id:string,numero:string,mensaje:string,espera:number){
 const c=config();
 const body=new URLSearchParams({
  To:numero,From:c.from,Twiml:twiml(mensaje,callbackUrl(id,"tecla")),
  Timeout:String(Math.min(Math.max(espera|0,15),60)),TimeLimit:"150",
  StatusCallback:callbackUrl(id),StatusCallbackMethod:"POST",
 });
 try{
  const res=await fetch("https://api.twilio.com/2010-04-01/Accounts/"+c.sid+"/Calls.json",{
   method:"POST",
   headers:{"Authorization":"Basic "+btoa(c.sid+":"+c.token),"Content-Type":"application/x-www-form-urlencoded"},
   body,signal:AbortSignal.timeout(15000),
  });
  const data=await res.json().catch(()=>({}));
  const sid=String(data?.sid||"");
  return res.ok&&/^CA[0-9a-f]{32}$/i.test(sid)?sid:null;
 }catch(_){return null;}
}

type Db=ReturnType<typeof createClient>;

// Llama al número indicado; si Twilio rechaza la creación, pasa al siguiente teléfono.
async function llamarConRespaldo(db:Db,id:string,paso:{numero:string,intento:number,espera:number,mensaje:string}){
 let actual=paso;
 for(let i=0;i<2;i++){
  const sid=await crearLlamada(id,actual.numero,actual.mensaje,actual.espera);
  if(sid){
   await db.rpc("interfon_portero_llamada_sid",{p_id:id,p_intento:actual.intento,p_sid:sid});
   return true;
  }
  const {data}=await db.rpc("interfon_portero_llamada_resultado",{p_id:id,p_sid:null,p_status:"failed",p_duracion:0});
  if(data?.accion!=="llamar")return false;
  actual={numero:data.numero,intento:data.intento,espera:data.espera,mensaje:data.mensaje};
 }
 return false;
}

const MOTIVOS:Record<string,[number,string]>={
 casa_invalida:[400,"Escribe un número de casa del 40 al 66."],
 mensaje_invalido:[400,"Completa nombre, empresa y motivo."],
 origen_invalido:[400,"No se pudo identificar la solicitud."],
 fuera_servicio:[503,"El portero virtual está fuera de servicio."],
 casa_no_disponible:[404,"Esa casa no está disponible."],
 casa_sin_llamadas:[409,"Esta casa todavía no recibe avisos por llamada. Intenta de nuevo en un par de minutos."],
 casa_sin_telefono:[409,"Esta casa no tiene un teléfono disponible para avisos. Intenta de nuevo en un par de minutos."],
 casa_ocupada:[429,"Ya se está avisando a esta casa. Espera un par de minutos."],
 limite_origen:[429,"Demasiadas llamadas desde este dispositivo. Intenta en 15 minutos."],
 limite_diario:[429,"Se alcanzó el límite diario de llamadas. Intenta de nuevo en un par de minutos."],
};

if(import.meta.main)Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json({error:"Método no permitido."},405);
 const url=new URL(req.url);
 const db=createClient(env("SUPABASE_URL"),env("SUPABASE_SERVICE_ROLE_KEY"),{auth:{persistSession:false,autoRefreshToken:false}});
 try{
  // 1a) Tecla marcada por el residente (firmado por Twilio). paso=confirmar → tecla 9 para abrir.
  if(url.searchParams.get("evento")==="tecla"){
   const id=url.searchParams.get("id")||"";
   const paso=url.searchParams.get("paso")||"";
   const colgar=(st:number)=>xmlResp('<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>',st);
   if(!/^[0-9a-f-]{36}$/i.test(id)||(paso&&paso!=="confirmar"))return colgar(403);
   if(!(req.headers.get("Content-Type")||"").includes("application/x-www-form-urlencoded"))return colgar(415);
   const params=new URLSearchParams(await req.text());
   if(!(await firmaTwilioValida(req,params,callbackUrl(id,"tecla",paso)))||params.get("AccountSid")!==config().sid)return colgar(403);
   const digito=(params.get("Digits")||"").slice(0,1);
   const fnTecla=paso==="confirmar"?"interfon_portero_llamada_abrir":"interfon_portero_llamada_tecla";
   const {data,error}=await db.rpc(fnTecla,{p_id:id,p_sid:params.get("CallSid")||"",p_digito:digito});
   if(error)return xmlResp(twimlTecla(paso==="confirmar"?"no_abrio":"error",""));
   return xmlResp(twimlTecla(String(data?.respuesta||""),callbackUrl(id,"tecla"),callbackUrl(id,"tecla","confirmar"),
    {minutos:Number(data?.minutos),motivo:String(data?.motivo||"")}));
  }
  // 1b) Callback de estado de Twilio (firmado).
  if(url.searchParams.get("evento")==="estado"){
   const id=url.searchParams.get("id")||"";
   if(!/^[0-9a-f-]{36}$/i.test(id))return twimlEmpty(403);
   if(!(req.headers.get("Content-Type")||"").includes("application/x-www-form-urlencoded"))return twimlEmpty(415);
   const params=new URLSearchParams(await req.text());
   if(!(await firmaTwilioValida(req,params,callbackUrl(id)))||params.get("AccountSid")!==config().sid)return twimlEmpty(403);
   const sid=params.get("CallSid")||"";
   const status=params.get("CallStatus")||"";
   const duracion=Number.parseInt(params.get("CallDuration")||"0",10)||0;
   const {data,error}=await db.rpc("interfon_portero_llamada_resultado",{p_id:id,p_sid:sid,p_status:status,p_duracion:duracion});
   if(!error&&data?.accion==="llamar"&&twilioListo()){
    await llamarConRespaldo(db,id,{numero:data.numero,intento:data.intento,espera:data.espera,mensaje:data.mensaje});
   }
   return twimlEmpty();
  }

  // 2) Solicitudes del QR del portero.
  const body=await req.json().catch(()=>({}));
  const accion=String(body?.accion||"");
  if(accion==="estado"){
   const id=String(body?.id||"");
   if(!/^[0-9a-f-]{36}$/i.test(id))return json({error:"Solicitud inválida."},400);
   const {data,error}=await db.rpc("interfon_portero_llamada_estado",{p_id:id});
   if(error||!data?.ok)return json({error:"Solicitud no encontrada."},404);
   return json({ok:true,estado:data.estado,intento:data.intento,para_admin:data.para_admin===true});
  }
  if(accion==="salida"){
   const id=String(body?.id||"");
   if(!/^[0-9a-f-]{36}$/i.test(id))return json({error:"Solicitud inválida."},400);
   const {data,error}=await db.rpc("interfon_portero_llamada_salida",{p_id:id});
   if(error)return json({error:"No se pudo registrar tu salida."},500);
   if(!data?.ok)return json({error:String(data?.mensaje||"No se pudo registrar tu salida.")},409);
   return json({ok:true,salida_at:data.salida_at});
  }
  if(accion!=="iniciar")return json({error:"Acción no permitida."},400);
  if(!twilioListo())return json({error:"Las llamadas del portero aún no están configuradas. Intenta de nuevo en un par de minutos."},503);

  const casa=String(body?.casa??"").trim();
  const tipo=String(body?.tipo??"");
  const nombre=limpiar(body?.nombre,60),empresa=limpiar(body?.empresa,60),motivo=limpiar(body?.motivo,160);
  if(!CASA_RE.test(casa))return json({error:MOTIVOS.casa_invalida[1]},400);
  if(!Object.hasOwn(TIPOS,tipo))return json({error:"Selecciona el tipo de visita."},400);
  if(nombre.length<3||empresa.length<2||motivo.length<3)return json({error:MOTIVOS.mensaje_invalido[1]},400);

  const ip=(req.headers.get("x-forwarded-for")||"").split(",")[0].trim()||req.headers.get("cf-connecting-ip")||"sin-ip";
  const ipHash=await sha256Hex("interfon-portero:"+env("SUPABASE_SERVICE_ROLE_KEY").slice(-24)+":"+ip);
  const mensaje=construirMensaje(casa,tipo,nombre,empresa,motivo);
  const {data,error}=await db.rpc("interfon_portero_llamada_iniciar",{p_casa:casa,p_mensaje:mensaje,p_ip_hash:ipHash});
  if(error)return json({error:"No se pudo preparar la llamada."},500);
  if(!data?.ok){
   const [status,texto]=MOTIVOS[data?.motivo]||[409,"No se pudo llamar a esta casa."];
   return json({error:texto,motivo:data?.motivo},status);
  }
  const ok=await llamarConRespaldo(db,data.id,{numero:data.numero,intento:data.intento,espera:data.espera,mensaje:data.mensaje});
  if(!ok)return json({error:"No se pudo conectar la llamada con el residente. Intenta de nuevo en un par de minutos.",id:data.id},502);
  return json({ok:true,id:data.id,estado:data.intento===1?"llamando_principal":"llamando_respaldo",para_admin:data.para_admin===true});
 }catch(_){
  return url.searchParams.get("evento")?twimlEmpty(500):json({error:"No se pudo completar la solicitud."},500);
 }
});
