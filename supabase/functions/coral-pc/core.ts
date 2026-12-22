// deno-lint-ignore-file no-explicit-any
const hex=(b:any)=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,"0")).join("");
const sha=async(s:string)=>hex(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s)));
async function ok(p:any):Promise<any>{const r=await p;if(r.error)throw Error(r.error.message);return r.data;}
const RIESGOS=["safe","sensitive","critical"];
function limpiar(h:any){
 return (Array.isArray(h)?h:[]).filter(t=>/^[a-z_]{2,40}$/.test(t?.name||"")&&RIESGOS.includes(t.risk)).slice(0,40)
  .map(t=>({name:t.name,description:String(t.description||"").slice(0,500),parameters:t.parameters&&typeof t.parameters==="object"?t.parameters:{type:"object",properties:{}},risk:t.risk}));
}
export async function atenderPc(db:any,token:string,b:any,esperaMs=20000):Promise<{status:number,body:any}>{
 const ahora=()=>new Date().toISOString();
 if(b.kind==="vincular"){
  const codigo=String(b.codigo||"").toUpperCase().replace(/[^A-Z0-9]/g,"");
  if(codigo.length!==10)return {status:400,body:{error:"Código no válido."}};
  const nuevo=hex(crypto.getRandomValues(new Uint8Array(32)));
  const d=await ok(db.from("coral_pc").update({token_hash:await sha(nuevo),codigo_hash:null,codigo_vence_at:null,nombre:String(b.nombre||"PC").slice(0,60),herramientas:limpiar(b.herramientas),visto_at:ahora()})
   .eq("codigo_hash",await sha(codigo)).gt("codigo_vence_at",ahora()).select("usuario_id"));
  return d?.length?{status:200,body:{token:nuevo}}:{status:403,body:{error:"El código no es correcto o ya venció."}};
 }
 if(token.length!==64)return {status:401,body:{error:"PC no vinculada."}};
 const hash=await sha(token);
 const visto=async(extra:any={})=>(await ok(db.from("coral_pc").update({visto_at:ahora(),...extra}).eq("token_hash",hash).select("usuario_id")))?.[0]?.usuario_id;
 const extra:any={};
 if(b.estado&&typeof b.estado==="object"&&JSON.stringify(b.estado).length<8000)extra.estado=b.estado;
 if(b.herramientas)extra.herramientas=limpiar(b.herramientas);
 const uid=await visto(extra);
 if(!uid)return {status:401,body:{error:"PC no vinculada."}};
 if(b.kind==="resultado"){
  await ok(db.from("coral_ordenes").update({estado:b.ok===true?"hecha":"error",resultado:String(b.resultado??"").slice(0,20000),terminada_at:ahora()})
   .eq("id",String(b.id)).eq("usuario_id",uid).eq("estado","en_curso"));
  return {status:200,body:{ok:true}};
 }
 if(b.kind!=="esperar")return {status:400,body:{error:"Solicitud no válida."}};
 const fin=Date.now()+esperaMs;
 do{
  const o=(await ok(db.from("coral_ordenes").select("id").eq("usuario_id",uid).eq("estado","pendiente").gt("vence_at",ahora()).order("creada_at").limit(1)))?.[0];
  if(o){
   const t=(await ok(db.from("coral_ordenes").update({estado:"en_curso"}).eq("id",o.id).eq("estado","pendiente").select("id,herramienta,argumentos,aprobada")))?.[0];
   if(t)return {status:200,body:{orden:t}};
  }
  await new Promise(r=>setTimeout(r,Math.min(1500,esperaMs)));
 }while(Date.now()<fin);
 return {status:200,body:{orden:null}};
}
