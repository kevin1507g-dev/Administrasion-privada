// Documentos oficiales: todo lo que se descarga sale con marca de agua, sello oficial y folio verificable.
import assert from "node:assert/strict";
import {readFileSync,existsSync} from "node:fs";
import {createHash,webcrypto} from "node:crypto";
import {createRequire} from "node:module";
const require=createRequire(import.meta.url);
const leer=f=>readFileSync(new URL("../"+f,import.meta.url),"utf8");
if(!globalThis.crypto)globalThis.crypto=webcrypto;
const D=require("../documentos-oficiales.js");

// ---------- Folio ----------
assert.equal(D.nuevoFolio(new Uint8Array(12)),"PVB-AAAA-AAAA-AAAA");
assert.equal(D.nuevoFolio(new Uint8Array([31,30,29,28,0,1,2,3,8,13,23,24])),"PVB-9876-ABCD-JPZ2");
const vistos=new Set();
for(let i=0;i<2000;i++){
 const f=D.nuevoFolio();
 assert.match(f,D.RX_FOLIO,f);
 assert.doesNotMatch(f.slice(4),/[01IO]/,"sin caracteres que se confunden");
 vistos.add(f);
}
assert.equal(vistos.size,2000,"los folios no se repiten");

// ---------- Huella ----------
assert.equal(D.canonico({b:1,a:[{d:2,c:null}],z:undefined}),'{"a":[{"c":null,"d":2}],"b":1}',"llaves ordenadas: mismo contenido, misma huella");
assert.equal(D.canonico({a:1,b:2}),D.canonico({b:2,a:1}));
const h=await D.sha256(D.canonico({periodo:"Diciembre",total:1500.5}));
assert.equal(h,createHash("sha256").update('{"periodo":"Diciembre","total":1500.5}').digest("hex"));
assert.equal(D.huellaCorta(h),h.slice(0,16).toUpperCase().replace(/(.{4})(?=.)/g,"$1 "));

// ---------- Resumen público y textos ----------
const r=D.limpiarResumen({Periodo:"Dic",Total:12,Objeto:{a:1},Lista:[1],Largo:"x".repeat(300),a:1,b:2,c:3,d:4,e:5,f:6});
assert.deepEqual(Object.keys(r),["Periodo","Total","Largo","a","b","c"],"se revisan solo las primeras 8 entradas (igual que el servidor); objetos y listas fuera");
assert.equal(r.Total,"12");assert.equal(r.Largo.length,120);
assert.equal(D.textoPdf("🧾 Gastos − luz 🏠"),"Gastos - luz","emojis fuera y signo menos compatible con el PDF");
assert.equal(D.textoPdf("Jardinería · “ok” — 50%"),"Jardinería · “ok” — 50%");
assert.equal(D.nombreArchivo("Reporte de finanzas · Diciembre/2026"),"Reporte_de_finanzas_Diciembre_2026");

// ---------- Módulo ----------
const js=leer("documentos-oficiales.js");
assert.match(js,/sb\.rpc\("documento_oficial_registrar"/,"cada documento se registra en el servidor");
assert.match(js,/registrado\?url:null,qr:registrado\?qrPng\(url\):null/,"sin registro no hay QR ni enlace de verificación");
assert.match(js,/Sin verificación en línea/);
assert.match(js,/pdfMarcaAgua/);assert.match(js,/addBackgroundImage\(img\.fondo\)/,"Excel con marca de agua de fondo");
assert.match(js,/ws\.protect\(/,"las hojas de Excel van protegidas");
assert.match(js,/"\.\/vendor\/exceljs-4\.4\.0\.min\.js"/,"ExcelJS se carga desde el repositorio, solo al descargar");
assert.doesNotMatch(js,/localStorage|sessionStorage/);
assert.doesNotMatch(js,/console\.(log|info)\(/,"no registra datos en la consola");
assert.equal(createHash("sha256").update(readFileSync(new URL("../vendor/exceljs-4.4.0.min.js",import.meta.url))).digest("hex"),
 "7e49da68588e250dbb8bba190d2caa8ab3787cc0284bda1d8b2f805c4df742c9","ExcelJS 4.4.0 sin cambios (npm)");
assert.ok(existsSync(new URL("../vendor/exceljs-LICENSE.md",import.meta.url)));
const sello=leer("sello-beteles.svg");
assert.match(sello,/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="400" height="400"/);
for(const t of ["PRIVADA VALLE DE LOS BETELES","ADMINISTRACIÓN RESIDENCIAL","SELLO OFICIAL","DOCUMENTO AUTÉNTICO"])assert.ok(sello.includes(t),t);
assert.doesNotMatch(sello,/<script|href="http|xlink:href="http/,"el sello no carga nada externo");

// ---------- Página ----------
const html=leer("index.html");
const pos=n=>html.indexOf(n);
assert.ok(pos("documentos-oficiales.js?v=1")>0&&pos("documentos-oficiales.js")<pos("disciplina.js")&&pos("documentos-oficiales.js")<pos("finanzas.js?v=2"));
assert.match(html,/documentos-oficiales\.css\?v=1/);
// Finanzas: PDF y Excel en lugar del CSV.
const fin=leer("finanzas.js");
new Function(fin);
assert.doesNotMatch(fin,/finCsv|descargarCsv|text\/csv/);
assert.match(fin,/id="finPdf">📄 Descargar PDF/);assert.match(fin,/id="finExcel">📊 Descargar Excel/);
assert.match(fin,/D\.emitir\(\{tipo:"finanzas"/);assert.match(fin,/D\.pdfReporte\(/);assert.match(fin,/await D\.excel\(/);
assert.match(fin,/\.cerrar\(e,\{firma:/,"el PDF cierra con firma, sello y marca de agua");
for(const hoja of ["Resumen","Movimientos","Por mes","Casas con saldo","Financiamientos"])assert.ok(fin.includes('nombre:"'+hoja+'"'),hoja);
assert.doesNotMatch(fin.slice(fin.indexOf("resumen:{\"Periodo\""),fin.indexOf("resumen:{\"Periodo\"")+300),/nombre|telefono|casa\b/i,"el resumen público no lleva datos personales");
// Reporte general, aclaración, incidentes, QR e impresión.
assert.doesNotMatch(html,/XLSX\.writeFile\(wb,`Administracion_Residencial/);
assert.match(html,/D\.emitir\(\{tipo:'reporte_general'/);assert.match(html,/D\.excel\(\{archivo:'Administracion_Residencial_'/);
assert.match(html,/D\.emitir\(\{tipo:'aclaracion_gastos'/);assert.doesNotMatch(html,/Imprimir \/ Guardar como PDF/);
assert.match(html,/owner_notify_clarification_generated/,"se sigue avisando a Sistema Admin de la aclaración");
assert.match(html,/D\.emitir\(\{tipo:'incidente'/);assert.match(html,/D\.pdfAutenticidad\(doc,emision,rec,margin,y,maxW\)/);assert.match(html,/D\.pdfMarcaAgua\(doc,rec\)/);
assert.match(html,/pdf=await documentoPDFDeIncidente\(incidenteActualId\)/);assert.match(html,/NotAllowedError/);
assert.match(html,/D\.emitir\(\{tipo:'qr_portero'/);assert.match(html,/D\.tarjetaQr\(/);
assert.match(html,/onclick="imprimirPantallaOficial\(\)">🖨️ Imprimir pantalla/);assert.match(html,/class="doc-impresion-pie"/);
const disc=leer("disciplina.js");
new Function(disc);
assert.match(disc,/D\.emitir\(\{tipo:'aviso_disciplina'/);
assert.match(disc,/addImage\(rec\.sello,'PNG'/,"plantilla: sello oficial estampado");
assert.match(disc,/D\.pdfAutenticidad\(doc,emision,rec,9,y,192\)/,"diseño alterno: recuadro de autenticidad");
assert.equal((disc.match(/D\.pdfPieFolio\(/g)||[]).length,2,"folio en el pie de ambos diseños");

// ---------- Verificación pública ----------
const ver=leer("verificar.html");
assert.match(ver,/sb\.rpc\('documento_oficial_verificar',\{p_folio:folio\}\)/);
assert.match(ver,/persistSession:false/);
assert.doesNotMatch(ver,/innerHTML\s*=/,"los datos se pintan con textContent");
assert.match(ver,/<meta name="robots" content="noindex">/);

// ---------- Migración ----------
const sql=leer("database/documentos_oficiales_20261229.sql");
assert.match(sql,/revoke all on access_private\.documentos_oficiales from public,anon,authenticated/);
assert.match(sql,/revoke all on function public\.documento_oficial_registrar\(text,text,text,text,jsonb\) from public,anon;\ngrant execute on function public\.documento_oficial_registrar\(text,text,text,text,jsonb\) to authenticated;/);
assert.match(sql,/grant execute on function public\.documento_oficial_verificar\(text\) to anon,authenticated;/);
assert.equal((sql.match(/security definer set search_path=''/g)||[]).length,2);
assert.match(sql,/rol in \('owner','admin'\)/);
assert.doesNotMatch(sql.slice(sql.indexOf("documento_oficial_verificar(p_folio")),/'emitido_por',d\.emitido_por\b|nombre/,"la verificación no expone quién es la persona");
console.log("documentos_oficiales: ok");
