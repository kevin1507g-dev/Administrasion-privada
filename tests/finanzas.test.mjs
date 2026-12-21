// Finanzas (Sistema Admin): cálculos, permisos del servidor y conexión con la app.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import test from "node:test";

const require=createRequire(import.meta.url);
const leer=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const {rango,totales,agrupar,porMes,plan}=require("../finanzas.js");
const sql=leer("database/finanzas_20261221.sql"),html=leer("index.html"),js=leer("finanzas.js");

test("plan de financiamiento igual al servidor: parcialidades, centavos y fechas",()=>{
 const p=plan(1000,200,3,"mensual","2026-12-31");
 assert.deepEqual(p.pagos.map(x=>[x.monto,x.fecha]),[[266.66,"2026-12-31"],[266.66,"2027-01-31"],[266.68,"2027-02-28"]]);
 assert.equal(p.enganche,200);
 const q=plan(900,0,3,"quincenal","2026-12-26");
 assert.deepEqual(q.pagos.map(x=>x.fecha),["2026-12-26","2027-01-10","2027-01-25"]);
 assert.equal(plan(1000,1000,3,"mensual","2027-01-01"),null,"enganche igual al total");
 assert.equal(plan(1000,0,0,"mensual","2027-01-01"),null);
 assert.equal(plan(1000,0,49,"mensual","2027-01-01"),null);
});

test("totales, agrupaciones y periodos",()=>{
 const movs=[{origen:"pago",tipo:"ingreso",monto:1200,categoria:"Mensualidades",fecha:"2026-12-20"},
  {origen:"gasto",tipo:"egreso",monto:850,categoria:"Mantenimiento",fecha:"2026-12-15"},
  {origen:"ajuste",tipo:"egreso",monto:12.5,categoria:"Ajustes",fecha:"2026-11-05"},
  {origen:"ajuste",tipo:"ingreso",monto:100,categoria:"Ajustes",fecha:"2026-11-05"}];
 assert.deepEqual(totales(movs),{ingresos:1200,egresos:850,ajustes:87.5,balance:437.5});
 assert.deepEqual(agrupar(movs,m=>m.categoria,"egreso"),[{k:"Mantenimiento",v:850},{k:"Ajustes",v:12.5}]);
 assert.deepEqual(porMes(movs).map(x=>[x.mes,x.balance]),[["2026-12",350],["2026-11",87.5]]);
 const hoy=new Date(2026,11,21);
 assert.deepEqual(rango("mes",null,null,hoy),["2026-12-01","2026-12-31"]);
 assert.deepEqual(rango("anterior",null,null,hoy),["2026-11-01","2026-11-30"]);
 assert.deepEqual(rango("anio",null,null,hoy),["2026-01-01","2026-12-31"]);
 assert.deepEqual(rango("todo",null,null,hoy),[null,null]);
});

test("servidor: solo Sistema Admin, correcciones auditadas y financiamiento como cuotas",()=>{
 assert.match(sql,/function access_private\.finanzas_owner\(\)[\s\S]*?p\.rol='owner'/);
 for(const f of ["finanzas_resumen","finanzas_ajuste_crear","finanzas_ajuste_anular","finanzas_corregir","finanzas_financiar","finanzas_financiamiento_cancelar"]){
  const cuerpo=sql.slice(sql.indexOf("function public."+f+"("));
  assert.match(cuerpo.slice(0,1400),/access_private\.finanzas_owner\(\)/,f+" valida Sistema Admin");
  assert.match(sql,new RegExp("revoke all on function public\\."+f+"\\([^)]*\\) from public,anon"),f);
 }
 assert.match(sql,/insert into public\.finanzas_auditoria\(accion,origen,origen_id,antes,despues,motivo,actor\)\s*values \('corregir'/);
 assert.match(sql,/revoke insert,update,delete on public\.finanzas_ajustes,public\.finanzas_auditoria,public\.financiamientos from anon,authenticated/);
 assert.match(sql,/insert into public\.cuotas\(casa_id,concepto,monto,vencimiento,estado,financiamiento_id\)/);
 assert.match(sql,/app\.reporte_pago_silencio','1'/,"un solo aviso por financiamiento");
 assert.match(sql,/not exists\(select 1 from public\.pagos p where p\.cuota_id=q\.id\)/,"cancelar conserva lo pagado");
 assert.match(sql,/set search_path=''/);
});

test("app: ventana Finanzas solo para Sistema Admin",()=>{
 assert.match(html,/<section id="finanzas" class="ownerOnly hidden">/);
 assert.match(html,/class="ownerOnly hidden" onclick="show\('finanzas'\)">💹 Finanzas/);
 assert.match(html,/if\(id==='finanzas'\)\{\s*if\(profile\?\.rol!=='owner'\)return;/);
 assert.match(html,/finanzas\.js\?v=1/);assert.match(html,/finanzas\.css\?v=1/);
 assert.match(js,/esOwner\(\)/);
 assert.doesNotMatch(js,/\.from\("(pagos|gastos|cuotas)"\)\.(insert|update|delete)/,"solo escribe con RPC auditadas");
});
