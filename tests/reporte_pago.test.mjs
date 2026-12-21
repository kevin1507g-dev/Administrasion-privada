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
 // Mercado Pago Wallet (captura real): el "#" del comprobante se leyó como "+1".
 mpWallet:"ES o | WALLET\n\nComprobante de transferencia\n20/diciembre/2026 a las 20:34.\n\n$ 10 MXN\n\nOrigen y destino\n<S Kevin Emiliano Mendoza\n\nMercado Pago Wallet\nCLABE: *+**1717\n\n+ Kevin gomez\nSANTANDER\nCLABE: ****6417\n\nComprobante\n+1196563791058\n\nProtegemos tu dinero en\ncada paso\n",
 // Mismo comprobante leído con "spa+eng" (el "#" sale bien).
 mpWalletEng:"Co\nES ELS ACO | wares\n\nComprobante de transferencia\n20/diciembre/2026 a las 20:34.\n\n$ 10 MXN\n\nOrigen y destino\n<S Kevin Emiliano Mendoza\n\nMercado Pago Wallet\nCLABE: ****1717\n\n+ Kevin gomez\nSANTANDER\nCLABE: ****6417\n\nComprobante\n#196563791058\n\nProtegemos tu dinero en\ncada paso\n\nSeguridad de Mercado Pago\n",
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

test("Mercado Pago Wallet: comprobante #, monto en MXN y fecha con diagonales",()=>{
 const opMp={terminaciones:["6417"],montos:[]};
 const d=comprobanteExtraer(OCR.mpWallet,opMp);
 assert.equal(d.folio,"196563791058");
 assert.equal(d.folioDudoso,true,"el # mal leído se marca para confirmar");
 assert.equal(d.monto,10);
 assert.equal(d.fecha,"2026-12-20");
 assert.equal(d.terminacion,"6417");
 const limpio=comprobanteExtraer(OCR.mpWallet.replace("+1196","#196").replace("$ 10","S 10"),opMp);
 assert.equal(limpio.folio,"196563791058");
 assert.equal(limpio.folioDudoso,false);
 assert.equal(limpio.monto,10,"sin $ legible se toma el importe con MXN");
 assert.equal(comprobanteExtraer(OCR.santander,op).folioDudoso,false);
 assert.match(js,/folioDudoso/);
 assert.match(html,/comprobante-ocr\.js\?v=3/);
});

test("lector spa+eng: folio de Mercado Pago con # y monto con o sin $/MXN/pesos",()=>{
 const d=comprobanteExtraer(OCR.mpWalletEng,{terminaciones:["6417"],montos:[]});
 assert.equal(d.folio,"196563791058");
 assert.equal(d.folioDudoso,false);
 assert.equal(d.monto,10);
 assert.equal(d.fecha,"2026-12-20");
 assert.match(leer("comprobante-ocr.js"),/createWorker\("spa\+eng"/);
 for(const [txt,v] of [["Total\n10",10],["Monto:\n$10",10],["Pagaste 10 pesos",10],["Importe 1,250.50 M.N.",1250.5],["Comisión\n15",null]])
  assert.equal(comprobanteExtraer(txt,{}).monto,v,txt);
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

const sqlAuto=leer("database/reportes_pago_auto_20261214.sql");

test("SQL v2: aprobación automática, adelantos, folio repetido y reversión",()=>{
 assert.match(sqlAuto,/v_estado := case when v_editado then 'pendiente' else 'aprobado' end/);
 assert.match(sqlAuto,/'Folio repetido: ya se usó en otro pago o reporte\.'/);
 assert.match(sqlAuto,/rechazo_auto, revisado_el\)/);
 assert.match(sqlAuto,/coalesce\(array_length\(a_per, 1\), 0\) < 24/);
 assert.match(sqlAuto,/update public\.casas set pagado_hasta = v_nuevo_ph/);
 assert.match(sqlAuto,/if v_actor\.rol <> 'owner' then/);
 assert.match(sqlAuto,/delete from public\.pagos where id = any/);
 assert.match(sqlAuto,/update public\.casas set pagado_hasta = v_ant/);
 assert.match(sqlAuto,/app\.reporte_pago_silencio/);
 assert.match(sqlAuto,/revoke all on function access_private\.reporte_pago_aplicar\([^)]*\) from public, anon, authenticated/);
 // folio de pagos repartidos "(1/3)" también cuenta como usado
 assert.match(sqlAuto,/regexp_replace\(coalesce\(referencia,''\), ' \\\(\[0-9\]\+\/\[0-9\]\+\\\)\$', ''\)/);
});

function entorno({rol="residente",reportes=[],resumen={deuda:1100,cuota_mensual:600,pagado_hasta:null}}={}){
 const els={};
 const el=id=>els[id]??=({id,value:"",textContent:"",innerHTML:"",hidden:false,disabled:false,files:[],addEventListener(){}});
 ["reportePagoForm","rpCuotas","rpMetodo","rpSinCuentas","rpArchivo","rpEscaneo","rpVista","rpDatos","rpFolio","rpMonto","rpTerminacion","rpFecha",
  "rpFolioNota","rpMontoNota","rpTerminacionNota","rpFechaNota","rpValidacion","rpEnviar","rpMisReportes",
  "reportesPagoAdmin","reportesPagoAprobados","reportesPagoAprobadosN","reportesPagoHistorial","reportesPagoHistorialN","reportesPagoAviso"].forEach(el);
 const llamadas=[];const contador=[];
 const ctx={console,Intl,Number,String,Math,Date,Array,Set,Map,Promise,JSON,Object,
  profile:{rol,casa_id:"c1"},user:{id:"u1"},casaNumero:()=>"12",
  cuotas:[{id:1,casa_id:"c1",concepto:"Nov",monto:600,vencimiento:"2026-11-10",estado:"pendiente"},
   {id:2,casa_id:"c1",concepto:"Dic",monto:600,vencimiento:"2026-12-10",estado:"pendiente"},
   {id:3,casa_id:"c1",concepto:"Pagada",monto:600,estado:"pagada"}],
  cuotasArchivadas:[],pagos:[{cuota_id:2,monto:100}],profiles:[{id:"u1",nombre:"Ana <b>"}],
  metodosPago:[{id:7,nombre:"BBVA",activo:true,terminaciones:["4821"]},{id:8,nombre:"Efectivo",activo:true,terminaciones:[]}],
  sb:{from:()=>({select(){return this},order(){return this},limit:async()=>({data:reportes,error:null})}),
   rpc:async(f,a)=>{llamadas.push([f,a]);return f==="reporte_pago_resumen"?{data:resumen,error:null}:{data:{ok:true},error:null};}},
  document:{readyState:"complete",getElementById:id=>els[id]??null,querySelectorAll:()=>[],addEventListener(){}},
  cuotasSeccionesContador:(t,n)=>contador.push([t,n])
 };
 ctx.window=ctx;ctx.globalThis=ctx;
 vm.createContext(ctx);
 vm.runInContext(js,ctx);
 return {ctx,els,llamadas,contador};
}

test("residente: deuda, mensualidad, cuentas con terminación y reportes propios",async()=>{
 const {ctx,els}=entorno({reportes:[
  {id:"r1",casa_id:"c1",residente_id:"u1",cuota_ids:[],metodo_nombre:"BBVA",folio:"F<1>",monto:600,terminacion:"4821",estado:"pendiente",created_at:"2026-12-14T10:00:00Z"},
  {id:"r2",casa_id:"c1",residente_id:"u1",cuota_ids:[],metodo_nombre:"BBVA",folio:"F2",monto:1300,terminacion:"4821",estado:"aprobado",aprobado_auto:true,
   aplicacion:{pagos_deuda:[{concepto:"Nov",monto:600}],adelantos:[{periodo:"2027-01-01",monto:600,completo:true},{periodo:"2027-02-01",monto:100,completo:false}],pagado_hasta_anterior:null,pagado_hasta_nuevo:"2027-01-31"},created_at:"2026-12-13T10:00:00Z"}]});
 await ctx.reportePagoCargar();
 assert.match(els.rpCuotas.innerHTML,/Tu deuda actual<\/span><br><b class="rp-total">\$1,100\.00/);
 assert.match(els.rpCuotas.innerHTML,/Mensualidad<\/span><br><b>\$600\.00/);
 assert.match(els.rpCuotas.innerHTML,/Dic · \$500\.00/);
 assert.doesNotMatch(els.rpCuotas.innerHTML,/Pagada/);
 assert.match(els.rpMetodo.innerHTML,/BBVA · termina en 4821/);
 assert.doesNotMatch(els.rpMetodo.innerHTML,/Efectivo/);
 assert.equal(els.rpMetodo.value,"7");
 assert.match(els.rpMisReportes.innerHTML,/En revisión/);
 assert.match(els.rpMisReportes.innerHTML,/F&lt;1&gt;/);
 assert.match(els.rpMisReportes.innerHTML,/Cancelar reporte/);
 assert.match(els.rpMisReportes.innerHTML,/Aprobado automáticamente/);
 assert.match(els.rpMisReportes.innerHTML,/Mensualidades adelantadas: enero de 2027, febrero de 2027 \(abono \$100\.00\)/);
 assert.equal(els.rpEnviar.disabled,true);
});

test("vista previa: liquida deuda, adelanta mensualidades y rechaza excedentes",async()=>{
 const {ctx}=entorno();
 await ctx.reportePagoCargar();
 let p=ctx.reportePagoPlan(1100);
 assert.deepEqual([p.aDeuda,p.completos,p.parcial,p.sobra],[1100,0,0,0]);
 p=ctx.reportePagoPlan(2900);
 assert.deepEqual([p.aDeuda,p.completos,p.parcial,p.sobra],[1100,3,0,0]);
 p=ctx.reportePagoPlan(2000);
 assert.deepEqual([p.aDeuda,p.completos,p.parcial,p.sobra],[1100,1,300,0]);
 p=ctx.reportePagoPlan(1100+600*30);
 assert.equal(p.completos,24);
 assert.ok(p.sobra>0);
 const sin=entorno({resumen:{deuda:300,cuota_mensual:null}});
 await sin.ctx.reportePagoCargar();
 assert.equal(sin.ctx.reportePagoPlan(500).sobra,200);
});

test("administración: por revisar, aprobados con detalle y revertir solo Owner",async()=>{
 const reportes=[
  {id:"r2",casa_id:"c1",residente_id:"u1",cuota_ids:[],metodo_pago_id:7,metodo_nombre:"BBVA",folio:"X1",monto:1100,terminacion:"4821",estado:"pendiente",editado_manual:true,detectado:{monto:"1500",folio:"X1",terminacion:"4821"},created_at:"2026-12-14T10:00:00Z"},
  {id:"r4",casa_id:"c1",residente_id:"u1",cuota_ids:[],metodo_pago_id:7,metodo_nombre:"BBVA",folio:"X4",monto:1200,terminacion:"4821",estado:"aprobado",aprobado_auto:true,
   aplicacion:{pagos_deuda:[],adelantos:[{periodo:"2027-01-01",monto:600,completo:true},{periodo:"2027-02-01",monto:600,completo:true}],pagado_hasta_anterior:null,pagado_hasta_nuevo:"2027-02-28"},created_at:"2026-12-13T10:00:00Z"},
  {id:"r3",casa_id:"c1",residente_id:"u1",cuota_ids:[],metodo_pago_id:7,metodo_nombre:"BBVA",folio:"X2",monto:600,terminacion:"4821",estado:"rechazado",rechazo_auto:true,motivo_rechazo:"<script>",created_at:"2026-12-13T10:00:00Z"}];
 const {ctx,els,contador}=entorno({rol:"admin",reportes});
 await ctx.reportePagoCargar();
 assert.match(els.reportesPagoAdmin.innerHTML,/Casa 12 · \$1,100\.00/);
 assert.match(els.reportesPagoAdmin.innerHTML,/Ana &lt;b&gt;/);
 assert.match(els.reportesPagoAdmin.innerHTML,/monto leído: \$1,500\.00/);
 assert.match(els.reportesPagoAdmin.innerHTML,/Aprobar y registrar pago/);
 assert.match(els.reportesPagoAprobados.innerHTML,/Aprobado automáticamente/);
 assert.match(els.reportesPagoAprobados.innerHTML,/Cubierto hasta 28 feb 2027/);
 assert.doesNotMatch(els.reportesPagoAprobados.innerHTML,/revertir pago/);
 assert.match(els.reportesPagoAprobados.innerHTML,/pide a Sistema Admin/);
 assert.match(els.reportesPagoHistorial.innerHTML,/Rechazado automáticamente/);
 assert.match(els.reportesPagoHistorial.innerHTML,/&lt;script&gt;/);
 assert.match(els.reportesPagoAviso.innerHTML,/1 método\(s\) de pago activos no tienen terminación/);
 assert.deepEqual(contador.at(-1),["reportados",1]);
 const o=entorno({rol:"owner",reportes});
 await o.ctx.reportePagoCargar();
 assert.match(o.els.reportesPagoAprobados.innerHTML,/Rechazar y revertir pago/);
});
