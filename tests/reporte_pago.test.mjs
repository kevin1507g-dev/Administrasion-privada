// Pruebas locales: reporte de pagos con comprobante (lectura OCR, SQL y pantallas).
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import vm from "node:vm";
import test from "node:test";

const require=createRequire(import.meta.url);
const leer=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const {comprobanteExtraer}=require("../comprobante-ocr.js");
const sql=leer("database/reportes_pago_comprobante_20261214.sql");
const html=leer("index.html");
const js=leer("reporte-pago.js");
const secciones=leer("cuotas-secciones.js");

// Texto real que devolvió Tesseract (español) al leer comprobantes de prueba.
const OCR={
 bbvaFoto:"$1,500.00 MXN\n\nCuenta destino eee 4821\nBeneficiario Admin Residencial\nClave de rastreo MBAN01002612130012345678\nConcepto Casa 12 diciembre\n",
 bbva:"Transferencia exitosa\n\n$1,500.00 MXN\n\nCuenta destino soe 4821\nBeneficiario Admin Residencial\nCuenta origen eses 9932\nClave de rastreo MBAN01002612130012345678\nFecha de operación 13/12/2026 18:42\nConcepto Casa 12 diciembre\n",
 mpFoto:"¡Listo! Enviaste $1,200\n\nPara Admin Residencial\nCLABE * 4821\nNúmero de operación 98765432101\nFecha 13 dic 2026, 10:05 hrs\n",
 mp:"¡Listo! Enviaste $1,200\nPara Admin Residencial\nCLABE + 1821\nNúmero de operación 98765432101\nFecha 13 dic 2026, 10:05 hrs\n",
 oxxo:"OXX0\nDEPOSITO A TARJETA\n\nTARJETA: A KAAAAAKKAKAAX SI\nIMPORTE $600.00\nCOMISION $15.00\nTOTAL $615.00\nFOLIO 2612A0098\nAUTORIZACION 554433\n13/12/26 09:15\n",
 santander:"Comprobante de transferencia SPEI\n\nImporte: $ 600.00\nFolio: 7845123\nCuenta beneficiario: 012180004448214821\nCuenta de cargo: 014320655012349932\nFecha: 12 de diciembre de 2026\nNúmero de referencia: 1207\nComisión: $0.00\n",
 cep:"Comprobante Electrónico de Pago (CEP)\nFecha de operación: 14/12/2026\nClave de rastreo: 2026121440014TRASPASO77\nCuenta beneficiaria: 012180004448214821\nCuenta ordenante: 014320655012349932\nMonto: $300.00\n"
};
const op={terminaciones:["4821"],montos:[600,1200,1500,300]};

test("lee folio, monto, terminación y fecha de comprobantes comunes",()=>{
 const casos=[
  ["bbva",{folio:"MBAN01002612130012345678",monto:1500,terminacion:"4821",fecha:"2026-12-13"}],
  ["mpFoto",{folio:"98765432101",monto:1200,terminacion:"4821",fecha:"2026-12-13"}],
  ["santander",{folio:"7845123",monto:600,terminacion:"4821",fecha:"2026-12-12"}],
  ["cep",{folio:"2026121440014TRASPASO77",monto:300,terminacion:"4821",fecha:"2026-12-14"}]
 ];
 for(const [k,esperado] of casos){
  const d=comprobanteExtraer(OCR[k],op);
  for(const [campo,v] of Object.entries(esperado))assert.equal(d[campo],v,k+"."+campo);
  assert.equal(d.terminacionCoincide,true,k);
 }
});

test("prefiere la cuenta destino, ignora comisión y la cuenta de cargo",()=>{
 const d=comprobanteExtraer(OCR.santander,{terminaciones:[],montos:[]});
 assert.equal(d.terminacion,"4821");
 assert.equal(d.monto,600);
 const o=comprobanteExtraer(OCR.oxxo,op);
 assert.equal(o.monto,600);
 assert.equal(o.folio,"2612A0098");
 assert.equal(o.terminacion,"","los asteriscos ilegibles no inventan terminación");
});

test("dígito mal leído: propone la terminación registrada y lo marca para confirmar",()=>{
 const d=comprobanteExtraer(OCR.mp,op);
 assert.equal(d.terminacion,"4821");
 assert.equal(d.terminacionAproximada,true);
 assert.equal(comprobanteExtraer(OCR.mpFoto,op).terminacionAproximada,false);
});

test("sin fecha legible no inventa una; números de folio no se toman como terminación",()=>{
 const d=comprobanteExtraer(OCR.bbvaFoto,op);
 assert.equal(d.fecha,"");
 assert.equal(d.folio,"MBAN01002612130012345678");
 const m=comprobanteExtraer(OCR.mpFoto,{terminaciones:[],montos:[]});
 assert.notEqual(m.terminacion,"2101");
 assert.equal(comprobanteExtraer("",op).monto,null);
});

test("SQL: validaciones de servidor y permisos",()=>{
 assert.match(sql,/not \(p_terminacion = any\(v_metodo\.terminaciones\)\)/);
 assert.match(sql,/p_monto > v_saldo \+ 0\.009/);
 assert.match(sql,/reporte_pago_folio_norm\(referencia\) = v_norm/);
 assert.match(sql,/create unique index if not exists reportes_pago_folio_ux/);
 assert.match(sql,/storage\.objects o where o\.bucket_id = 'condominio-media'/);
 assert.match(sql,/v_actor\.rol not in \('admin','owner'\)/);
 assert.match(sql,/revoke all on public\.reportes_pago from anon, authenticated;\s*grant select on public\.reportes_pago to authenticated;/);
 assert.match(sql,/casa_id = public\.current_user_house_id\(\)/);
 assert.match(sql,/'\^comprobantes\/' \|\| \(select auth\.uid\(\)\)::text/);
 assert.doesNotMatch(sql,/grant (insert|update|delete)[^;]*reportes_pago/i);
});

test("pantallas: pestañas en Cuotas, scripts y terminación en métodos de pago",()=>{
 assert.match(secciones,/id:"reportar",label:"📤 Reportar pago",roles:\["residente"\],anchor:"reportePagoForm"/);
 assert.match(secciones,/id:"reportados",label:"📥 Pagos reportados",roles:\["admin","owner"\],anchor:"reportesPagoAdmin"/);
 const cuotas=html.slice(html.indexOf('<section id="cuotas">'),html.indexOf('<section id="pagos">'));
 assert.match(cuotas,/id="reportePagoCard"/);
 assert.match(cuotas,/id="reportesPagoCard"/);
 assert.match(html,/comprobante-ocr\.js\?v=\d+/);
 assert.match(html,/reporte-pago\.js\?v=\d+/);
 assert.match(html,/id="mpTerminaciones"/);
 assert.match(html,/insert\(\{nombre,banco,beneficiario,numero_cuenta,descripcion,instrucciones,terminaciones,/);
 assert.match(html,/'pago_reportado','pago_reporte_rechazado'/);
});

function entorno({rol="residente",reportes=[]}={}){
 const els={};
 const el=id=>els[id]??=({id,value:"",textContent:"",innerHTML:"",hidden:false,disabled:false,files:[],addEventListener(){}});
 ["reportePagoForm","rpCuotas","rpMetodo","rpSinCuentas","rpArchivo","rpEscaneo","rpVista","rpDatos","rpFolio","rpMonto","rpTerminacion","rpFecha",
  "rpFolioNota","rpMontoNota","rpTerminacionNota","rpFechaNota","rpValidacion","rpEnviar","rpMisReportes",
  "reportesPagoAdmin","reportesPagoHistorial","reportesPagoHistorialN","reportesPagoAviso"].forEach(el);
 const llamadas=[];const contador=[];
 const ctx={console,Intl,Number,String,Math,Date,Array,Set,Map,Promise,JSON,Object,
  profile:{rol,casa_id:"c1"},user:{id:"u1"},casaNumero:()=>"12",
  cuotas:[{id:1,casa_id:"c1",concepto:"Nov",monto:600,vencimiento:"2026-11-10",estado:"pendiente"},
   {id:2,casa_id:"c1",concepto:"Dic",monto:600,vencimiento:"2026-12-10",estado:"pendiente"},
   {id:3,casa_id:"c1",concepto:"Pagada",monto:600,estado:"pagada"}],
  cuotasArchivadas:[],pagos:[{cuota_id:2,monto:100}],profiles:[{id:"u1",nombre:"Ana <b>"}],
  metodosPago:[{id:7,nombre:"BBVA",activo:true,terminaciones:["4821"]},{id:8,nombre:"Efectivo",activo:true,terminaciones:[]}],
  sb:{from:()=>({select(){return this},order(){return this},limit:async()=>({data:reportes,error:null})}),
   rpc:async(f,a)=>{llamadas.push([f,a]);return{data:{ok:true},error:null};}},
  document:{readyState:"complete",getElementById:id=>els[id]??null,querySelectorAll:()=>[],addEventListener(){}},
  cuotasSeccionesContador:(t,n)=>contador.push([t,n])
 };
 ctx.window=ctx;ctx.globalThis=ctx;
 vm.createContext(ctx);
 vm.runInContext(js,ctx);
 return {ctx,els,llamadas,contador};
}

test("residente: cuotas con saldo, cuentas con terminación y reportes propios",async()=>{
 const {ctx,els}=entorno({reportes:[{id:"r1",casa_id:"c1",residente_id:"u1",cuota_ids:[1],metodo_nombre:"BBVA",folio:"F<1>",monto:600,terminacion:"4821",estado:"pendiente",created_at:"2026-12-14T10:00:00Z"}]});
 await ctx.reportePagoCargar();
 assert.match(els.rpCuotas.innerHTML,/Nov.*ya reportada, en revisión/s);
 assert.match(els.rpCuotas.innerHTML,/Dic<\/b> · \$500\.00/);
 assert.doesNotMatch(els.rpCuotas.innerHTML,/Pagada/);
 assert.match(els.rpMetodo.innerHTML,/BBVA · termina en 4821/);
 assert.doesNotMatch(els.rpMetodo.innerHTML,/Efectivo/);
 assert.equal(els.rpMetodo.value,"7");
 assert.match(els.rpMisReportes.innerHTML,/En revisión/);
 assert.match(els.rpMisReportes.innerHTML,/F&lt;1&gt;/);
 assert.match(els.rpMisReportes.innerHTML,/Cancelar reporte/);
 assert.equal(els.rpEnviar.disabled,true);
});

test("administración: pendientes, contador, aviso de cuentas sin terminación y escape",async()=>{
 const {ctx,els,contador}=entorno({rol:"admin",reportes:[
  {id:"r2",casa_id:"c1",residente_id:"u1",cuota_ids:[1,2],metodo_pago_id:7,metodo_nombre:"BBVA",folio:"X1",monto:1100,terminacion:"4821",estado:"pendiente",editado_manual:true,detectado:{monto:"1500",folio:"X1",terminacion:"4821"},created_at:"2026-12-14T10:00:00Z"},
  {id:"r3",casa_id:"c1",residente_id:"u1",cuota_ids:[1],metodo_pago_id:7,metodo_nombre:"BBVA",folio:"X2",monto:600,terminacion:"4821",estado:"rechazado",motivo_rechazo:"<script>",created_at:"2026-12-13T10:00:00Z"}]});
 await ctx.reportePagoCargar();
 assert.match(els.reportesPagoAdmin.innerHTML,/Casa 12 · \$1,100\.00/);
 assert.match(els.reportesPagoAdmin.innerHTML,/Ana &lt;b&gt;/);
 assert.match(els.reportesPagoAdmin.innerHTML,/monto leído: \$1,500\.00/);
 assert.match(els.reportesPagoAdmin.innerHTML,/Aprobar y registrar pago/);
 assert.doesNotMatch(els.reportesPagoAdmin.innerHTML,/X2/);
 assert.match(els.reportesPagoHistorial.innerHTML,/&lt;script&gt;/);
 assert.match(els.reportesPagoAviso.innerHTML,/1 método\(s\) de pago activos no tienen terminación/);
 assert.deepEqual(contador.at(-1),["reportados",1]);
});
