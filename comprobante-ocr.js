// Lectura de comprobantes de pago (fotos, capturas o PDF de bancos y tiendas en México).
// Todo corre en el navegador del residente: el comprobante no se envía a ningún servicio externo.
// comprobanteExtraer(texto, opciones) es una función pura (probada en tests/reporte_pago.test.mjs).
(()=>{
 "use strict";
 const TESSERACT_URL="https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js";
 const PDFJS_URL="https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js";
 const PDFJS_WORKER="https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js";
 const MESES={ene:1,enero:1,feb:2,febrero:2,mar:3,marzo:3,abr:4,abril:4,may:5,mayo:5,jun:6,junio:6,jul:7,julio:7,
  ago:8,agosto:8,sep:9,sept:9,septiembre:9,set:9,oct:10,octubre:10,nov:11,noviembre:11,dic:12,diciembre:12};

 const sinAcentos=s=>String(s||"").normalize("NFD").replace(/[̀-ͯ]/g,"");
 // OCR confunde letras con números dentro de cifras: O→0, l/I/|→1, S→5, B→8.
 const digitos=s=>String(s).replace(/[Oo]/g,"0").replace(/[lI|]/g,"1").replace(/S/g,"5").replace(/B/g,"8");

 function numero(txt){
  let s=digitos(txt).replace(/\s+/g,"").replace(/^\$/,"");
  // 1,500.00 | 1.500,00 | 1500.00 | 1500,00 | 1,500
  if(/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(s))s=s.replace(/,/g,"");
  else if(/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(s))s=s.replace(/\./g,"").replace(",",".");
  else if(/^\d+,\d{2}$/.test(s))s=s.replace(",",".");
  if(!/^\d+(\.\d{1,2})?$/.test(s))return null;
  const n=Math.round(Number(s)*100)/100;
  return n>0&&n<1000000?n:null;
 }

 function montos(lineas){
  const out=[];
  const re=/(\$\s?)?([0-9OlI|S]{1,3}(?:[,.][0-9O]{3})+(?:[.,][0-9O]{2})?|[0-9OlI]+[.,][0-9O]{2})(?![0-9])/g;
  const clave=/(importe|monto|cantidad|total|pagaste|enviaste|transferiste|depositaste|abono|pago de|valor|transferencia por)/;
  const malo=/(comision|iva|saldo|disponible|limite|cashback|propina)/;
  lineas.forEach((l,i)=>{
   const n=sinAcentos(l).toLowerCase();
   const previa=i>0?sinAcentos(lineas[i-1]).toLowerCase():"";
   let m;re.lastIndex=0;
   while((m=re.exec(l))){
    const v=numero(m[2]);
    if(v==null)continue;
    let p=0;
    if(m[1])p+=2;
    if(clave.test(n))p+=4; else if(clave.test(previa)&&!/[0-9]/.test(previa))p+=3;
    if(malo.test(n))p-=5;
    if(/(mxn|pesos|m\.n\.)/.test(n))p+=1;
    out.push({valor:v,p,linea:i});
   }
   // "$600" sin decimales.
   const entero=/\$\s?([0-9]{1,6})(?![0-9.,])/g;
   while((m=entero.exec(l))){
    const v=numero(m[1]);
    if(v==null)continue;
    let p=1;
    if(clave.test(n))p+=4; else if(clave.test(previa)&&!/[0-9]/.test(previa))p+=3;
    if(malo.test(n))p-=5;
    out.push({valor:v,p,linea:i});
   }
   // "10 MXN" / "S 10 MXN": importe con moneda pero sin "$" legible (Mercado Pago lo pone en grande).
   const moneda=/(?:^|[\s$S])([0-9]{1,6}(?:[.,][0-9]{2})?)\s*(?:mxn|pesos|m\.n\.)/gi;
   while((m=moneda.exec(l))){
    const v=numero(m[1]);
    if(v==null||out.some(x=>x.linea===i&&x.valor===v))continue;
    let p=2;
    if(clave.test(n))p+=4; else if(clave.test(previa)&&!/[0-9]/.test(previa))p+=3;
    if(malo.test(n))p-=5;
    out.push({valor:v,p,linea:i});
   }
   // Renglón que solo trae la cifra, debajo de "Monto", "Total", "Importe"…
   const solo=l.match(/^\s*([0-9]{1,6}(?:[.,][0-9]{2})?)\s*$/);
   if(solo&&clave.test(previa)&&!/[0-9]/.test(previa)&&!malo.test(previa)){
    const v=numero(solo[1]);
    if(v!=null)out.push({valor:v,p:4,linea:i});
   }
  });
  return out.sort((a,b)=>b.p-a.p||b.valor-a.valor);
 }

 const ETIQUETAS_FOLIO=[
  [/clave\s*de\s*rastreo/,10],[/\bfolio(\s*(de)?\s*(operacion|pago|transaccion|spei|fiscal))?\b/,9],
  [/(numero|num|no)\.?\s*de\s*(operacion|transaccion|movimiento)/,8],[/\b(operacion|transaccion|movimiento)\s*(no|num|numero|#|id)?\b/,6],
  [/(numero|num|no)\.?\s*de\s*autorizacion|\bautorizacion\b|\bcodigo\s*de\s*autorizacion/,7],
  [/\b(id|codigo)\s*(de\s*)?(transaccion|operacion|pago)\b/,7],[/\b(numero\s*de\s*)?referencia(\s*numerica)?\b/,4],[/\bticket\b/,5],
  // Mercado Pago: "Comprobante" y debajo "#196563791058" (no "Comprobante de transferencia").
  [/^(numero\s*de\s*)?comprobante\s*(no\.?|num\.?|#)?\s*(?!de\b|electronico|\()/,5]
 ];
 function folios(lineas){
  const out=[];
  const token=/([A-Z0-9][A-Z0-9\-]{3,38}[A-Z0-9])/gi;
  lineas.forEach((l,i)=>{
   const n=sinAcentos(l).toLowerCase();
   for(const [re,peso] of ETIQUETAS_FOLIO){
    const m=n.match(re);
    if(!m)continue;
    // Valor en la misma línea (después de la etiqueta) o en la siguiente.
    const resto=l.slice(m.index+m[0].length).replace(/^[\s:#.\-]+/,"");
    const candidatos=[[resto,0],[lineas[i+1]||"",1]];
    for(const [txt,salto] of candidatos){
     token.lastIndex=0;
     const t=[...String(txt).matchAll(token)].find(x=>/[0-9]/.test(x[1])&&!/^(de|la|el|por)$/i.test(x[1]));
     if(t){
      // Un símbolo pegado antes del número ("#", que el OCR suele leer como "+1", "4" o "H")
      // vuelve dudoso el primer dígito: se pide confirmar el folio.
      const antes=String(txt).slice(0,t.index).trim();
      let valor=t[1].toUpperCase(),dudoso=false;
      if(/[+*]$/.test(antes)){dudoso=true;if(/^1\d{9,}$/.test(valor))valor=valor.slice(1);}
      else if(!antes.endsWith("#")&&t.index===0&&peso===5&&/^[H4]\d{9,}$/.test(valor))dudoso=true;
      out.push({valor,p:peso-salto,linea:i,dudoso});break;
     }
    }
    break;
   }
  });
  return out.sort((a,b)=>b.p-a.p);
 }

 function terminaciones(lineas){
  const out=[];
  const add=(v,p,i)=>{if(/^\d{4}$/.test(v))out.push({valor:v,p,linea:i});};
  const etiquetaFolio=/(folio|rastreo|operacion|referencia|autorizacion|transaccion|ticket|movimiento)/;
  const etiquetaCuenta=/(cuenta|tarjeta|clabe|card|destino|beneficiario|abono a|depositaste a|enviado a|deposito a)/;
  lineas.forEach((l,i)=>{
   const n=sinAcentos(l).toLowerCase();
   const d=digitos(l);
   const dn=sinAcentos(d).toLowerCase();
   const esFolio=etiquetaFolio.test(n)&&!etiquetaCuenta.test(n);
   let p=0;
   if(/(destino|beneficiario|para|abono a|depositaste a|enviado a|recibe|deposito a)/.test(n))p+=3;
   if(/(origen|cargo|desde|pagaste con|tu cuenta)/.test(n))p-=3;
   let m;
   const enmasc=/(?:[*•·xX]\s?){2,}\s?-?\s?(\d{4})(?!\d)/g;
   while((m=enmasc.exec(d)))add(m[1],p+4,i);
   const termina=/termina(?:cion|da)?\s*(?:en)?\s*:?\s*(\d{4})(?!\d)/g;
   while((m=termina.exec(dn)))add(m[1],p+5,i);
   if(!esFolio){
    // CLABE (18) o tarjeta (16) completas: últimos 4 dígitos. Cuenta (10-11) solo con etiqueta.
    const largo=/(?<!\d)(\d[\d ]{9,22}\d)(?!\d)/g;
    while((m=largo.exec(d))){
     const solo=m[1].replace(/ /g,"");
     if(solo.length===18||solo.length===16)add(solo.slice(-4),p+3,i);
     else if((solo.length===10||solo.length===11)&&etiquetaCuenta.test(n))add(solo.slice(-4),p+1,i);
    }
   }
   // Renglón de cuenta/tarjeta que termina en 4 dígitos: "Cuenta destino •••• 4821"
   // (el OCR suele convertir los puntos o asteriscos en letras).
   if(etiquetaCuenta.test(n)&&!esFolio){
    const fin=d.match(/(?<![\d.,])(\d{4})\s*$/);
    if(fin)add(fin[1],p+3,i);
   }
  });
  return out.sort((a,b)=>b.p-a.p);
 }

 function fechas(lineas){
  const out=[];
  const hoy=new Date();
  const valida=(a,m,d)=>{
   if(a<100)a+=2000;
   const f=new Date(Date.UTC(a,m-1,d));
   if(f.getUTCMonth()!==m-1||f.getUTCDate()!==d)return null;
   if(f>new Date(hoy.getTime()+2*86400000)||a<hoy.getFullYear()-2)return null;
   return f.toISOString().slice(0,10);
  };
  lineas.forEach((l,i)=>{
   const n=sinAcentos(l).toLowerCase();
   const p=/(fecha|aplicacion|operacion|realizad|pagad)/.test(n)?2:0;
   let m;
   const num=/(?<!\d)(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})(?!\d)/g;
   while((m=num.exec(n))){const f=valida(+m[3],+m[2],+m[1]);if(f)out.push({valor:f,p,linea:i});}
   const iso=/(?<!\d)(20\d{2})-(\d{2})-(\d{2})(?!\d)/g;
   while((m=iso.exec(n))){const f=valida(+m[1],+m[2],+m[3]);if(f)out.push({valor:f,p,linea:i});}
   const texto=/(?<!\d)(\d{1,2})\s*[\/\-.]?\s*(?:de\s*)?([a-z]{3,10})\.?\s*[\/\-.]?\s*(?:de\s*|del\s*)?(\d{2,4})(?!\d)/g;
   while((m=texto.exec(n))){
    const mes=MESES[m[2]];
    if(mes){const f=valida(+m[3],mes,+m[1]);if(f)out.push({valor:f,p:p+1,linea:i});}
   }
  });
  return out.sort((a,b)=>b.p-a.p);
 }

 // opciones.terminaciones: las registradas por la administración (preferirlas si aparecen).
 // opciones.montos: saldos esperados (preferir un importe que coincida).
 function comprobanteExtraer(texto,opciones={}){
  const lineas=String(texto||"").split(/\r?\n/).map(x=>x.replace(/\s+/g," ").trim()).filter(Boolean);
  const conocidas=(opciones.terminaciones||[]).map(String);
  const esperados=(opciones.montos||[]).map(Number).filter(Number.isFinite);
  const tm=terminaciones(lineas);
  let aproximada=false;
  let term=tm.find(x=>conocidas.includes(x.valor))||null;
  if(!term){
   // El OCR a veces confunde un dígito (4↔1, 8↔0...). Si un candidato difiere en uno solo de
   // una terminación registrada, proponerla para que el residente la confirme.
   const cerca=tm.map(x=>({x,k:conocidas.find(c=>[...c].filter((ch,j)=>ch!==x.valor[j]).length===1)})).find(y=>y.k);
   if(cerca){term={valor:cerca.k,p:cerca.x.p};aproximada=true;}
   else term=tm[0]||null;
  }
  const mt=montos(lineas);
  const monto=mt.find(x=>x.p>=2&&esperados.some(e=>Math.abs(e-x.valor)<0.01))||mt[0]||null;
  const fo=folios(lineas).filter(x=>!term||x.valor.slice(-4)!==term.valor||x.valor.length>8);
  const fe=fechas(lineas);
  return {
   folio:fo[0]?.valor||"",
   monto:monto?monto.valor:null,
   terminacion:term?.valor||"",
   terminacionCoincide:!!term&&conocidas.includes(term.valor),
   terminacionAproximada:aproximada,
   folioDudoso:!!fo[0]?.dudoso,
   fecha:fe[0]?.valor||"",
   candidatos:{folios:fo.slice(0,4).map(x=>x.valor),montos:[...new Set(mt.slice(0,4).map(x=>x.valor))],
    terminaciones:[...new Set(tm.map(x=>x.valor))].slice(0,4)}
  };
 }

 // ---------- Navegador: OCR (Tesseract) y PDF (pdf.js), cargados solo al usarse ----------
 const cargas={};
 function cargarScript(url){
  return cargas[url]??=new Promise((ok,mal)=>{
   const s=document.createElement("script");
   s.src=url;s.async=true;s.crossOrigin="anonymous";
   s.onload=()=>ok();s.onerror=()=>{delete cargas[url];mal(new Error("No se pudo cargar el lector de comprobantes. Revisa tu internet."));};
   document.head.appendChild(s);
  });
 }
 async function imagenACanvas(blob,max=2200){
  const bmp=await createImageBitmap(blob);
  const k=Math.min(1,max/Math.max(bmp.width,bmp.height));
  const c=document.createElement("canvas");
  c.width=Math.round(bmp.width*k);c.height=Math.round(bmp.height*k);
  c.getContext("2d").drawImage(bmp,0,0,c.width,c.height);
  bmp.close?.();
  return c;
 }
 async function ocr(canvas,progreso){
  await cargarScript(TESSERACT_URL);
  // "spa+eng": el modelo en español confunde "#" con "+1", "4" u "H" (folios de Mercado Pago);
  // con inglés de respaldo se lee el símbolo correcto sin perder acentos ni fechas.
  const worker=await window.Tesseract.createWorker("spa+eng",1,{
   logger:m=>{if(m.status==="recognizing text")progreso?.(Math.round(m.progress*100));}
  });
  try{return (await worker.recognize(canvas)).data.text||"";}
  finally{await worker.terminate();}
 }
 async function leerPdf(file,progreso){
  await cargarScript(PDFJS_URL);
  const pdfjs=window.pdfjsLib;
  pdfjs.GlobalWorkerOptions.workerSrc=PDFJS_WORKER;
  const doc=await pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer())}).promise;
  let texto="";
  for(let i=1;i<=Math.min(doc.numPages,2);i++){
   const pag=await doc.getPage(i);
   const tc=await pag.getTextContent();
   // Reagrupar por renglón (misma altura) para conservar etiqueta y valor juntos.
   const filas=new Map();
   for(const it of tc.items){
    const y=Math.round(it.transform[5]/3);
    filas.set(y,(filas.get(y)||[]).concat([[it.transform[4],it.str]]));
   }
   texto+=[...filas.entries()].sort((a,b)=>b[0]-a[0])
    .map(([,xs])=>xs.sort((a,b)=>a[0]-b[0]).map(x=>x[1]).join(" ")).join("\n")+"\n";
  }
  if(texto.replace(/\s/g,"").length>=40)return {texto,canvas:null};
  // PDF escaneado (sin texto): convertir la primera página en imagen y leerla.
  const pag=await doc.getPage(1);
  const vp=pag.getViewport({scale:2});
  const c=document.createElement("canvas");c.width=vp.width;c.height=vp.height;
  await pag.render({canvasContext:c.getContext("2d"),viewport:vp}).promise;
  return {texto:await ocr(c,progreso),canvas:c};
 }
 // Lee el archivo y devuelve {texto, datos}. Las imágenes se procesan sin salir del teléfono.
 async function comprobanteLeer(file,opciones={},progreso){
  let texto="";
  if(file.type==="application/pdf"||/\.pdf$/i.test(file.name||""))texto=(await leerPdf(file,progreso)).texto;
  else texto=await ocr(await imagenACanvas(file),progreso);
  return {texto,datos:comprobanteExtraer(texto,opciones)};
 }
 // Imagen comprimida (JPEG, máx. 1800 px) para guardar el comprobante.
 async function comprobanteComprimir(file){
  const c=await imagenACanvas(file,1800);
  return await new Promise(ok=>c.toBlob(b=>ok(b),"image/jpeg",0.85));
 }
 const api={comprobanteExtraer,comprobanteLeer,comprobanteComprimir};
 if(typeof window!=="undefined")Object.assign(window,api);
 if(typeof module!=="undefined"&&module.exports)module.exports=api;
})();
