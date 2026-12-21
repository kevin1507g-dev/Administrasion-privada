// Prueba manual de Twilio WhatsApp (Sandbox o remitente aprobado) a celular verificado de Sistema Admin.
// En producción, WhatsApp solo acepta texto libre dentro de la ventana de 24 h:
// Sistema Admin escribe primero al número de la privada desde su WhatsApp.
// No recibe mensajes, no envía campañas, no avisa a residentes ni abre accesos.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const cors={
 "Access-Control-Allow-Origin":"*",
 "Access-Control-Allow-Methods":"POST, OPTIONS",
 "Access-Control-Allow-Headers":"authorization, apikey, x-client-info, content-type"
};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{
 status,headers:{...cors,"Content-Type":"application/json; charset=utf-8"}
});
const sid=()=>Deno.env.get("TWILIO_ACCOUNT_SID")||"";
const token=()=>Deno.env.get("TWILIO_AUTH_TOKEN")||"";
const sender=()=>Deno.env.get("TWILIO_WHATSAPP_FROM")||"";
const mode=()=>(Deno.env.get("TWILIO_WHATSAPP_MODE")||"").trim().toLowerCase();
const modoValido=()=>mode()==="sandbox"||mode()==="produccion";
function readiness(){
 const account=/^AC[0-9a-f]{32}$/i.test(sid());
 const auth=token().length>=20;
 const from=/^whatsapp:\+[1-9]\d{7,14}$/.test(sender());
 const valido=modoValido();
 return {TWILIO_ACCOUNT_SID:account,TWILIO_AUTH_TOKEN:auth,
  TWILIO_WHATSAPP_FROM:from,TWILIO_WHATSAPP_MODE:valido,
  configurado:account&&auth&&from&&valido};
}
async function enviarTwilio(to:string){
 // WhatsApp identifica los celulares de México como +521 + 10 dígitos
 // (así llegan los mensajes entrantes); enviar a +52 sin el 1 queda sin entregar.
 const destino=/^\+52\d{10}$/.test(to)?"+521"+to.slice(3):to;
 const params=new URLSearchParams({
  To:"whatsapp:"+destino,From:sender(),
  Body:"Privada Valle de los Beteles: esta es una prueba manual del canal WhatsApp de Administración Residencial. No autoriza accesos ni abre el portón."
 });
 const response=await fetch("https://api.twilio.com/2010-04-01/Accounts/"+sid()+"/Messages.json",{
  method:"POST",
  headers:{"Authorization":"Basic "+btoa(sid()+":"+token()),
   "Content-Type":"application/x-www-form-urlencoded"},
  body:params.toString(),signal:AbortSignal.timeout(18000)
 });
 const data=await response.json().catch(()=>({}));
 const code=Number(data.code)||null;
 // Solo código y motivo de Twilio; nunca el número del destinatario.
 const detalle=String(data.message||"").replace(/\+?\d{8,15}/g,"•••").slice(0,200);
 if(!response.ok)console.error("Twilio WhatsApp rechazó la prueba",response.status,code,detalle);
 return {ok:response.ok,sid:String(data.sid||""),status:String(data.status||""),code,detalle};
}
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json({error:"Método no permitido."},405);
 try{
  const bearer=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/,"").trim();
  if(!bearer||bearer.length>8192)return json({error:"Inicia sesión."},401);
  const url=Deno.env.get("SUPABASE_URL")||"";
  const anon=Deno.env.get("SUPABASE_ANON_KEY")||"";
  const service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
  if(!url||!anon||!service)return json({error:"Servicio interno no disponible."},503);
  const auth=createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:session,error:sessionError}=await auth.auth.getUser(bearer);
  if(sessionError||!session?.user)return json({error:"Sesión inválida."},401);
  const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:owner,error:ownerError}=await admin.from("profiles")
   .select("id,rol,activo,estado_registro").eq("id",session.user.id).maybeSingle();
  if(ownerError||!owner||owner.rol!=="owner"||owner.activo!==true||
     owner.estado_registro!=="aprobado")return json({error:"Solo Sistema Admin puede probar WhatsApp."},403);
  const body=await req.json().catch(()=>({}));
  const accion=String(body?.accion||"");
  if(accion==="estado"){
   const ready=readiness();
   return json({ok:true,configurado:ready.configurado,
    requisitos:{TWILIO_ACCOUNT_SID:ready.TWILIO_ACCOUNT_SID,
     TWILIO_AUTH_TOKEN:ready.TWILIO_AUTH_TOKEN,
     TWILIO_WHATSAPP_FROM:ready.TWILIO_WHATSAPP_FROM,
     TWILIO_WHATSAPP_MODE:ready.TWILIO_WHATSAPP_MODE},
    modo:modoValido()?mode():null,
    remitente_ultimos4:/^whatsapp:\+\d+$/.test(sender())?sender().slice(-4):null,
    solo_prueba_manual:true,sin_aperturas:true});
  }
  if(accion!=="enviar")return json({error:"Acción desconocida."},400);
  if(body?.confirmacion!==true||body?.sandbox_unido!==true){
   return json({error:"Confirma la prueba y que escribiste primero al número de WhatsApp (o te uniste al Sandbox)."},400);
  }
  if(!readiness().configurado){
   return json({error:"Falta configurar Twilio WhatsApp en los secretos de Supabase."},503);
  }
  // El destinatario siempre proviene del directorio privado; el navegador
  // no puede enviar números To, cambiar mensajes ni iniciar envíos a terceros.
  const {data:contact,error:prepareError}=await admin.rpc("interfon_whatsapp_prueba_preparar",{
   p_usuario:owner.id
  });
  if(prepareError||!contact?.numero){
   return json({error:prepareError?.message||"No se encontró teléfono verificado."},400);
  }
  const result=await enviarTwilio(contact.numero);
  if(!result.ok||!/^SM[0-9a-f]{32}$/i.test(result.sid)){
   return json({error:mode()==="produccion"
     ?"Twilio rechazó el mensaje de prueba. Escribe primero «Hola» desde tu WhatsApp al número de la privada (abre la ventana de 24 horas) y vuelve a intentar."
     :"Twilio rechazó el mensaje de prueba. Comprueba que tu teléfono se unió al Sandbox y que exista una sesión de 24 horas.",
     codigo_twilio:result.code,detalle_twilio:result.detalle||null},502);
  }
  return json({ok:true,solicitado:true,ultimos4:contact.ultimos4,
   estado_twilio:result.status||"accepted",
   mensaje:"Twilio recibió la solicitud. La entrega en WhatsApp aún no está confirmada.",
   sin_aperturas:true});
 }catch(_){
  return json({error:"No se pudo completar la prueba de WhatsApp."},500);
 }
});
