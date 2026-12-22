import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.0";
// Voz natural del Asistente Residencial IA generada en el servidor (misma voz en todos los celulares).
// Solo usuarios aprobados; límite por hora; el texto no se guarda.
const H={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info","Access-Control-Allow-Methods":"POST,OPTIONS"};
const json=(v:unknown,status=200)=>new Response(JSON.stringify(v),{status,headers:{...H,"Content-Type":"application/json"}});
const VOCES=new Set(["coral","nova","shimmer","sage","alloy","ash","ballad","echo","onyx","verse","fable"]);
const LIMITE_HORA=80;

// Quita emojis y símbolos que la voz leería mal; deja signos de puntuación.
export function limpiarTexto(t:string):string{
 return String(t||"")
  .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}\u{2190}-\u{21FF}\u{2B00}-\u{2BFF}]/gu," ")
  .replace(/[«»•·]/g," ").replace(/\$\s?([\d,]+)\.00\b/g,"$1 pesos").replace(/\$\s?([\d,]+)\.(\d{2})\b/g,"$1 pesos con $2 centavos")
  .replace(/\s+/g," ").trim().slice(0,700);
}

Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response(null,{headers:H});
 if(req.method!=="POST")return json({error:"Método no permitido."},405);
 try{
  const jwt=(req.headers.get("Authorization")||"").match(/^Bearer (.+)$/i)?.[1];
  if(!jwt)return json({error:"Inicia sesión."},401);
  const url=Deno.env.get("SUPABASE_URL")!,anon=Deno.env.get("SUPABASE_ANON_KEY")!,secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const db=createClient(url,anon,{global:{headers:{Authorization:"Bearer "+jwt}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data:u,error:ue}=await db.auth.getUser(jwt);
  if(ue||!u?.user)return json({error:"La sesión ya no es válida."},401);
  const {data:p}=await db.from("profiles").select("id,rol,activo,estado_registro").eq("id",u.user.id).single();
  if(!p||p.activo!==true||(p.estado_registro&&p.estado_registro!=="aprobado")||!["owner","admin","residente"].includes(p.rol))
   return json({error:"La cuenta no está autorizada."},403);

  const key=Deno.env.get("OPENAI_API_KEY");
  if(!key)return json({error:"Voz natural no configurada.",fallback:true},503);

  const body=await req.json().catch(()=>({}));
  const texto=limpiarTexto(body?.text);
  if(texto.length<2)return json({error:"Texto vacío."},400);

  const admin=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:permitido,error:le}=await admin.rpc("ia_voz_registrar",{p_usuario:u.user.id,p_caracteres:texto.length,p_limite:LIMITE_HORA});
  if(le)return json({error:"No se pudo verificar el límite de voz.",fallback:true},500);
  if(permitido!==true)return json({error:"Límite de voz por hora alcanzado.",fallback:true},429);
  const vozPedida=String(body?.voice||"").toLowerCase();
  // Residentes: voz Coral fija para todos. Sistema Admin y Administración pueden elegir.
  const voz=p.rol==="residente"?"coral":VOCES.has(vozPedida)?vozPedida:(VOCES.has(Deno.env.get("IA_VOZ")||"")?Deno.env.get("IA_VOZ")!:"coral");
  const r=await fetch("https://api.openai.com/v1/audio/speech",{method:"POST",
   headers:{"Authorization":"Bearer "+key,"Content-Type":"application/json"},
   body:JSON.stringify({model:Deno.env.get("IA_VOZ_MODELO")||"gpt-4o-mini-tts",voice:voz,input:texto,response_format:"mp3",
    instructions:"Habla en español de México con acento mexicano neutro, tono cálido, amable y natural. Habla con ritmo ágil y fluido, como en una conversación cotidiana, sin arrastrar las palabras ni hacer pausas largas. Lee las cantidades de dinero en pesos mexicanos y las fechas de forma natural."}),
   signal:AbortSignal.timeout(20000)});
  if(!r.ok){console.error("TTS:",r.status);return json({error:"No se pudo generar la voz.",fallback:true},502);}
  return new Response(r.body,{headers:{...H,"Content-Type":"application/octet-stream","Cache-Control":"no-store"}});
 }catch(e){console.error("ia-voz:",String((e as Error)?.message||e).slice(0,120));return json({error:"Error al generar la voz.",fallback:true},500);}
});
