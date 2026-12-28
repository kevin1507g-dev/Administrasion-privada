// Prueba de integración de la función escanear-comprobante (index.ts) sin red: un loader cambia el
// import de supabase-js por un cliente simulado y fetch simula a OpenAI. Cubre sesión, carpetas ajenas,
// reintentos sin volver a pagar la IA, análisis por la administración, diagnóstico, límites y registros.
import assert from "node:assert/strict";
import {register} from "node:module";
import test from "node:test";

const LOADER=`export async function resolve(spec,ctx,next){
 if(spec.startsWith("https://esm.sh/@supabase/supabase-js"))
  return {url:"data:text/javascript,"+encodeURIComponent("export const createClient=()=>globalThis.__db;"),shortCircuit:true};
 return next(spec,ctx);}`;
register("data:text/javascript,"+encodeURIComponent(LOADER));

test("escanear-comprobante: flujo completo con cliente y OpenAI simulados",async()=>{
 const env={SUPABASE_URL:"http://x",SUPABASE_SERVICE_ROLE_KEY:"k",OPENAI_API_KEY:"sk-prueba"};
 globalThis.Deno={env:{get:k=>env[k]},serve:h=>{globalThis.__handler=h;}};
 const U1="aaaaaaaa-0000-0000-0000-000000000001", U2="aaaaaaaa-0000-0000-0000-000000000002", ADM="bbbbbbbb-0000-0000-0000-000000000001";
 const CLABE="072180001234567897";
 const T={profiles:[{id:U1,rol:"residente",activo:true,estado_registro:"aprobado",casa_id:"c1"},{id:U2,rol:"residente",activo:true,estado_registro:"aprobado",casa_id:"c2"},
   {id:ADM,rol:"admin",activo:true,estado_registro:"aprobado",casa_id:null}],
  metodos_pago:[{id:7,nombre:"Banorte",banco:"Banorte",beneficiario:"ADMINISTRACION PRIVADA",numero_cuenta:CLABE,terminaciones:["7897"],activo:true}],
  casas:[{id:"c1",numero:"12"},{id:"c2",numero:"7"}], comprobantes_transferencia:[], reportes_pago:[{id:"11111111-0000-0000-0000-00000000000r",casa_id:"c1",residente_id:U1,comprobante_path:`comprobantes/${U1}/22222222-0000-0000-0000-000000000002.pdf`}]};
 const llamadas={rpc:[],openai:0,limite:0};
 function q(tabla){const f=[];let upd=null;const api={
  select(){return api},limit(){return api},in(c,v){f.push(r=>v.includes(r[c]));return api},eq(c,v){f.push(r=>r[c]===v);return api},is(c,v){f.push(r=>(r[c]??null)===v);return api},
  update(o){upd=o;return api},
  then(ok,mal){try{const rows=T[tabla].filter(r=>f.every(g=>g(r)));if(upd)rows.forEach(r=>Object.assign(r,upd));ok({data:rows,error:null});}catch(e){mal(e)}},
  async maybeSingle(){const rows=T[tabla].filter(r=>f.every(g=>g(r)));return {data:rows[0]??null,error:null}},
  async single(){const rows=T[tabla].filter(r=>f.every(g=>g(r)));return rows.length===1?{data:rows[0],error:null}:{data:null,error:{message:"0 filas"}}}};return api;}
 const PNG=Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201c3d5d1b60000000049454e44ae426082","hex");
 globalThis.__db={
  auth:{getUser:async jwt=>({data:{user:{"t-u1":{id:U1},"t-u2":{id:U2},"t-adm":{id:ADM}}[jwt]||null},error:null})},
  from:q,
  rpc:async(n,a)=>{llamadas.rpc.push(n);
   if(n==="comprobante_diagnostico_ok")return {data:a.p_secret==="secreto-de-prueba-0123456789abcdef",error:null};
   if(n==="comprobante_permitir_escaneo"){llamadas.limite++;return {data:llamadas.limite<=50,error:null};}
   if(n==="comprobante_registrar"){const id="e"+(T.comprobantes_transferencia.length+1);
    T.comprobantes_transferencia.push({...a.p,id,duplicado_de:null,vigente:true});llamadas.ultimo=a.p;
    return {data:{id,decision:a.p.decision,riesgo:a.p.riesgo,duplicado:false,hallazgos:a.p.hallazgos},error:null};}
   return {data:null,error:{message:"rpc desconocida"}};},
  storage:{from:()=>({download:async p=>p.includes("/33333333-")?{data:null,error:{message:"not found"}}
    :{data:new Blob([p.endsWith(".pdf")?Buffer.from("%PDF-1.7\n3 0 obj << /Producer (iLovePDF) >> endobj\n%%EOF\n"):PNG],{type:"application/octet-stream"}),error:null}})}
 };
 const RESP={es_comprobante:true,tipo_operacion:"spei",estado_operacion:"liquidada",monto:1100,moneda:"MXN",fecha_hora:new Date(Date.now()-86400000-6*3600000).toISOString().slice(0,19),
  banco_emisor:"BBVA",banco_receptor:"Banorte",cuenta_destino_clabe:CLABE,cuenta_destino_terminacion:null,nombre_beneficiario:"ADMINISTRACION PRIVADA",
  clave_rastreo:"MBAN01002612270012345678",numero_referencia:"1227",folio_operacion:null,concepto:"casa 12",campos_dudosos:[],senales_alteracion:[],confianza:0.95};
 globalThis.fetch=async(url,init)=>{llamadas.openai++;const b=JSON.parse(init.body);llamadas.parte=b.messages[1].content[1];
  return {ok:true,status:200,json:async()=>({model:"gpt-4.1-2025-04-14",usage:{total_tokens:2800},choices:[{finish_reason:"stop",message:{content:JSON.stringify(RESP)}}]})};};
 const logs=[];const ol=console.log, oe=console.error;console.log=(...a)=>logs.push(a.join(" "));console.error=(...a)=>logs.push(a.join(" "));
 await import("../supabase/functions/escanear-comprobante/index.ts");
 const llamar=async(body,{jwt,headers={}}={})=>{const r=await __handler(new Request("http://x/escanear-comprobante",{method:"POST",
  headers:{"Content-Type":"application/json",...(jwt?{Authorization:"Bearer "+jwt}:{}),...headers},body:JSON.stringify(body)}));return [r.status,await r.json()];};
 const ruta=(u,n,ext="png")=>`comprobantes/${u}/${n}-0000-0000-0000-000000000001.${ext}`;
 const ok=(c,m)=>assert.ok(c,m);
 let [s,j]=await llamar({path:ruta(U1,"44444444")});ok(s===401,"sin sesión → 401");
 [s,j]=await llamar({path:ruta(U2,"44444444")},{jwt:"t-u1"});ok(s===400&&llamadas.openai===0,"carpeta ajena → 400, sin llamar a la IA");
 [s,j]=await llamar({path:"comprobantes/../x.png"},{jwt:"t-u1"});ok(s===400,"ruta inválida → 400");
 [s,j]=await llamar({path:ruta(U1,"44444444")},{jwt:"t-u1"});
 ok(s===200&&j.ok&&j.decision==="auto"&&j.riesgo==="bajo"&&j.metodo_pago_id===7,"comprobante válido → auto ("+j.decision+"/"+j.riesgo+")");
 ok(j.formulario.folio==="MBAN01002612270012345678"&&j.formulario.terminacion==="7897"&&j.formulario.monto===1100,"formulario para la app");
 ok(!("cuenta_destino_clabe" in j.datos),"la respuesta al residente no trae la CLABE completa");
 ok(llamadas.parte.type==="image_url"&&llamadas.parte.image_url.url.startsWith("data:image/png;base64,"),"imagen enviada como data URL (tipo por firma, no por Storage)");
 ok(!j.hallazgos.some(x=>x.codigo==="archivo_extension"),"sin falso 'extensión no corresponde' (Storage dio octet-stream)");
 const p=llamadas.ultimo;
 ok(p.subido_por===U1&&p.casa_id==="c1"&&p.reporte_id===null&&/^[0-9a-f]{64}$/.test(p.archivo_sha256)&&p.archivo_tipo==="image/png"&&p.modelo==="gpt-4.1-2025-04-14","payload de comprobante_registrar");
 ok(p.cuenta_destino_clabe===CLABE&&p.clave_rastreo==="MBAN01002612270012345678"&&p.fecha_operacion&&p.fecha_hora.endsWith("Z"),"datos normalizados al registrar");
 const n=llamadas.openai;
 [s,j]=await llamar({path:ruta(U1,"44444444")},{jwt:"t-u1"});ok(s===200&&j.ya_analizado&&llamadas.openai===n,"reintento: devuelve el análisis guardado sin pagar la IA");
 [s,j]=await llamar({path:ruta(U1,"55555555","pdf")},{jwt:"t-adm"});ok(s===400,"la administración no analiza rutas sueltas (solo reporte_id)");
 [s,j]=await llamar({reporte_id:"11111111-0000-0000-0000-00000000000r"},{jwt:"t-adm"});ok(s===400,"reporte_id inválido → 400");
 T.reportes_pago[0].id="11111111-0000-0000-0000-000000000001";
 [s,j]=await llamar({reporte_id:"11111111-0000-0000-0000-000000000001"},{jwt:"t-u1"});ok(s===400,"residente no puede usar reporte_id");
 [s,j]=await llamar({reporte_id:"11111111-0000-0000-0000-000000000001"},{jwt:"t-adm"});
 ok(s===200&&j.decision==="revisar"&&j.hallazgos.some(x=>x.codigo==="pdf_editor"),"admin analiza un reporte: PDF de iLovePDF → revisar");
 ok(llamadas.ultimo.reporte_id==="11111111-0000-0000-0000-000000000001"&&llamadas.ultimo.subido_por===U1&&llamadas.ultimo.casa_id==="c1","queda ligado al reporte y a quien lo subió");
 ok(llamadas.parte.type==="file","PDF enviado como archivo");
 [s,j]=await llamar({reporte_id:"11111111-0000-0000-0000-000000000001"},{jwt:"t-adm"});ok(s===200&&j.ya_analizado,"segundo análisis del mismo reporte: el guardado");
 [s,j]=await llamar({path:ruta(U1,"33333333")},{jwt:"t-u1"});ok(s===404,"archivo que no existe → 404");
 // Probar el lector (Administración): analiza y no guarda nada.
 const B64=PNG.toString("base64"), CLABE_PRUEBA="032180000118359719";
 let oa=llamadas.openai, guardados=T.comprobantes_transferencia.length, registros=llamadas.rpc.filter(x=>x==="comprobante_registrar").length;
 [s,j]=await llamar({prueba:true,archivo_base64:B64,tipo:"image/png"},{jwt:"t-u1"});ok(s===403&&llamadas.openai===oa,"residente no puede usar la prueba");
 [s,j]=await llamar({prueba:true,archivo_base64:B64,tipo:"image/png",cuenta:{clabe:"032180000118359710"}},{jwt:"t-adm"});ok(s===400&&llamadas.openai===oa,"prueba con CLABE inválida → 400 sin llamar a la IA");
 [s,j]=await llamar({prueba:true,archivo_base64:"%%%no-base64",tipo:"image/png"},{jwt:"t-adm"});ok(s===400,"prueba con archivo ilegible → 400");
 T.reportes_pago[0].estado="aprobado";
 [s,j]=await llamar({prueba:true,archivo_base64:B64,tipo:"image/png"},{jwt:"t-adm"});
 ok(s===200&&j.prueba&&j.decision==="rechazar"&&j.riesgo==="alto"&&j.hallazgos.some(x=>x.codigo==="duplicado"&&/casa 12/.test(x.mensaje)),"prueba: comprobante ya usado en un pago → se rechazaría");
 ok(j.comparado_con==="registradas"&&j.cuentas===1&&j.metodo_pago_id===7&&j.extraccion.cuenta_destino_clabe===CLABE,"prueba: compara con las cuentas registradas y muestra la CLABE completa");
 T.reportes_pago[0].estado="rechazado";
 [s,j]=await llamar({prueba:true,archivo_base64:B64,tipo:"image/png"},{jwt:"t-adm"});
 ok(s===200&&j.decision==="revisar"&&j.hallazgos.some(x=>x.codigo==="ya_subido")&&!j.hallazgos.some(x=>x.codigo==="duplicado"),"prueba: subido pero no usado → revisión");
 const copia=T.comprobantes_transferencia.splice(0);
 [s,j]=await llamar({prueba:true,archivo_base64:B64,tipo:"image/png"},{jwt:"t-adm"});ok(s===200&&j.decision==="auto"&&j.riesgo==="bajo","prueba: comprobante nuevo y correcto → se aprobaría solo");
 [s,j]=await llamar({prueba:true,archivo_base64:B64,tipo:"image/png",cuenta:{clabe:CLABE_PRUEBA,beneficiario:"Otra Persona"}},{jwt:"t-adm"});
 ok(s===200&&j.comparado_con==="cuenta_prueba"&&j.cuentas===1&&j.decision==="revisar"&&j.hallazgos.some(x=>x.nivel==="error"),"prueba con otra cuenta: la cuenta destino no coincide → revisión");
 [s,j]=await llamar({prueba:true,archivo_base64:B64,tipo:"image/png",cuenta:{clabe:CLABE}},{jwt:"t-adm"});
 ok(s===200&&j.metodo_pago_id===0&&j.decision==="auto","prueba con la misma CLABE como cuenta de prueba → coincide");
 T.comprobantes_transferencia.push(...copia);
 ok(T.comprobantes_transferencia.length===guardados&&llamadas.rpc.filter(x=>x==="comprobante_registrar").length===registros,"la prueba no guardó nada");
 // Diagnóstico.
 [s,j]=await llamar({archivo_base64:PNG.toString("base64"),tipo:"image/png"},{headers:{"x-diagnostico-secret":"malo"}});ok(s===401,"diagnóstico con secreto malo → 401");
 const antes=T.comprobantes_transferencia.length;
 [s,j]=await llamar({archivo_base64:PNG.toString("base64"),tipo:"image/png"},{headers:{"x-diagnostico-secret":"secreto-de-prueba-0123456789abcdef"}});
 ok(s===200&&j.diagnostico&&j.decision==="auto"&&T.comprobantes_transferencia.length===antes,"diagnóstico: analiza sin guardar");
 // Sin clave de OpenAI: no se gasta el límite.
 env.OPENAI_API_KEY="";const lim=llamadas.limite;
 [s,j]=await llamar({path:ruta(U1,"66666666")},{jwt:"t-u1"});ok(s===503&&llamadas.limite===lim,"sin OPENAI_API_KEY → 503 sin gastar el límite");
 env.OPENAI_API_KEY="sk-prueba";
 // Error de la IA → respaldo.
 globalThis.fetch=async()=>({ok:false,status:500,json:async()=>({error:{message:"server error"}})});
 [s,j]=await llamar({path:ruta(U1,"77777777")},{jwt:"t-u1"});ok(s===502&&j.respaldo===true,"falla de la IA → 502 con respaldo");
 // Registros sin datos personales.
 ok(logs.every(l=>!/MBAN|ADMINISTRACION|0721800|comprobantes\//.test(l)),"los registros no traen datos personales ("+logs.length+" líneas)");
 console.log=ol;console.error=oe;
});
