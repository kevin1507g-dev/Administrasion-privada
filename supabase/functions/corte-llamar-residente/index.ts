// Aviso por llamada (Twilio Voice, voz es-MX) antes de la fecha de corte.
// - Cron diario: header x-automation-secret (vault corte_llamadas_secret); la lista sale de public.corte_llamadas_preparar.
// - Prueba: Sistema Admin con su sesión; llama solo a su propio teléfono verificado.
// Nunca devuelve números al navegador ni los escribe en logs.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const env=(k:string)=>Deno.env.get(k)||"";
const cors={
 "Access-Control-Allow-Origin":"*",
 "Access-Control-Allow-Methods":"POST, OPTIONS",
 "Access-Control-Allow-Headers":"authorization, apikey, x-client-info, content-type, x-automation-secret",
 "Cache-Control":"no-store",
};
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{
 status,headers:{...cors,"Content-Type":"application/json; charset=utf-8"}
});

// Voz natural (neuronal) para llamadas. Se puede cambiar con el secreto TWILIO_VOZ, p. ej. "Polly.Mia-Generative".
const VOZ_TWILIO=(()=>{const v=(globalThis.Deno?.env?.get("TWILIO_VOZ")||"").trim();return /^(Polly|Google)\.[A-Za-z0-9-]{2,60}$/.test(v)?v:"Polly.Mia-Neural";})();
export const xmlTexto=(s:string)=>s.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
export function twimlAviso(mensaje:string):string{
 const voz='<Say language="es-MX" voice="'+VOZ_TWILIO+'">'+xmlTexto(mensaje)+'</Say>';
 return '<?xml version="1.0" encoding="UTF-8"?><Response><Pause length="1"/>'+voz+
  '<Pause length="1"/><Say language="es-MX" voice="'+VOZ_TWILIO+'">Repito.</Say>'+voz+'<Hangup/></Response>';
}

const twilio=()=>({sid:env("TWILIO_ACCOUNT_SID"),token:env("TWILIO_AUTH_TOKEN"),from:env("TWILIO_VOICE_FROM")});
const twilioListo=()=>{const c=twilio();
 return /^AC[0-9a-f]{32}$/i.test(c.sid)&&c.token.length>=20&&/^\+[1-9]\d{7,14}$/.test(c.from);};

async function llamar(numero:string,mensaje:string):Promise<{sid?:string,error?:string}>{
 const c=twilio();
 const body=new URLSearchParams({To:numero,From:c.from,Twiml:twimlAviso(mensaje),Timeout:"30"});
 try{
  const r=await fetch("https://api.twilio.com/2010-04-01/Accounts/"+c.sid+"/Calls.json",{
   method:"POST",
   headers:{"Authorization":"Basic "+btoa(c.sid+":"+c.token),"Content-Type":"application/x-www-form-urlencoded"},
   body,
  });
  const d=await r.json().catch(()=>({}));
  if(!r.ok)return {error:"Twilio "+(d?.code||r.status)+": "+String(d?.message||"error").slice(0,200)};
  return {sid:String(d?.sid||"")};
 }catch(e){return {error:"Red: "+String((e as Error)?.message||e).slice(0,200)};}
}

Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response(null,{headers:cors});
 if(req.method!=="POST")return json({ok:false,error:"Método no permitido."},405);
 const admin=createClient(env("SUPABASE_URL"),env("SUPABASE_SERVICE_ROLE_KEY"),{auth:{persistSession:false}});
 const secreto=req.headers.get("x-automation-secret")||"";

 // Modo prueba (Sistema Admin desde la plataforma).
 if(!secreto){
  const jwt=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");
  const {data:u}=await admin.auth.getUser(jwt);
  if(!u?.user)return json({ok:false,error:"Inicia sesión."},401);
  if(!twilioListo())return json({ok:false,error:"Faltan los secretos de Twilio Voice en Supabase."},503);
  const {data,error}=await admin.rpc("corte_llamadas_prueba",{p_usuario:u.user.id});
  if(error)return json({ok:false,error:error.message},400);
  const r=await llamar(data.numero,data.mensaje);
  if(r.error)return json({ok:false,error:r.error},502);
  return json({ok:true,mensaje:"Llamada de prueba enviada a tu teléfono terminado en "+String(data.numero).slice(-4)+"."});
 }

 // Modo cron.
 const {data,error}=await admin.rpc("corte_llamadas_preparar",{p_secret:secreto});
 if(error)return json({ok:false,error:"No autorizado."},401);
 if(!data?.habilitado)return json({ok:true,habilitado:false,enviadas:0});
 if(!twilioListo())return json({ok:false,error:"Twilio Voice no configurado."},503);
 let enviadas=0,fallidas=0;
 for(const l of (data.llamadas||[]) as {id:string,numero:string,mensaje:string}[]){
  const r=await llamar(l.numero,l.mensaje);
  r.error?fallidas++:enviadas++;
  await admin.rpc("corte_llamadas_resultado",{p_secret:secreto,p_id:l.id,p_sid:r.sid||null,p_error:r.error||null});
  await new Promise(ok=>setTimeout(ok,1200));
 }
 return json({ok:true,habilitado:true,enviadas,fallidas});
});
