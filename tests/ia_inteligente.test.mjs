// IA mejorada: intención local, guía de la plataforma, saldo con fecha de corte real y consultas de administración.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const edge=readFileSync(new URL("../supabase/functions/asistente-residencial-ia/index.ts",import.meta.url),"utf8");
const ui=readFileSync(new URL("../asistente-ia.js",import.meta.url),"utf8");
const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");
new Function(edge.replace(/^import.*\n/,""));
new Function(ui);
const start=edge.indexOf("function consultaDirecta("),end=edge.indexOf("async function propose(",start);
assert(start>=0&&end>start);
const HOY="2026-12-21";
const lib=new Function(
 "const ok=async p=>{const r=await p;if(r.error)throw Error(r.error.message);return r.data||[];};"+
 "const num=x=>Number(x)||0;const corto=(s,n=150)=>String(s??'').slice(0,n);const mx=x=>'$'+Number(x).toFixed(2);"+
 "const mexico=()=>'"+HOY+"';const tools=[];const toolInfo={};const actions=[];"+
 edge.slice(start,end)+";return {intencionLocal,buscarGuia,saldosPorCuota,textoEstado,estadoCasa,miEstado,cortesPrivada,comprobantesConsulta,telefonosConsulta,ayudaPorRol,runQuery};"
)();

// 1) Intención local: preguntas personales van a la casa propia, no al total de la privada.
for(const [t,rol,esperado] of [
 ["¿Cuánto debo?","owner","mi_estado"],
 ["¿Cuánto debo?","residente","mi_estado"],
 ["¿Cuándo me cortan?","residente","mi_estado"],
 ["¿Por qué me suspendieron?","residente","mi_estado"],
 ["¿Ya revisaron mi comprobante?","residente","comprobantes"],
 ["Comprobantes por revisar","admin","comprobantes"],
 ["Casas próximas a corte","admin","cortes"],
 ["¿Quién falta de registrar teléfono?","owner","telefonos"],
 ["Casas con más adeudos","owner","ranking"],
 ["Resumen de hoy","owner","resumen"],
 ["Saldo de la casa 52","owner",null],
 ["Bloquea los controles de la casa 63","owner",null],
 ["Casas próximas a corte","residente",null]
])assert.equal(lib.intencionLocal(t,rol),esperado,t+" / "+rol);

// 2) Guía propia, filtrada por rol y con botones de navegación.
const g=lib.buscarGuia("¿Cómo envío mi comprobante de pago?","residente");
assert.equal(g.guia,"pagar");
assert.ok(g.actions.some(a=>a.section==="cuotas"&&a.tab==="reportar"));
assert.equal(lib.buscarGuia("¿Cómo reviso los comprobantes?","admin").guia,"revisar_pagos");
assert.equal(lib.buscarGuia("No me abre el portón","residente").guia,"porton");
assert.equal(lib.buscarGuia("¿Cuándo es la fecha de corte?","residente").guia,"corte");
assert.match(lib.buscarGuia("¿Cuándo es la fecha de corte?","residente").answer,/ÚLTIMO día del mes/);
assert.ok(!lib.buscarGuia("¿Cuándo es la fecha de corte?","residente").actions.some(a=>a.section==="interfonTelefonos"));
assert.equal(lib.buscarGuia("Quiero ver las cámaras","residente").guia,"camaras_res");
assert.equal(lib.buscarGuia("xyz qwerty","residente"),null);

// 3) Regla de corte: vencimiento + días de gracia (mes completo: gracia 1).
const cuotas=[
 {id:1,casa_id:"c52",concepto:"Mensualidad diciembre",monto:600,vencimiento:"2026-12-31",dias_gracia:1},
 {id:2,casa_id:"c52",concepto:"Mensualidad noviembre",monto:600,vencimiento:"2026-11-30",dias_gracia:1},
 {id:3,casa_id:"c52",concepto:"Pagada",monto:600,vencimiento:"2026-10-31",dias_gracia:1},
 {id:4,casa_id:"c52",concepto:"Archivada",monto:600,vencimiento:"2026-09-30",dias_gracia:1,archivada:true}
];
const pagos=[{cuota_id:3,monto:600},{cuota_id:2,monto:100}];
const s=lib.saldosPorCuota(cuotas,pagos,HOY);
assert.equal(s.length,2);
assert.equal(s[0].id,2);assert.equal(s[0].pendiente,500);assert.equal(s[0].suspende,true);
assert.equal(s[1].corte,"2027-01-01");assert.equal(s[1].ultimo,"2026-12-31");assert.equal(s[1].dias,11);assert.equal(s[1].suspende,false);
assert.equal(lib.saldosPorCuota([{id:9,monto:100,vencimiento:"2026-12-15",dias_gracia:null}],[],HOY)[0].corte,"2026-12-25");

// 4) Consultas con base de datos simulada (RLS del usuario).
function fakeDb(tablas,rpcs={}){
 return {from(t){
  if(!(t in tablas))throw Error("Tabla inesperada: "+t);
  let rows=[...tablas[t]];
  const q={select(){return q},eq(k,v){rows=rows.filter(r=>r[k]===v);return q},in(k,v){rows=rows.filter(r=>v.includes(r[k]));return q},
   order(){return q},limit(){return q},then(res,rej){return Promise.resolve({data:rows,error:null}).then(res,rej)}};
  return q;
 },rpc(n){return Promise.resolve(n in rpcs?{data:rpcs[n],error:null}:{data:null,error:{message:"rpc "+n}})}};
}
const tablas={
 casas:[{id:"c52",numero:"52",pagado_hasta:null},{id:"c60",numero:"60",pagado_hasta:"2027-02-28"}],
 cuotas:[...cuotas,{id:7,casa_id:"c60",concepto:"Mensualidad diciembre",monto:600,vencimiento:"2026-12-31",dias_gracia:1}],
 pagos:[...pagos.map(p=>({...p,casa_id:"c52"})),{cuota_id:7,monto:600,casa_id:"c60"}],
 reportes_pago:[{casa_id:"c52",estado:"pendiente",monto:500,created_at:"2026-12-20T10:00:00Z",fecha_pago:"2026-12-20"}]
};
const resid={p:{rol:"residente",casa_id:"c52"},db:fakeDb(tablas)};
const r=await lib.miEstado(resid,"");
assert.match(r.answer,/Casa 52 · Saldo pendiente: \$1100\.00 \(2 cuotas\)/);
assert.match(r.answer,/suspendido por adeudo/);
assert.match(r.answer,/Quedan 11 días/);
assert.match(r.answer,/1 comprobante en revisión/);
assert.equal(r.table.length,2);
assert.ok(r.actions.some(a=>a.tab==="reportar"));
const r60=await lib.miEstado({p:{rol:"residente",casa_id:"c60"},db:fakeDb(tablas)},"");
assert.match(r60.answer,/al corriente/i);
const sinCasa=await lib.miEstado({p:{rol:"owner",casa_id:null},db:fakeDb(tablas)},"");
assert.match(sinCasa.answer,/no tiene una casa asignada/);

const admin={p:{rol:"admin",casa_id:null},db:fakeDb(tablas,{controles_bloqueos_resumen:[]})};
const c=await lib.cortesPrivada(admin);
assert.equal(c.data.suspendidas,1);
assert.match(c.answer,/casa 52/);
const k=await lib.comprobantesConsulta(admin);
assert.match(k.answer,/1 comprobante por revisar/);
const kr=await lib.comprobantesConsulta(resid);
assert.match(kr.answer,/En revisión/);
const tel=await lib.telefonosConsulta({p:{rol:"owner"},db:fakeDb({}, {telefonos_estado_casas:[{casa:"40",estado:"listo"},{casa:"41",estado:"sin_telefono"},{casa:"42",estado:"sin_verificar"}]})});
assert.match(tel.answer,/1 listas, 1 sin verificar y 1 sin teléfono/);
assert.match(tel.answer,/Sin teléfono: casa 41/);
await assert.rejects(()=>lib.runQuery(resid,"cortes",""),/exclusiva de Administración/);
assert.equal(lib.ayudaPorRol("residente").suggestions.length>0,true);

// 5) Flujo del servidor y cliente.
assert.match(edge,/intencionLocal\(message,ctx\.p\.rol\)/);
assert.match(edge,/buscarGuia\(message,ctx\.p\.rol\)/);
assert.match(edge,/async function responderLibre/);
assert.match(edge,/responde exactamente NO_SE/);
assert.match(edge,/mode:"reglas_respaldo"/);
assert.match(ui,/function accionesIA\(/);
assert.match(ui,/function sugerenciasIA\(/);
assert.match(ui,/cuotasSeccionesIr/);
assert.match(html,/asistente-ia\.js\?v=(19|20|21|22|23|24)/);
