import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.0";
import { atender } from "./core.ts";
// Coral en la nube: solo la cuenta de Sistema Admin (owner).
const H={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info","Access-Control-Allow-Methods":"POST,OPTIONS"};
const json=(v:unknown,status=200)=>new Response(JSON.stringify(v),{status,headers:{...H,"Content-Type":"application/json","Cache-Control":"no-store"}});
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response(null,{headers:H});
 if(req.method!=="POST")return json({error:"Método no permitido."},405);
 const jwt=(req.headers.get("Authorization")||"").match(/^Bearer (.+)$/i)?.[1];
 if(!jwt)return json({error:"Inicia sesión."},401);
 const url=Deno.env.get("SUPABASE_URL")!,opt={auth:{persistSession:false,autoRefreshToken:false}};
 const db=createClient(url,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,opt);
 const {data:u,error}=await db.auth.getUser(jwt);
 if(error||!u?.user)return json({error:"La sesión ya no es válida."},401);
 const {data:p}=await db.from("profiles").select("nombre,rol,activo,estado_registro").eq("id",u.user.id).single();
 if(!p||p.rol!=="owner"||p.activo!==true||(p.estado_registro&&p.estado_registro!=="aprobado"))return json({error:"Coral es solo para Sistema Admin."},403);
 const key=Deno.env.get("OPENAI_API_KEY");
 if(!key)return json({error:"Falta configurar la IA."},503);
 try{
  const body=await req.json().catch(()=>({}));
  return json(await atender({db,uid:u.user.id,nombre:p.nombre||"Sistema Admin",key,modelo:Deno.env.get("AI_MODEL")||"gpt-4.1-mini",fetch},body));
 }catch(e){const m=String((e as Error)?.message||e).slice(0,240);console.error("coral-nube:",m);return json({error:m},400);}
});
