// Ejecutar: node --no-warnings --experimental-strip-types --test tests/coral_telefono_avanzada.test.mjs
// Coral por teléfono avanzada: llamadas simuladas y firmadas con el código real de la función,
// el agente real (con OpenAI simulado) y una base de datos en memoria.
import test from "node:test";import assert from "node:assert/strict";import {createHmac} from "node:crypto";
import {readFileSync,writeFileSync,mkdtempSync} from "node:fs";import {tmpdir} from "node:os";import {join} from "node:path";
const raiz=new URL("../supabase/functions/coral-telefono/",import.meta.url);
const TOKEN="x".repeat(32),URLB="https://prueba.supabase.co";
const CASA52="c52",CASA60="c60",ANA="u-ana",BETO="u-beto",ADMIN="u-admin",OWNER="u-owner";

// ===== Base de datos en memoria =====
let T;
function reiniciar(){T={
 casas:[{id:CASA52,numero:"52",activo:true,pagado_hasta:null},{id:CASA60,numero:"60",activo:true}],
 cuotas:[{id:1,casa_id:CASA52,concepto:"Cuota enero",monto:800,vencimiento:"2026-01-31",dias_gracia:1,estado:"pendiente",archivada:false,oculta_por_retiro_integracion:false},
  {id:2,casa_id:CASA60,concepto:"Cuota enero",monto:950,vencimiento:"2026-01-31",dias_gracia:1,estado:"pendiente",archivada:false,oculta_por_retiro_integracion:false}],
 pagos:[],reportes_pago:[{id:"rp1",casa_id:CASA60,monto:950,folio:"F1",fecha_pago:"2026-12-20",estado:"pendiente",created_at:"2026-12-20T10:00:00Z"}],
 controles_residenciales:[{casa_id:CASA52,numero_control:"A-17",estado:"activo"},{casa_id:CASA60,numero_control:"B-02",estado:"activo"}],
 reservaciones:[{id:"rv60",casa_id:CASA60,area:"Portón",fecha:"2099-02-01",hora_inicio:"15:00:00",hora_fin:"18:00:00",estado:"aprobada"}],
 reportes_mantenimiento:[],incidentes:[],paquetes:[],visitas:[],gastos:[],
 avisos_condominio:[{titulo:"Junta",mensaje:"Junta el sábado",prioridad:"media",vence:null,activo:true,created_at:"2026-12-01"}],
 eventos:[],metodos_pago:[{nombre:"Transferencia",banco:"Banco X",beneficiario:"Privada",numero_cuenta:"012345678901234567",instrucciones:"Pon tu casa",activo:true}],
 ia_conocimientos:[{titulo:"Mascotas",pregunta:"¿Puedo tener perro?",respuesta:"Sí, con correa",roles:["owner","admin","residente"],activo:true},
  {titulo:"Procedimiento interno",pregunta:"¿Cómo se cobra?",respuesta:"Interno",roles:["owner","admin"],activo:true}]};}
function tabla(n,leidas){T[n]??=[];let op="select",val,f=[],ord=[],lim,one=false,head=false;
 const q={select(_c,o){head=!!o?.head;return q},insert(v){op="insert";val=v;return q},update(v){op="update";val=v;return q},delete(){op="delete";return q},
  eq:(k,v)=>(f.push(r=>String(r[k])===String(v)),leidas?.push([n,k,v]),q),neq:(k,v)=>(f.push(r=>r[k]!==v),q),gt:(k,v)=>(f.push(r=>r[k]>v),q),gte:(k,v)=>(f.push(r=>r[k]>=v),q),
  lt:(k,v)=>(f.push(r=>r[k]<v),q),lte:(k,v)=>(f.push(r=>r[k]<=v),q),in:(k,v)=>(f.push(r=>v.includes(r[k])),q),is:(k,v)=>(f.push(r=>(r[k]??null)===v),q),
  contains:(k,v)=>(f.push(r=>v.every(x=>(r[k]||[]).includes(x))),q),
  order(k,o){ord.push([k,o?.ascending===false?-1:1]);return q},limit(x){lim=x;return q},range(){return q},single(){one=true;return q},
  then(res,rej){try{
   if(op==="insert"){const r={id:"n"+(T[n].length+1),...val};T[n].push(r);return Promise.resolve({data:null,error:null}).then(res,rej);}
   let rows=T[n].filter(r=>f.every(g=>g(r)));
   if(op==="update")rows.forEach(r=>Object.assign(r,val));
   if(op==="delete")T[n]=T[n].filter(r=>!rows.includes(r));
   for(const [k,s] of ord.reverse())rows=[...rows].sort((a,b)=>(a[k]>b[k]?1:a[k]<b[k]?-1:0)*s);
   rows=rows.slice(0,lim??1000).map(r=>({...r}));
   return Promise.resolve({data:head?null:one?rows[0]??null:rows,count:rows.length,error:null}).then(res,rej);
  }catch(e){return Promise.reject(e).then(res,rej)}}};
 return q;}

// ===== Supabase simulado: servicio, Auth y sesiones de usuario con permisos tipo RLS =====
let llamada,claves,usos,leidas,sesiones,cerradas,generarFalla,confirmar;
const PERFIL={[ANA]:{rol:"residente",casa_id:CASA52,nombre:"Ana"},[BETO]:{rol:"residente",casa_id:CASA52,nombre:"Beto"},[ADMIN]:{rol:"admin",nombre:"Dani"},[OWNER]:{rol:"owner",nombre:"Kevin"}};
function dbUsuario(uid){const p=PERFIL[uid];
 return {from(n){const q=tabla(n);const ins=q.insert;q.insert=v=>{
   // Igual que las políticas reales: el residente solo inserta para SU casa y a su nombre.
   if(p.rol==="residente"&&(v.casa_id!==p.casa_id||(v.creado_por??v.reportado_por)!==uid))return {then:(r)=>r({data:null,error:{message:"new row violates row-level security policy"}})};
   if(n==="gastos"&&p.rol!=="owner")return {then:(r)=>r({data:null,error:{message:"new row violates row-level security policy"}})};
   usos.push(["insert",n,uid,v]);return ins(v);};return q;},
  async rpc(n,a){usos.push(["rpc",n,uid,a]);if(n==="ia_residente_reservar")return {data:{ok:true,id:"rvn",estado:"pendiente",duplicada:false}};
   if(n==="registrar_pago_seguro")return p.rol==="residente"?{error:{message:"Solo administradores activos pueden registrar pagos."}}:{data:{ok:true,ya_registrado:false}};
   if(n==="resolver_reporte_pago")return {data:{ok:true}};return {data:{ok:true}};}};}
globalThis.__cc=(url,key,opt)=>{
 const jwt=opt?.global?.headers?.Authorization?.slice(7);
 if(jwt)return dbUsuario(sesiones.get(jwt));
 if(key==="anon")return {auth:{async verifyOtp({token_hash}){const uid=token_hash.slice(5);const j="jwt-"+uid+"-"+sesiones.size;sesiones.set(j,uid);return {data:{session:{access_token:j},user:{id:uid}},error:null};}}};
 return {from:n=>tabla(n,leidas),
  auth:{admin:{async getUserById(uid){return {data:{user:{id:uid,email:uid+"@correo.test"}},error:null};},
   async generateLink({email}){if(generarFalla)return {data:null,error:{message:"falla"}};return {data:{properties:{hashed_token:"hash-"+email.split("@")[0]}},error:null};},
   async signOut(j){cerradas.push(j);return {error:null};}}},
  async rpc(n,a){usos.push(["rpc-servicio",n,a]);
   if(n==="coral_tel_identificar")return {data:{ok:true,...llamada,contexto:llamada.contexto||{}}};
   if(n==="coral_tel_guardar_contexto"){llamada.contexto=a.p_contexto;return {data:null};}
   if(n==="coral_tel_leer_contexto")return {data:llamada.contexto||{}};
   if(n==="coral_tel_confirmar")return {data:confirmar(a)};
   if(n==="coral_tel_accion_resultado")return {data:null};
   return {data:null};}};};

// ===== OpenAI simulado: guion de respuestas por llamada =====
let guion,pedidos;
globalThis.fetch=async(u,o)=>{assert.match(String(u),/api\.openai\.com/);const b=JSON.parse(o.body);pedidos.push(b);const m=guion.shift();
 return {ok:true,json:async()=>({choices:[{message:typeof m==="function"?m(b):m}]})};};
const llamar=(name,args)=>({content:null,tool_calls:[{id:"t"+Math.random(),type:"function",function:{name,arguments:JSON.stringify(args)}}]});
const decir=t=>({content:t});

let pendientes=[];
globalThis.EdgeRuntime={waitUntil:p=>pendientes.push(p)};
globalThis.Deno={env:{get:k=>({TWILIO_AUTH_TOKEN:TOKEN,SUPABASE_URL:URLB,SUPABASE_SERVICE_ROLE_KEY:"s",SUPABASE_ANON_KEY:"anon",OPENAI_API_KEY:"k"})[k]},serve:h=>{atiende=h;}};
let atiende;
let src=readFileSync(new URL("index.ts",raiz),"utf8");
src=src.replace(/import "jsr:[^\n]*\n/,"").replace(/import \{ createClient \}[^\n]*\n/,"const createClient=(globalThis as any).__cc;\n")
 .replace(/from "\.\/(agente|acciones)\.ts"/g,(_m,n)=>'from "'+new URL(n+".ts",raiz).href+'"');
const f=join(mkdtempSync(join(tmpdir(),"cta-")),"index.ts");writeFileSync(f,src);
await import(f);
const acc=await import(new URL("acciones.ts",raiz).href);

async function paso(p,extra={},query=""){
 const u=URLB+"/functions/v1/coral-telefono?paso="+p+query,pr={From:"+525511110000",CallSid:"CA"+"a".repeat(32),...extra};
 const t=u+Object.keys(pr).sort().map(k=>k+pr[k]).join("");
 const r=await atiende(new Request(u,{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded","X-Twilio-Signature":createHmac("sha1",TOKEN).update(t).digest("base64")},body:new URLSearchParams(pr)}));
 return await r.text();
}
// Pregunta por voz y, si Coral se va a «revisar», sigue la redirección como lo haría Twilio.
async function preguntar(texto){
 let x=await paso("pregunta",{SpeechResult:texto});
 for(let i=0;i<6&&/<Redirect/.test(x);i++){await Promise.all(pendientes.splice(0));const q=x.match(/q=([0-9a-f]{12})&amp;n=(\d)/);x=await paso("espera",{},"&q="+q[1]+"&n="+q[2]);}
 return x;
}
const marcar=d=>paso("confirmar",d===undefined?{}:{Digits:d});
const insertados=n=>usos.filter(u=>u[0]==="insert"&&u[1]===n);
function nueva(rol,casa_id=null,casa=null){reiniciar();llamada={rol,casa_id,casa,nombre:rol==="residente"?null:"Kevin"};claves=null;usos=[];leidas=[];sesiones=new Map();cerradas=[];generarFalla=false;guion=[];pedidos=[];pendientes=[];
 confirmar=a=>a.p_clave===null?{ok:false,motivo:"pide_clave"}:a.p_clave==="482915"?{ok:true,usuario_id:rol==="residente"?ANA:rol==="admin"?ADMIN:OWNER,rol,nombre:rol==="residente"?"Ana":"Kevin"}:{ok:false,motivo:"clave",restantes:2};}

test("Residente: pide un reporte, Coral lo lee, se confirma con la clave y se guarda con SU sesión",async()=>{
 nueva("residente",CASA52,"52");
 guion=[llamar("accion_mantenimiento_reportar",{categoria:"Agua / fuga",descripcion:"Fuga de agua en el baño de arriba",prioridad:"alta"})];
 const x=await preguntar("Hay una fuga de agua en mi baño, repórtala por favor");
 assert.match(x,/Esto es lo que voy a hacer: Levantar un reporte de mantenimiento de la casa 52/);
 assert.match(x,/input="dtmf" numDigits="6" finishOnKey="\*"/);assert.match(x,/paso=confirmar/);
 assert.equal(insertados("reportes_mantenimiento").length,0,"nada se guarda antes de la clave");
 const y=await marcar("482915");
 assert.match(y,/Listo, levanté tu reporte de mantenimiento/);assert.match(y,/Gracias, Ana/);assert.doesNotMatch(y,/482915/);
 const [ins]=insertados("reportes_mantenimiento");
 assert.equal(ins[2],ANA,"con la sesión de quien marcó la clave");assert.equal(ins[3].casa_id,CASA52);assert.equal(ins[3].creado_por,ANA);assert.equal(ins[3].prioridad,"alta");
 assert.equal(cerradas.length,1,"la sesión se cierra al terminar");
 assert.ok(usos.some(u=>u[1]==="coral_tel_accion_resultado"&&u[2].p_ok===true&&u[2].p_accion==="mantenimiento_reportar"));
 // La acción preparada se usa una sola vez.
 assert.match(await marcar("482915"),/ya venció/);assert.equal(insertados("reportes_mantenimiento").length,1);
});

test("Residente: solo herramientas de su casa; nunca consulta libre ni otras casas",async()=>{
 nueva("residente",CASA52,"52");
 guion=[llamar("mi_casa",{}),b=>{const out=JSON.parse(b.messages.at(-1).content);assert.equal(out.casa,"52");assert.deepEqual(out.controles.map(c=>c.numero_control),["A-17"]);
  assert.equal(out.saldo_pendiente,800);return decir("Tu saldo es de ochocientos pesos.");}];
 const x=await preguntar("dime el número de mi control y si tengo paquetes, y lo de la casa sesenta");
 assert.match(x,/Tu saldo es de ochocientos pesos/);
 const nombres=pedidos[0].tools.map(t=>t.function.name);
 for(const n of ["res_consulta","res_casa","res_morosos","res_resumen","plataforma_esquema","res_finanzas","accion_pago_registrar","accion_gasto_registrar","accion_comprobante_resolver"])assert.ok(!nombres.includes(n),n);
 for(const n of ["mi_casa","avisos","eventos","como_pagar","guia","accion_mantenimiento_reportar","accion_reservacion_solicitar"])assert.ok(nombres.includes(n),n);
 assert.ok(leidas.filter(l=>l[1]==="casa_id").every(l=>l[2]===CASA52),"todas las lecturas por casa son de la casa 52");
 assert.match(pedidos[0].messages[0].content,/nunca des información de otras casas/);
 // Aunque el modelo invente una herramienta del personal, no se ejecuta.
 nueva("residente",CASA52,"52");
 guion=[llamar("res_casa",{numero:"60"}),b=>{assert.match(b.messages.at(-1).content,/no disponible/);return decir("Solo puedo informarte de tu casa.");}];
 assert.match(await preguntar("dime los datos de la casa 60"),/Solo puedo informarte de tu casa/);
 assert.ok(!leidas.some(l=>l[2]===CASA60||l[2]==="60"));
 // El reglamento: solo conocimientos para residentes.
 nueva("residente",CASA52,"52");
 guion=[llamar("guia",{tema:"cobra mascotas perro"}),b=>{const c=b.messages.at(-1).content;assert.match(c,/correa/);assert.doesNotMatch(c,/Interno/);return decir("Sí, con correa.");}];
 await preguntar("puedo tener un perro");
});

test("Reservación: revisa cruces sin decir de qué casa son, y la cancelación es solo de reservaciones propias",async()=>{
 nueva("residente",CASA52,"52");
 guion=[llamar("horarios_porton",{fecha:"2099-02-01"}),b=>{const c=b.messages.at(-1).content;assert.doesNotMatch(c,/c60|60/);assert.match(c,/15:00/);
  return llamar("accion_reservacion_solicitar",{fecha:"2099-02-01",hora_inicio:"16:00",hora_fin:"19:00"});},
  b=>{assert.match(b.messages.at(-1).content,/se cruza/);return decir("Ese horario está ocupado de tres a seis. ¿Te sirve de siete a diez de la noche?");}];
 const x=await preguntar("quiero reservar el portón el primero de febrero de cuatro a siete");
 assert.match(x,/de siete a diez/);assert.ok(llamada.contexto.espera_respuesta,"Coral espera la respuesta a su pregunta");
 guion=[b=>{assert.match(JSON.stringify(b.messages),/de siete a diez/);return llamar("accion_reservacion_solicitar",{fecha:"2099-02-01",hora_inicio:"19:00",hora_fin:"22:00"});}];
 const y=await preguntar("sí");
 assert.match(y,/1 de febrero de 2099/);assert.match(y,/De 19:00 a 22:00/);assert.match(y,/pendiente hasta que Administración la apruebe/);
 assert.match(await marcar("482915"),/solicité la reservación del portón/);
 const r=usos.find(u=>u[0]==="rpc"&&u[1]==="ia_residente_reservar");assert.equal(r[2],ANA);assert.equal(r[3].p_inicio,"19:00");assert.match(r[3].p_solicitud_id,/^[0-9a-f-]{36}$/);
 // Cancelar la reservación de OTRA casa: no se prepara.
 nueva("residente",CASA52,"52");
 guion=[llamar("accion_reservacion_cancelar_mia",{id:"rv60"}),b=>{assert.match(b.messages.at(-1).content,/No encontré esa reservación/);return decir("No encontré esa reservación en tu casa.");}];
 assert.doesNotMatch(await preguntar("cancela la reservación rv60"),/dtmf/);
});

test("Clave incorrecta, cancelar con asterisco, silencio, vencida y bloqueo: nunca se ejecuta",async()=>{
 for(const [hacer,espera] of [[async()=>{await marcar("000000");return marcar("");},/Cancelado/],[()=>marcar(),/Cancelado/],[()=>marcar("12"),/Cancelado/]]){
  nueva("residente",CASA52,"52");guion=[llamar("accion_incidente_reportar",{categoria:"Ruido",titulo:"Música alta",descripcion:"Fiesta muy fuerte a las 3 am"})];
  await preguntar("reporta que hay mucho ruido");
  const x=await hacer();assert.match(x,espera);assert.equal(insertados("incidentes").length,0);assert.equal(cerradas.length,0);
 }
 nueva("residente",CASA52,"52");guion=[llamar("accion_incidente_reportar",{categoria:"Ruido",titulo:"Música",descripcion:"Ruido"})];
 await preguntar("reporta ruido");
 const x=await marcar("000000");assert.match(x,/Clave incorrecta\. Te quedan 2 intentos/);assert.match(x,/dtmf/);
 confirmar=()=>({ok:false,motivo:"bloqueada"});assert.match(await marcar("000001"),/bloqueados durante una hora/);
 assert.equal(insertados("incidentes").length,0);
 nueva("residente",CASA52,"52");guion=[llamar("accion_incidente_reportar",{categoria:"Ruido",titulo:"Música",descripcion:"Ruido"})];
 await preguntar("reporta ruido");llamada.contexto.propuesta.vence=Date.now()-1;
 assert.match(await marcar("482915"),/ya venció/);assert.equal(insertados("incidentes").length,0);
 // Sin clave creada: Coral explica dónde crearla y no prepara nada.
 nueva("residente",CASA52,"52");confirmar=()=>({ok:false,motivo:"sin_clave"});
 guion=[llamar("accion_incidente_reportar",{categoria:"Ruido",titulo:"Música",descripcion:"Ruido"})];
 const s=await preguntar("reporta ruido");assert.match(s,/primero necesitas crear tu clave de Coral/);assert.doesNotMatch(s,/dtmf/);assert.equal(llamada.contexto.propuesta,undefined);
 // Dos residentes con la misma clave: no se sabe quién es.
 nueva("residente",CASA52,"52");guion=[llamar("accion_incidente_reportar",{categoria:"Ruido",titulo:"Música",descripcion:"Ruido"})];
 await preguntar("reporta ruido");confirmar=()=>({ok:false,motivo:"ambigua"});
 assert.match(await marcar("482915"),/la tienen dos personas de tu casa/);assert.equal(insertados("incidentes").length,0);
});

test("Administrador: hace lo que su rol permite y nada de lo que es solo de Sistema Admin",async()=>{
 nueva("admin");
 guion=[llamar("res_ids",{que:"comprobantes_pendientes"}),b=>{assert.match(b.messages.at(-1).content,/rp1/);return llamar("accion_comprobante_resolver",{id:"rp1",aprobar:true});}];
 const x=await preguntar("aprueba el comprobante de la casa 60");
 assert.match(x,/aprobar comprobante/i);assert.match(x,/Casa 60/);assert.match(x,/950 pesos/);assert.match(x,/Verifica antes en tu banco/);
 assert.match(await marcar("482915"),/Listo, resolví el comprobante/);
 const r=usos.find(u=>u[0]==="rpc"&&u[1]==="resolver_reporte_pago");assert.equal(r[2],ADMIN);assert.equal(r[3].p_aprobar,true);
 const nombres=pedidos[0].tools.map(t=>t.function.name);
 for(const n of ["accion_gasto_registrar","accion_controles_casa","accion_prorroga","accion_ventana_porton","accion_porton_abrir","accion_mensaje_residente","accion_mantenimiento_estado","accion_paquete_entregar","res_finanzas"])assert.ok(!nombres.includes(n),n);
 for(const n of ["accion_aviso_publicar","accion_pago_registrar","accion_cuota_crear","accion_paquete_registrar","res_consulta"])assert.ok(nombres.includes(n),n);
 // Si el modelo intenta un gasto, no se prepara.
 nueva("admin");
 guion=[llamar("accion_gasto_registrar",{fecha:"2026-12-29",categoria:"Limpieza",concepto:"Escobas",monto:300}),b=>{assert.match(b.messages.at(-1).content,/no está disponible por teléfono para tu perfil/);return decir("Los gastos solo los registra Sistema Admin.");}];
 const g=await preguntar("registra un gasto de trescientos pesos de escobas");assert.match(g,/solo los registra Sistema Admin/);assert.doesNotMatch(g,/dtmf/);
 // Abrir el portón y borrar: no por teléfono.
 nueva("admin");assert.doesNotMatch(await preguntar("abre el portón"),/dtmf/);assert.equal(pedidos.length,0);
 nueva("admin");assert.match(await preguntar("borra el pago de la casa 52"),/no borro registros/);assert.equal(pedidos.length,0);
});

test("Sistema Admin: registra un pago con su sesión; el perfil lo dice la clave, no la llamada",async()=>{
 nueva("owner");
 guion=[llamar("res_ids",{que:"cuotas_pendientes_de_casa",casa:"52"}),llamar("accion_pago_registrar",{cuota_id:1,monto:800,metodo:"Transferencia"})];
 const x=await preguntar("registra un pago de ochocientos pesos por transferencia de la casa cincuenta y dos");
 assert.match(x,/Registrar pago recibido/);assert.match(x,/800 pesos/);assert.doesNotMatch(x,/RECIBIDO|\$/);
 assert.match(await marcar("482915"),/Listo, registré el pago/);
 const r=usos.find(u=>u[0]==="rpc"&&u[1]==="registrar_pago_seguro");assert.equal(r[2],OWNER);assert.equal(r[3].p_cuota_id,1);
 assert.match(r[3].p_solicitud_uuid,/^[0-9a-f-]{36}$/,"un id por solicitud evita registrar dos veces el mismo pago");
 // Si la clave devolviera otro perfil (p. ej. un administrador), la acción del owner no se ejecuta.
 nueva("owner");guion=[llamar("accion_gasto_registrar",{fecha:"2026-12-29",categoria:"Limpieza",concepto:"Escobas",monto:300})];
 await preguntar("registra un gasto de escobas de trescientos pesos");
 confirmar=()=>({ok:true,usuario_id:ADMIN,rol:"admin",nombre:"Dani"});
 assert.match(await marcar("482915"),/no tiene permiso/);assert.equal(insertados("gastos").length,0);assert.equal(sesiones.size,0);
 // Sin poder abrir la sesión de la persona: no se hace, y se avisa.
 nueva("owner");guion=[llamar("accion_aviso_publicar",{titulo:"Agua",mensaje:"Mañana no habrá agua de 9 a 12"})];
 await preguntar("publica un aviso de que mañana no habrá agua");generarFalla=true;
 const z=await marcar("482915");assert.match(z,/no se hizo/);assert.equal(insertados("avisos_condominio").length,0);
 assert.ok(usos.some(u=>u[1]==="coral_tel_accion_resultado"&&u[2].p_ok===false));
 // El portón sigue con su propio flujo (clave del portón), no como acción del agente.
 assert.ok(!acc.PERMISOS.owner.includes("porton_abrir"));
});

test("Catálogo de permisos, voz y errores",()=>{
 for(const [rol,xs] of Object.entries(acc.PERMISOS))for(const n of xs)assert.ok(acc.permitida(rol,n),rol+" "+n);
 assert.ok(!acc.permitida("admin","gasto_registrar"));assert.ok(!acc.permitida("residente","pago_registrar"));assert.ok(!acc.permitida("residente","aviso_publicar"));
 for(const xs of Object.values(acc.PERMISOS))assert.ok(!xs.some(n=>/borrar|eliminar|delete|porton_abrir/.test(n)));
 assert.equal(acc.paraVoz("Registrar pago RECIBIDO\nCasa 52\nMonto: $1,500.00 · Efectivo\nVence: 2027-01-31\nEstado: pendiente → resuelto"),
  "Registrar pago recibido. Casa 52. Monto: 1,500 pesos, Efectivo. Vence: 31 de enero de 2027. Estado: pendiente a resuelto");
 assert.match(acc.textoError(Error("new row violates row-level security policy")),/no tiene permiso/);
 assert.match(acc.textoError(Error("Ese horario se cruza")),/^No se hizo: Ese horario se cruza\.$/);
 assert.match(acc.textoError(Error("sin_sesion")),/no se hizo/);
});

test("La migración: clave para cada perfil, confirmación solo del servidor y bitácora sin datos",()=>{
 const sql=readFileSync(new URL("../database/coral_telefono_avanzada_20261229.sql",import.meta.url),"utf8");
 assert.equal((sql.match(/security definer set search_path=''/g)||[]).length,7);
 assert.match(sql,/grant execute on function public\.coral_tel_confirmar\(text,text,text\) to service_role/);
 assert.match(sql,/revoke all on function public\.coral_tel_confirmar\(text,text,text\) from public,anon,authenticated/);
 assert.match(sql,/revoke all on access_private\.coral_tel_acciones from public,anon,authenticated/);
 assert.match(sql,/interval '30 seconds'/);assert.match(sql,/v_fallos\+1>=3/);assert.match(sql,/'ambigua'/);
 assert.match(sql,/p\.casa_id=l\.casa_id and p\.rol='residente'/);
 assert.match(sql,/then 30 else 60 end/);
 assert.doesNotMatch(sql,/numero_cifrado[^;]*returning|raise notice|args|resumen/);
 const fn=readFileSync(new URL("index.ts",raiz),"utf8");
 assert.doesNotMatch(fn,/console\.log\(/);assert.doesNotMatch(fn,/console\.error\([^)]*(Digits|From|usuario_id)/);
 assert.match(fn,/generateLink\(\{type:"magiclink"/);assert.match(fn,/signOut\(jwt,"local"\)/);
 // Cada perfil ve la pestaña para crear SU clave; la lista de celulares del personal sigue siendo de Sistema Admin.
 const tabs=readFileSync(new URL("../telefonos-admin-secciones.js",import.meta.url),"utf8");
 assert.match(tabs,/id:"coral",label:"[^"]+",roles:\["owner","admin","residente"\]/);
 const front=readFileSync(new URL("../coral-telefono-personal.js",import.meta.url),"utf8");
 assert.doesNotMatch(front,/coral_tel_confirmar|numero_cifrado|clave_hash/);
});
