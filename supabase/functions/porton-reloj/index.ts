// Control Digital desde Apple Watch / Atajos de iPhone (solo Sistema Admin).
// El atajo manda su enlace secreto en el encabezado Authorization y la acción en el cuerpo.
// La orden se ejecuta en la base con las mismas reglas que el botón de la app (reloj_ejecutar).
// Responde texto corto para mostrarlo en el reloj.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const texto=(t:string,status=200)=>new Response(t,{status,headers:{"Content-Type":"text/plain; charset=utf-8","Cache-Control":"no-store"}});
// Nombres que se escriben en el atajo -> acción interna.
export const ACCIONES:Record<string,{a:string,nombre:string}>={
 porton:{a:"porton",nombre:"Portón"},
 "1hoja":{a:"porton",nombre:"Portón"},
 "2hojas":{a:"porton_2hojas",nombre:"Portón, 2 hojas"},
 dos_hojas:{a:"porton_2hojas",nombre:"Portón, 2 hojas"},
 peatonal:{a:"peatonal",nombre:"Puerta peatonal"},
 basura:{a:"basura_iniciar",nombre:"Camión de basura"},
 basura_detener:{a:"basura_detener",nombre:"Camión de basura"},
 paqueteria:{a:"paqueteria_iniciar",nombre:"Paquetería"},
 paqueteria_detener:{a:"paqueteria_detener",nombre:"Paquetería"},
 estado:{a:"estado",nombre:"Estado"},
};
export function leerAccion(v:unknown){
 return String(v??"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim().replace(/\s+/g,"_");
}
// El enlace se busca en los encabezados (Authorization primero) y, si el atajo lo puso en el cuerpo JSON
// (como nombre o como valor de un campo), también ahí. Nunca en la dirección.
export function buscarToken(auth:string,cuerpo:any):string|null{
 const re=/\bbt_[0-9a-f]{64}\b/;
 const m=auth.match(re);if(m)return m[0];
 if(cuerpo&&typeof cuerpo==="object")for(const [k,v] of Object.entries(cuerpo)){
  const x=String(k).match(re)||String(v??"").match(re);if(x)return x[0];
 }
 return null;
}
const hora=(iso:string)=>{try{return new Intl.DateTimeFormat("es-MX",{timeZone:"America/Mexico_City",hour:"numeric",minute:"2-digit"}).format(new Date(iso));}catch{return "";}};
const dormir=(ms:number)=>new Promise(r=>setTimeout(r,ms));

Deno.serve(async(req)=>{
 if(req.method!=="POST")return texto("Usa POST.",405);
 let cuerpo:any={};
 try{const t=await req.text();cuerpo=t?JSON.parse(t):{};}catch{cuerpo={};}
 // Primero Authorization; si el encabezado tiene otro nombre («autorizacion»…), se busca en todos.
 const token=buscarToken([req.headers.get("Authorization")||"",...[...req.headers.values()]].join(" "),cuerpo);
 if(!token)return texto("❌ Atajo sin enlace válido. Pega en Encabezados: nombre Authorization, valor Bearer bt_… (lo generas en la app: Control digital, Apple Watch).",401);
 const clave=leerAccion(cuerpo?.accion??new URL(req.url).searchParams.get("accion")??"porton");
 const acc=ACCIONES[clave];
 if(!acc)return texto("❌ Acción desconocida. Usa: porton, 2hojas, peatonal, basura, paqueteria o estado.",400);
 const db=createClient(Deno.env.get("SUPABASE_URL")||"",Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"",{auth:{persistSession:false,autoRefreshToken:false}});
 const run=async(a:string,orden?:string)=>{
  const {data,error}=await db.rpc("reloj_ejecutar",{p_token:token,p_accion:a,p_orden:orden??null});
  if(error){console.error("porton-reloj:",error.message.slice(0,160));return {ok:false,mensaje:"No pude conectar con el sistema. Intenta de nuevo."};}
  return data as any;
 };
 try{
  const r=await run(acc.a);
  if(!r?.ok)return texto("❌ "+(r?.mensaje||"No se pudo."),r?.mensaje?.includes("atajo ya no es válido")?401:200);
  if(acc.a==="estado"){
   const c=r.control||{},b=r.basura||{},p=r.paqueteria||{};
   let t=(c.allowed?"✅ ":"⚠️ ")+(c.reason||"");
   if(b.active)t+="\n🚛 Basura activa hasta "+hora(b.until)+".";
   if(p.active)t+="\n📦 Paquetería activa hasta "+hora(p.until)+".";
   return texto(t);
  }
  if(r.ventana){
   const inicio=acc.a.endsWith("_iniciar");
   return texto(inicio?"✅ "+acc.nombre+" activo"+(r.ventana.until?" hasta "+hora(r.ventana.until):"")+".":"⏹️ "+acc.nombre+" detenido.");
  }
  // Puerta: espera la confirmación del ESP32 (hasta ~9 s).
  for(let i=0;i<12;i++){
   await dormir(750);
   const s=await run("confirmar",r.orden);
   const e=s?.estado;
   if(e==="pulse_confirmed")return texto("✅ "+acc.nombre+": el equipo confirmó la apertura.");
   if(e==="expired"||e==="cancelled"||e==="unconfirmed")return texto("❌ "+acc.nombre+": el equipo no confirmó. Revisa antes de intentar otra vez.");
  }
  return texto("⏳ "+acc.nombre+": orden enviada, el equipo aún no confirma.");
 }catch(e){
  console.error("porton-reloj:",String((e as Error)?.message||e).slice(0,160));
  return texto("❌ Ocurrió un error. Intenta de nuevo.",500);
 }
});
