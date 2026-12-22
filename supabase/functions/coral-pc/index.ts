import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.0";
import { atenderPc } from "./core.ts";
// Puente opcional con la PC. Se autentica con su propio token (verify_jwt=false).
const json=(v:unknown,status=200)=>new Response(JSON.stringify(v),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
Deno.serve(async(req)=>{
 if(req.method!=="POST")return json({error:"Método no permitido."},405);
 try{
  const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false,autoRefreshToken:false}});
  const r=await atenderPc(db,(req.headers.get("x-coral-token")||"").slice(0,200),await req.json().catch(()=>({})));
  return json(r.body,r.status);
 }catch(e){console.error("coral-pc:",String((e as Error)?.message||e).slice(0,160));return json({error:"Error del servidor."},500);}
});
