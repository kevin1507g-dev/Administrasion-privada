// node --experimental-strip-types --test tests/coral_nube.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import {atender,herramienta,fechaMx,hoyMx} from "../supabase/functions/coral-nube/core.ts";
import {atenderPc} from "../supabase/functions/coral-pc/core.ts";

// Imitación mínima del cliente de Supabase en memoria.
function fakeDb(t={}){
 let seq=100;
 const db={t,from(n){t[n]??=[];let op="select",val,f=[],ord=[],lim,rg,one=0,opt={},conf,ret=false;
  const q={select(_c,o){if(op==="select")opt=o||{};ret=true;return q},insert(v){op="insert";val=v;return q},update(v){op="update";val=v;return q},delete(){op="delete";return q},
   upsert(v,o){op="upsert";val=v;conf=o.onConflict;return q},
   eq:(k,v)=>(f.push(r=>String(r[k])===String(v)),q),neq:(k,v)=>(f.push(r=>r[k]!==v),q),gt:(k,v)=>(f.push(r=>r[k]>v),q),gte:(k,v)=>(f.push(r=>r[k]>=v),q),
   lt:(k,v)=>(f.push(r=>r[k]<v),q),lte:(k,v)=>(f.push(r=>r[k]<=v),q),in:(k,v)=>(f.push(r=>v.includes(r[k])),q),is:(k,v)=>(f.push(r=>(r[k]??null)===v),q),
   order(k,o){ord.push([k,o?.ascending===false?-1:1]);return q},limit(n){lim=n;return q},range(a,b){rg=[a,b];return q},single(){one=1;return q},maybeSingle(){one=2;return q},
   then(res,rej){try{
    let rows=t[n].filter(r=>f.every(g=>g(r)));
    if(op==="insert"&&Array.isArray(val)){rows=val.map(v=>{const r={id:++seq,creado_at:new Date().toISOString(),...v};t[n].push(r);return r})}
    else if(op==="insert"){const r={id:n==="coral_ordenes"?"o"+(++seq):++seq,activo:true,aprobada:false,creado_at:new Date().toISOString(),creada_at:new Date().toISOString(),...val};t[n].push(r);rows=[r]}
    if(op==="upsert"){let r=t[n].find(x=>x[conf]===val[conf]);if(r)Object.assign(r,val);else t[n].push(r={...val});rows=[r]}
    if(op==="update")rows.forEach(r=>Object.assign(r,val));
    if(op==="delete")t[n]=t[n].filter(r=>!rows.includes(r));
    const count=rows.length;
    for(const [k,s] of ord.reverse())rows=[...rows].sort((a,b)=>(a[k]>b[k]?1:a[k]<b[k]?-1:0)*s);
    if(rg)rows=rows.slice(rg[0],rg[1]+1);rows=rows.slice(0,Math.min(lim??1000,1000));
    rows=rows.map(r=>({...r}));
    return Promise.resolve({data:opt.head?null:one?rows[0]??null:rows,count:opt.count?count:null,error:one===1&&!rows[0]?{message:"sin fila"}:null}).then(res,rej);
   }catch(e){return Promise.reject(e).then(res,rej)}}};
  return q;}};
 return db;
}
const ia=(...rs)=>{const pedidos=[];const f=async(u,o)=>{pedidos.push(JSON.parse(o.body));const m=rs.shift()??{content:"fin"};return new Response(JSON.stringify({choices:[{message:m}]}))};f.pedidos=pedidos;return f};
const llama=(name,args)=>({content:null,tool_calls:[{id:"c1",type:"function",function:{name,arguments:JSON.stringify(args)}}]});
const ctx=(db,fetch=ia())=>({db,uid:"u1",nombre:"Kevin",key:"k",modelo:"m",fetch,esperaMs:1500});

test("las sumas de adeudos no se truncan a 1000 filas",async()=>{
 const cuotas=Array.from({length:2300},(_,i)=>({id:i,casa_id:i%2?1:2,monto:10,vencimiento:"2026-01-01",estado:"pendiente",archivada:false,oculta_por_retiro_integracion:false}));
 const db=fakeDb({casas:[{id:1,numero:"7"},{id:2,numero:"8"}],profiles:[],cuotas});
 const r=await herramienta(ctx(db),"res_morosos",{});
 assert.equal(r.total_adeudado,23000);assert.equal(r.casas_morosas,2);
});
test("finanzas del mes y diciembre a enero",async()=>{
 const db=fakeDb({pagos:[{id:1,monto:"100.50",metodo:"Efectivo",fecha:"2026-12-31"},{id:2,monto:9,fecha:"2027-01-01"}],gastos:[{id:1,monto:40,categoria:"Luz",fecha:"2026-12-02"}]});
 const r=await herramienta(ctx(db),"res_finanzas",{mes:"2026-12"});
 assert.deepEqual([r.ingresos,r.gastos,r.balance],[100.5,40,60.5]);
 await assert.rejects(herramienta(ctx(db),"res_finanzas",{mes:"diciembre"}));
});
test("res_consulta rechaza tablas y columnas privadas",async()=>{
 const c=ctx(fakeDb({casas:[{id:1,numero:"7"}]}));
 await assert.rejects(herramienta(c,"res_consulta",{tabla:"push_subscriptions"}));
 await assert.rejects(herramienta(c,"res_consulta",{tabla:"profiles",filtros:[{columna:"email",op:"eq",valor:"x"}]}));
 await assert.rejects(herramienta(c,"res_consulta",{tabla:"casas",filtros:[{columna:"id",op:"delete",valor:"x"}]}));
 assert.equal((await herramienta(c,"res_consulta",{tabla:"casas",filtros:[{columna:"numero",op:"eq",valor:"7"}]})).total,1);
});
test("recordatorios en hora de México",async()=>{
 assert.equal(fechaMx("2026-12-24 09:00"),"2026-12-24T15:00:00.000Z");
 assert.equal(hoyMx(new Date("2026-12-23T04:00:00Z")),"2026-12-22");
 const db=fakeDb();const c=ctx(db);
 await assert.rejects(herramienta(c,"crear_recordatorio",{mensaje:"x",cuando:"2020-01-01 10:00"}));
 await assert.rejects(herramienta(c,"crear_recordatorio",{mensaje:"x",cuando:"mañana"}));
 const e=await atender(c,{kind:"recordatorio_crear",mensaje:"Pagar luz",cuando:"2099-01-01 10:00",repetir:"mensual"});
 assert.equal(e.recordatorios[0].repetir,"mensual");
});
test("mensaje: usa herramienta, responde y guarda el historial",async()=>{
 const db=fakeDb();const f=ia(llama("recordar",{contenido:"Le gusta el café"}),{content:"Anotado."});
 const r=await atender(ctx(db,f),{kind:"mensaje",texto:"recuerda que me gusta el café"});
 assert.equal(r.texto,"Anotado.");assert.equal(r.memoria.length,1);
 assert.deepEqual(db.t.coral_mensajes.map(m=>m.rol),["user","assistant"]);
 assert.ok(!f.pedidos[0].tools.some(t=>t.function.name.startsWith("pc_")));
});
const herr=[{name:"list_dir",description:"d",parameters:{type:"object",properties:{}},risk:"safe"},{name:"open_app",description:"a",parameters:{type:"object",properties:{}},risk:"sensitive"}];
async function vinculada(){
 const db=fakeDb();const c=ctx(db);
 const {codigo}=await atender(c,{kind:"pc_codigo"});
 assert.equal((await atenderPc(db,"",{kind:"vincular",codigo:"AAAAA-AAAAA"})).status,403);
 const v=await atenderPc(db,"",{kind:"vincular",codigo:codigo.toLowerCase(),nombre:"PC",herramientas:herr});
 assert.equal(v.status,200);
 assert.equal((await atenderPc(db,"",{kind:"vincular",codigo})).status,403,"el código es de un solo uso");
 return {db,token:v.body.token};
}
test("PC: vincular, consulta segura y token inválido",async()=>{
 const {db,token}=await vinculada();
 assert.equal((await atenderPc(db,"0".repeat(64),{kind:"esperar"},10)).status,401);
 const f=ia(llama("pc_list_dir",{path:"~"}),{content:"Hay un archivo."});
 const p=atender(ctx(db,f),{kind:"mensaje",texto:"qué hay en mi PC"});
 const o=(await atenderPc(db,token,{kind:"esperar"},3000)).body.orden;
 assert.equal(o.herramienta,"list_dir");
 await atenderPc(db,token,{kind:"resultado",id:o.id,ok:true,resultado:"a.txt"});
 assert.equal((await p).texto,"Hay un archivo.");
 assert.match(f.pedidos[1].messages.at(-1).content,/a\.txt/);
});
test("PC: una acción sensible espera la aprobación",async()=>{
 const {db,token}=await vinculada();
 const r=await atender(ctx(db,ia(llama("pc_open_app",{target:"calc"}),{content:"Apruébalo."})),{kind:"mensaje",texto:"abre la calculadora"});
 assert.equal(r.por_aprobar.length,1);
 assert.equal((await atenderPc(db,token,{kind:"esperar"},10)).body.orden,null,"no sale a la PC sin aprobar");
 const p=atender(ctx(db,ia({content:"Abierta."})),{kind:"resolver",id:r.por_aprobar[0].id,aprobar:true});
 const o=(await atenderPc(db,token,{kind:"esperar"},3000)).body.orden;assert.equal(o.aprobada,true);
 await atenderPc(db,token,{kind:"resultado",id:o.id,ok:true,resultado:"ok"});
 assert.equal((await p).texto,"Abierta.");
 await assert.rejects(atender(ctx(db),{kind:"resolver",id:o.id,aprobar:true}));
});
test("PC: las órdenes vencidas no se ejecutan y desvincular corta el acceso",async()=>{
 const {db,token}=await vinculada();
 db.t.coral_ordenes=[{id:"v",usuario_id:"u1",herramienta:"list_dir",estado:"pendiente",vence_at:"2020-01-01T00:00:00Z"}];
 assert.equal((await atenderPc(db,token,{kind:"esperar"},10)).body.orden,null);
 await atender(ctx(db),{kind:"pc_desvincular"});
 assert.equal((await atenderPc(db,token,{kind:"esperar"},10)).status,401);
});

test("la respuesta se entrega por partes y arma las herramientas fragmentadas",async()=>{
 const sse=(...ds)=>new Response(ds.map(d=>"data: "+JSON.stringify({choices:[{delta:d}]})+"\n\n").join("")+"data: [DONE]\n\n");
 const rs=[sse({content:"Reviso."},{tool_calls:[{index:0,id:"a",function:{name:"recordar",arguments:'{"conte'}}]},{tool_calls:[{index:0,function:{arguments:'nido":"té verde"}'}}]}),sse({content:"Ano"},{content:"tado."})];
 const ev=[],db=fakeDb();
 const r=await atender({...ctx(db,async()=>rs.shift()),emitir:e=>ev.push(e)},{kind:"mensaje",texto:"hola"});
 assert.equal(r.texto,"Anotado.");assert.equal(r.memoria[0].contenido,"té verde");
 assert.deepEqual(ev.map(e=>e.t),["texto","paso","texto","texto","fin"]);
 assert.deepEqual(db.t.coral_mensajes.map(m=>m.contenido),["hola","Anotado."]);
});
