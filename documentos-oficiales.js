/* Documentos oficiales de Privada Valle de los Beteles.
   Todo lo que se descarga (PDF, Excel, QR) sale con:
   - marca de agua del logo de la privada,
   - sello oficial (sello-beteles.svg),
   - sello de autenticidad: folio único (PVB-XXXX-XXXX-XXXX), huella SHA-256 del contenido, fecha,
     quién lo emitió y un QR que abre verificar.html para comprobar que el documento es auténtico.
   El folio se registra en el servidor (documento_oficial_registrar). Si no se puede registrar, el
   documento lo dice ("sin verificación en línea") y no lleva QR: nunca promete una verificación que no existe. */
(function(){
 "use strict";
 const VERDE=[12,57,36],ORO=[181,150,79],TINTA=[17,32,28],GRIS=[96,110,104],CLARO=[238,244,240];
 const HEX={verde:"0C3924",oro:"B5964F",claro:"EEF4F0",zebra:"F7FAF8",blanco:"FFFFFF"};
 const ALFABETO="ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
 const RX_FOLIO=/^PVB-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;

 // ---------- Puros (probados en tests/documentos_oficiales.test.mjs) ----------
 function nuevoFolio(bytes){
  const b=bytes||crypto.getRandomValues(new Uint8Array(12));
  let s="";for(let i=0;i<12;i++)s+=ALFABETO[b[i]%32];
  return "PVB-"+s.slice(0,4)+"-"+s.slice(4,8)+"-"+s.slice(8,12);
 }
 // JSON con las llaves ordenadas: el mismo contenido siempre da la misma huella.
 function canonico(v){
  if(v===null||typeof v!=="object")return JSON.stringify(v===undefined?null:v);
  if(Array.isArray(v))return "["+v.map(canonico).join(",")+"]";
  return "{"+Object.keys(v).sort().filter(k=>v[k]!==undefined).map(k=>JSON.stringify(k)+":"+canonico(v[k])).join(",")+"}";
 }
 async function sha256(texto){
  const d=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(texto));
  return [...new Uint8Array(d)].map(x=>x.toString(16).padStart(2,"0")).join("");
 }
 // Resumen público del documento: hasta 8 datos cortos, sin objetos anidados.
 function limpiarResumen(r){
  const out={};
  for(const [k,v] of Object.entries(r||{}).slice(0,8)){
   if(!k||k.length>40||(typeof v!=="string"&&typeof v!=="number"))continue;
   out[k]=String(v).slice(0,120);
  }
  return out;
 }
 // La fuente estándar del PDF solo tiene Latin-1 y algo de puntuación (WinAnsi): los emojis y otros
 // símbolos de los datos saldrían como basura, así que se quitan; el signo "−" se cambia por "-".
 const WINANSI="‘’‚“”„–—…•€™‰‹›ŠšŽžŒœŸˆ˜†‡ƒ";
 function textoPdf(v){
  return String(v??"").replace(/[\u2212\u2010-\u2012]/g,"-").replace(/\u00a0|\u202f/g," ")
   .replace(/./gsu,c=>c.length===1&&(c.charCodeAt(0)<256||WINANSI.includes(c))?c:"").replace(/[ \t]{2,}/g," ").trim();
 }
 const huellaCorta=h=>String(h||"").slice(0,16).toUpperCase().replace(/(.{4})(?=.)/g,"$1 ");
 const pesos=n=>new Intl.NumberFormat("es-MX",{style:"currency",currency:"MXN"}).format(Number(n||0));
 const fechaLarga=d=>new Date(d).toLocaleString("es-MX",{dateStyle:"long",timeStyle:"short"});
 const nombreArchivo=s=>String(s||"documento").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^A-Za-z0-9_-]+/g,"_").replace(/^_+|_+$/g,"").slice(0,80)||"documento";

 // ---------- Imágenes de la marca ----------
 const cargarImagen=src=>new Promise((ok,mal)=>{const i=new Image();i.onload=()=>ok(i);i.onerror=()=>mal(Error("No se cargó "+src));i.src=src;});
 async function svgImagen(ruta){
  const r=await fetch(ruta,{cache:"force-cache"});if(!r.ok)throw Error("No se cargó "+ruta);
  const url=URL.createObjectURL(new Blob([await r.text()],{type:"image/svg+xml;charset=utf-8"}));
  try{return await cargarImagen(url);}finally{URL.revokeObjectURL(url);}
 }
 function lienzo(w,h,pintar){const c=document.createElement("canvas");c.width=w;c.height=h;pintar(c.getContext("2d"),c);return c.toDataURL("image/png");}
 let recursos=null;
 function preparar(){
  if(recursos)return recursos;
  recursos=(async()=>{
   const [logo,sello]=await Promise.all([svgImagen("./logo-beteles.svg"),svgImagen("./sello-beteles.svg")]);
   return {
    logo:lienzo(800,618,x=>x.drawImage(logo,0,0,800,618)),
    marca:lienzo(800,618,x=>{x.globalAlpha=.07;x.drawImage(logo,0,0,800,618);}),
    sello:lienzo(800,800,x=>x.drawImage(sello,0,0,800,800)),
    // Fondo de las hojas de Excel: logo tenue y leyenda en diagonal (se repite como mosaico).
    fondo:lienzo(1100,850,x=>{
     x.globalAlpha=.06;x.drawImage(logo,250,170,600,463);
     x.globalAlpha=.07;x.fillStyle="#0C3924";x.font="bold 30px Georgia, serif";x.textAlign="center";
     x.translate(550,425);x.rotate(-Math.PI/9);x.fillText("PRIVADA VALLE DE LOS BETELES · DOCUMENTO OFICIAL",0,330);
    })
   };
  })().catch(e=>{recursos=null;throw e;});
  return recursos;
 }
 function qrPng(texto){
  if(typeof window.QRCode!=="function")return null;
  const div=document.createElement("div");
  try{
   new window.QRCode(div,{text:texto,width:360,height:360,colorDark:"#0C3924",colorLight:"#ffffff",correctLevel:window.QRCode.CorrectLevel.M});
   const c=div.querySelector("canvas");return c?c.toDataURL("image/png"):null;
  }catch{return null;}
 }

 // ---------- Emisión: folio, huella y registro ----------
 const conTiempo=(p,ms)=>Promise.race([p,new Promise((_,mal)=>setTimeout(()=>mal(Error("tiempo")),ms))]);
 const perfil=()=>typeof profile!=="undefined"?profile:null;
 const rolTexto=r=>r==="owner"?"Sistema Admin":r==="admin"?"Administración":"Usuario";
 async function emitir({tipo,titulo,resumen,contenido}){
  const [folio,huella]=[nuevoFolio(),await sha256(canonico(contenido??null))];
  const fecha=new Date(),p=perfil();
  let registrado=false;
  try{
   if(typeof sb==="undefined")throw Error("sin conexión");
   const r=await conTiempo(sb.rpc("documento_oficial_registrar",{p_folio:folio,p_tipo:tipo,p_titulo:String(titulo).slice(0,160),p_huella:huella,p_resumen:limpiarResumen(resumen)}),7000);
   if(r.error)throw r.error;
   registrado=true;
  }catch(e){console.warn("Documento sin registro en línea:",e?.message||e);}
  const url=new URL("./verificar.html?f="+folio,document.baseURI).href;
  return {tipo,titulo,folio,huella,fecha,registrado,url:registrado?url:null,qr:registrado?qrPng(url):null,
   emisor:(p?.nombre?String(p.nombre).split(" ").slice(0,2).join(" ")+" · ":"")+rolTexto(p?.rol)};
 }
 function descargar(blob,nombre){
  const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=nombre;
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),4000);
 }

 // ---------- PDF ----------
 // Marca de agua en todas las páginas (encima del contenido, muy tenue, para que no se pueda tapar).
 function pdfMarcaAgua(doc,r){
  const w=doc.internal.pageSize.getWidth(),h=doc.internal.pageSize.getHeight(),ancho=Math.min(w*.72,150),alto=ancho*618/800;
  for(let i=1;i<=doc.getNumberOfPages();i++){doc.setPage(i);doc.addImage(r.marca,"PNG",(w-ancho)/2,(h-alto)/2,ancho,alto,"pvb-marca","FAST");}
 }
 // Línea de autenticidad en el pie de cada página.
 function pdfPieFolio(doc,e,{y,color=GRIS,x=12}={}){
  const h=doc.internal.pageSize.getHeight();
  for(let i=1;i<=doc.getNumberOfPages();i++){
   doc.setPage(i);doc.setFont("helvetica","normal");doc.setFontSize(6.6);doc.setTextColor(...color);
   doc.text("Folio "+e.folio+(e.registrado?" · Verificable en "+new URL(e.url).host+"/verificar.html":" · Sin verificación en línea"),x,y??h-4);
  }
 }
 // Recuadro "Sello de autenticidad": sello oficial + datos + QR. Devuelve la altura usada.
 function pdfAutenticidad(doc,e,r,x,y,ancho){
  const alto=44;
  doc.setDrawColor(...ORO);doc.setLineWidth(.5);doc.setFillColor(252,251,246);doc.roundedRect(x,y,ancho,alto,3,3,"FD");
  doc.addImage(r.sello,"PNG",x+3,y+3,38,38,"pvb-sello","FAST");
  const tx=x+45,qr=e.qr?34:0,tw=ancho-49-(qr?qr+4:0);
  doc.setTextColor(...VERDE);doc.setFont("helvetica","bold");doc.setFontSize(10);doc.text("SELLO DE AUTENTICIDAD",tx,y+8);
  doc.setDrawColor(...ORO);doc.setLineWidth(.4);doc.line(tx,y+10,tx+Math.min(tw,70),y+10);
  const filas=[["Folio",e.folio],["Emitido",fechaLarga(e.fecha)],["Emitido por",e.emisor],["Huella SHA-256",huellaCorta(e.huella)]];
  let yy=y+15.5;
  for(const [k,v] of filas){
   doc.setFont("helvetica","bold");doc.setFontSize(7.4);doc.setTextColor(...TINTA);doc.text(k+":",tx,yy);
   doc.setFont(k==="Folio"||k.startsWith("Huella")?"courier":"helvetica",k==="Folio"?"bold":"normal");doc.setFontSize(k==="Folio"?8.6:7.4);
   doc.text(doc.splitTextToSize(textoPdf(v),tw-24)[0],tx+24,yy);yy+=4.6;
  }
  doc.setFont("helvetica","italic");doc.setFontSize(6.6);doc.setTextColor(...GRIS);
  const nota=e.registrado?"Escanee el código QR o abra "+new URL(e.url).host+"/verificar.html e ingrese el folio para comprobar que este documento es auténtico.":
   "Este documento no se pudo registrar en línea al emitirse; su folio no es verificable. Descárguelo de nuevo con conexión para obtener uno verificable.";
  doc.text(doc.splitTextToSize(nota,tw),tx,yy+1);
  if(e.qr){doc.addImage(e.qr,"PNG",x+ancho-qr-4,y+5,qr,qr,"pvb-qr-"+e.folio,"FAST");doc.setFontSize(5.8);doc.setTextColor(...VERDE);doc.text("VERIFICAR",x+ancho-4-qr/2,y+alto-2.4,{align:"center"});}
  return alto;
 }
 // Reporte PDF con el diseño de la privada (encabezado, tablas, KPIs, sello y marca de agua).
 function pdfReporte({titulo,subtitulo,etiqueta="ADMINISTRACIÓN RESIDENCIAL",horizontal=false}){
  const {jsPDF}=window.jspdf||{};
  if(!jsPDF)throw Error("No se cargó el generador PDF. Revisa tu conexión y actualiza la página.");
  const doc=new jsPDF({orientation:horizontal?"landscape":"portrait",unit:"mm",format:"a4",compress:true});
  const W=doc.internal.pageSize.getWidth(),H=doc.internal.pageSize.getHeight(),M=12,ANCHO=W-2*M,LIMITE=H-20;
  let y=0,rec=null;
  function encabezado(){
   doc.setFillColor(255,255,255);doc.rect(0,0,W,30,"F");
   if(rec)doc.addImage(rec.logo,"PNG",M-1,3.5,30,23.2,"pvb-logo","FAST");
   doc.setTextColor(...VERDE);doc.setFont("helvetica","bold");doc.setFontSize(10);doc.text("PRIVADA",M+33,11);
   doc.setFontSize(14.5);doc.text("VALLE DE LOS BETELES",M+33,18);
   doc.setTextColor(...ORO);doc.setFont("helvetica","normal");doc.setFontSize(6.8);doc.text(etiqueta.split("").join(" "),M+33,23.5);
   const bx=W-78;doc.setFillColor(...VERDE);doc.rect(bx,0,78,28,"F");
   doc.setTextColor(255,255,255);doc.setFont("helvetica","bold");
   const lineas=doc.splitTextToSize(textoPdf(titulo).toUpperCase(),70);doc.setFontSize(lineas.length>1?11:13);
   lineas.slice(0,2).forEach((l,i)=>doc.text(l,bx+39,(lineas.length>1?10:12.5)+i*5.4,{align:"center"}));
   if(subtitulo){doc.setFont("helvetica","normal");doc.setFontSize(7.4);doc.text(doc.splitTextToSize(textoPdf(subtitulo),72)[0],bx+39,23,{align:"center"});}
   doc.setDrawColor(...ORO);doc.setLineWidth(1);doc.line(0,28.6,W,28.6);
   y=37;
  }
  function pie(){
   for(let i=1;i<=doc.getNumberOfPages();i++){
    doc.setPage(i);doc.setFillColor(...ORO);doc.rect(0,H-13.5,W,.8,"F");doc.setFillColor(...VERDE);doc.rect(0,H-12.7,W,12.7,"F");
    doc.setTextColor(255,255,255);doc.setFont("helvetica","normal");doc.setFontSize(7.4);
    doc.text("Privada Valle de los Beteles · Administración Residencial",M,H-7.4);
    doc.text("Página "+i+" de "+doc.getNumberOfPages(),W-M,H-7.4,{align:"right"});
   }
  }
  const api={doc,M,ANCHO,W,H,
   get y(){return y;},set y(v){y=v;},
   async iniciar(){rec=await preparar();encabezado();return api;},
   salto(alto){if(y+alto>LIMITE){doc.addPage();encabezado();return true;}return false;},
   seccion(t){t=textoPdf(t);api.salto(16);y+=2;doc.setFillColor(...CLARO);doc.roundedRect(M,y-4.6,ANCHO,8,1.6,1.6,"F");doc.setFillColor(...VERDE);doc.rect(M,y-4.6,1.6,8,"F");
    doc.setTextColor(...VERDE);doc.setFont("helvetica","bold");doc.setFontSize(9.6);doc.text(t.toUpperCase(),M+5,y+0.9);y+=8;},
   texto(t,{tam=9,negrita=false,color=TINTA,salto=4.6,x=M,ancho=ANCHO}={}){
    doc.setFont("helvetica",negrita?"bold":"normal");doc.setFontSize(tam);doc.setTextColor(...color);
    for(const l of doc.splitTextToSize(textoPdf(t),ancho)){api.salto(salto);doc.text(l,x,y);y+=salto;}
   },
   kpis(lista){
    const n=lista.length,gap=3,w=(ANCHO-gap*(n-1))/n;api.salto(22);
    lista.forEach((k,i)=>{const x=M+i*(w+gap);
     doc.setFillColor(...(k.fondo||[246,249,247]));doc.setDrawColor(...(k.color||VERDE));doc.setLineWidth(.35);doc.roundedRect(x,y,w,18,2,2,"FD");
     doc.setFillColor(...(k.color||VERDE));doc.rect(x,y,w,1.4,"F");
     doc.setTextColor(...GRIS);doc.setFont("helvetica","normal");doc.setFontSize(7);doc.text(textoPdf(k.t).toUpperCase(),x+w/2,y+6.6,{align:"center"});
     doc.setTextColor(...(k.color||VERDE));doc.setFont("helvetica","bold");doc.setFontSize(w<36?9:10.5);doc.text(textoPdf(k.v),x+w/2,y+13.2,{align:"center"});
     if(k.nota){doc.setFont("helvetica","normal");doc.setFontSize(6);doc.setTextColor(...GRIS);doc.text(k.nota,x+w/2,y+16.6,{align:"center"});}
    });y+=23;
   },
   // columnas: [{t,w (proporción),a:"l"|"r"|"c"}]; filas: arreglos de texto; total: fila final en negritas.
   tabla(columnas,filas,{total=null,vacio="Sin registros."}={}){
    const suma=columnas.reduce((s,c)=>s+(c.w||1),0),ws=columnas.map(c=>(c.w||1)/suma*ANCHO);
    const cab=()=>{doc.setFillColor(...VERDE);doc.rect(M,y,ANCHO,6.6,"F");doc.setTextColor(255,255,255);doc.setFont("helvetica","bold");doc.setFontSize(7.4);
     let x=M;columnas.forEach((c,i)=>{const tx=c.a==="r"?x+ws[i]-1.8:c.a==="c"?x+ws[i]/2:x+1.8;doc.text(c.t,tx,y+4.4,{align:c.a==="r"?"right":c.a==="c"?"center":"left"});x+=ws[i];});y+=6.6;};
    api.salto(14);cab();
    const fila=(celdas,{negrita=false,zebra=false}={})=>{
     doc.setFont("helvetica",negrita?"bold":"normal");doc.setFontSize(7.4);
     const lineas=celdas.map((v,i)=>doc.splitTextToSize(textoPdf(v),ws[i]-3.6).slice(0,3));
     const alto=Math.max(...lineas.map(l=>l.length))*3.3+2.6;
     if(api.salto(alto)){cab();doc.setFont("helvetica",negrita?"bold":"normal");doc.setFontSize(7.4);}
     if(zebra||negrita){doc.setFillColor(...(negrita?[232,240,235]:[248,251,249]));doc.rect(M,y,ANCHO,alto,"F");}
     doc.setTextColor(...TINTA);let x=M;
     lineas.forEach((ls,i)=>{const c=columnas[i];ls.forEach((l,j)=>{const tx=c.a==="r"?x+ws[i]-1.8:c.a==="c"?x+ws[i]/2:x+1.8;doc.text(l,tx,y+3.6+j*3.3,{align:c.a==="r"?"right":c.a==="c"?"center":"left"});});x+=ws[i];});
     doc.setDrawColor(220,228,224);doc.setLineWidth(.15);doc.line(M,y+alto,M+ANCHO,y+alto);y+=alto;
    };
    if(!filas.length)fila([vacio,...columnas.slice(1).map(()=>"")]);
    filas.forEach((f,i)=>fila(f,{zebra:i%2===1}));
    if(total)fila(total,{negrita:true});
    y+=5;
   },
   // Cierra el documento: firma, sello de autenticidad, marca de agua, pie y folio.
   cerrar(e,{firma=null}={}){
    // La firma y el sello de autenticidad van juntos en la misma hoja.
    if(firma){api.salto(72);y+=12;doc.setDrawColor(...GRIS);doc.setLineWidth(.3);doc.line(M+4,y,M+74,y);
     doc.setFont("helvetica","normal");doc.setFontSize(8);doc.setTextColor(...TINTA);doc.text(textoPdf(firma),M+39,y+4.4,{align:"center"});y+=10;}
    api.salto(50);y+=2;pdfAutenticidad(doc,e,rec,M,y,ANCHO);y+=48;
    pdfMarcaAgua(doc,rec);pie();pdfPieFolio(doc,e,{y:H-2.6,color:[220,232,226]});
    return doc;
   }
  };
  return api;
 }

 // ---------- Excel (ExcelJS, cargado solo al descargar) ----------
 let cargaExcel=null;
 function excelJS(){
  if(window.ExcelJS)return Promise.resolve(window.ExcelJS);
  if(!cargaExcel)cargaExcel=new Promise((ok,mal)=>{const s=document.createElement("script");s.src="./vendor/exceljs-4.4.0.min.js";
   s.onload=()=>window.ExcelJS?ok(window.ExcelJS):mal(Error("No se cargó el generador de Excel."));
   s.onerror=()=>{cargaExcel=null;s.remove();mal(Error("No se pudo cargar el generador de Excel. Revisa tu conexión."));};document.head.append(s);});
  return cargaExcel;
 }
 const FORMATO={moneda:'"$"#,##0.00;[Red]-"$"#,##0.00',numero:"#,##0",fecha:"dd/mm/yyyy"};
 // hojas: [{nombre, datos:[[etiqueta,valor,tipo?]], columnas:[{t,ancho,tipo}], filas:[[...]], total:true}]
 async function excel({archivo,titulo,subtitulo,emision:e,hojas}){
  const [Excel,r]=await Promise.all([excelJS(),preparar()]);
  const wb=new Excel.Workbook();
  wb.creator="Administración Residencial · Privada Valle de los Beteles";wb.lastModifiedBy=wb.creator;
  wb.created=e.fecha;wb.modified=e.fecha;wb.title=titulo;wb.subject="Documento oficial · Folio "+e.folio;
  wb.keywords="Privada Valle de los Beteles; "+e.folio;wb.description="Folio "+e.folio+" · Huella SHA-256 "+e.huella+(e.registrado?" · Verificar: "+e.url:"");
  const img={logo:wb.addImage({base64:r.logo,extension:"png"}),sello:wb.addImage({base64:r.sello,extension:"png"}),fondo:wb.addImage({base64:r.fondo,extension:"png"}),
   qr:e.qr?wb.addImage({base64:e.qr,extension:"png"}):null};
  const borde={style:"thin",color:{argb:"FFD5E0DA"}};
  for(const [n,h] of hojas.entries()){
   const cols=h.columnas||[{t:"Dato",ancho:34},{t:"Valor",ancho:26}];
   const ws=wb.addWorksheet(String(h.nombre).slice(0,31),{views:[{showGridLines:false}],properties:{tabColor:{argb:"FF"+HEX.verde}}});
   ws.columns=cols.map(c=>({width:c.ancho||16}));
   const ultima=Math.max(cols.length,4);
   // Posiciones en píxeles (ancho de columna × 7 + 5, como Excel) para que las imágenes no tapen el texto.
   const px=i=>(cols[i]?.ancho||9)*7+5;
   const colDesde=p=>{let c=0,acc=0;while(acc<p){acc+=px(c);c++;}return c;};
   // Ancla en píxeles exactos (ExcelJS calcula mal las columnas fraccionarias): 1 px = 9525 EMU.
   const ancla=(x,fila,dy=0)=>{let c=0,acc=0;while(acc+px(c)<=x){acc+=px(c);c++;}return {nativeCol:c,nativeColOff:Math.round((x-acc)*9525),nativeRow:fila,nativeRowOff:Math.round(dy*9525)};};
   ws.pageSetup={paperSize:9,orientation:cols.length>6?"landscape":"portrait",fitToPage:true,fitToWidth:1,fitToHeight:0,margins:{left:.4,right:.4,top:.6,bottom:.6,header:.25,footer:.25}};
   ws.headerFooter={oddHeader:'&L&"Arial,Bold"&10Privada Valle de los Beteles&R&9'+titulo.replace(/&/g,"&&"),
    oddFooter:"&L&8Folio "+e.folio+"&C&8Documento oficial · Administración Residencial&R&8Página &P de &N"};
   ws.addBackgroundImage(img.fondo);
   // Encabezado: logo, título, subtítulo y folio.
   for(let i=1;i<=4;i++)ws.getRow(i).height=i===1?30:18;
   ws.addImage(img.logo,{tl:{col:0,row:0},ext:{width:104,height:80}});
   // El texto del encabezado se desborda hacia las celdas vacías de la derecha (sin combinar, para que no se corte).
   const tituloCol=colDesde(116);
   const fila=(f,texto,font)=>{const c=ws.getCell(f,tituloCol+1);c.value=texto;c.font=font;c.alignment={vertical:"middle"};};
   fila(1,"PRIVADA VALLE DE LOS BETELES",{name:"Arial",bold:true,size:15,color:{argb:"FF"+HEX.verde}});
   fila(2,titulo+(subtitulo?" · "+subtitulo:""),{name:"Arial",bold:true,size:10.5,color:{argb:"FF"+HEX.oro}});
   fila(3,"Folio "+e.folio+" · Emitido "+fechaLarga(e.fecha)+" · "+e.emisor,{name:"Arial",size:9,color:{argb:"FF5F6E68"}});
   fila(4,e.registrado?"Documento oficial verificable en "+e.url:"Documento oficial · folio sin verificación en línea",{name:"Arial",italic:true,size:8.5,color:{argb:"FF5F6E68"}});
   for(let c=1;c<=ultima;c++)ws.getCell(5,c).border={top:{style:"medium",color:{argb:"FF"+HEX.oro}}};
   let f=6;
   // Datos clave (etiqueta / valor).
   if(h.datos?.length){
    for(const [k,v,tipo] of h.datos){
     const a=ws.getCell(f,1),b=ws.getCell(f,2);a.value=k;b.value=v;
     a.font={name:"Arial",bold:true,size:10,color:{argb:"FF"+HEX.verde}};b.font={name:"Arial",bold:true,size:11};
     if(tipo)b.numFmt=FORMATO[tipo];b.alignment={horizontal:"right"};
     a.fill=b.fill={type:"pattern",pattern:"solid",fgColor:{argb:"FF"+HEX.claro}};a.border=b.border={bottom:borde};f++;
    }
    f++;
   }
   // Tabla.
   if(h.filas){
    const cab=f;
    cols.forEach((c,i)=>{const x=ws.getCell(f,i+1);x.value=c.t;x.font={name:"Arial",bold:true,size:10,color:{argb:"FFFFFFFF"}};
     x.fill={type:"pattern",pattern:"solid",fgColor:{argb:"FF"+HEX.verde}};x.alignment={vertical:"middle",horizontal:c.tipo==="moneda"||c.tipo==="numero"?"right":"left",wrapText:true};x.border={bottom:{style:"medium",color:{argb:"FF"+HEX.oro}}};});
    ws.getRow(f).height=22;f++;
    const ini=f;
    if(!h.filas.length){ws.getCell(f,1).value=h.vacio||"Sin registros.";ws.getCell(f,1).font={name:"Arial",italic:true,color:{argb:"FF5F6E68"}};f++;}
    h.filas.forEach((datos,j)=>{
     cols.forEach((c,i)=>{const x=ws.getCell(f,i+1);let v=datos[i];
      if(c.tipo==="fecha"&&v){const d=new Date(String(v).slice(0,10)+"T12:00:00");v=isNaN(d)?v:d;}
      x.value=v===undefined?null:v;if(FORMATO[c.tipo])x.numFmt=FORMATO[c.tipo];
      x.font={name:"Arial",size:9.5};x.alignment={vertical:"top",wrapText:c.tipo!=="moneda"&&c.tipo!=="numero"};x.border={bottom:borde};
      if(j%2===1)x.fill={type:"pattern",pattern:"solid",fgColor:{argb:"FF"+HEX.zebra}};});
     f++;
    });
    if(h.total&&h.filas.length){
     cols.forEach((c,i)=>{const x=ws.getCell(f,i+1);
      if(i===0)x.value="TOTAL";else if(c.tipo==="moneda")x.value={formula:"SUBTOTAL(9,"+ws.getColumn(i+1).letter+ini+":"+ws.getColumn(i+1).letter+(f-1)+")",result:h.filas.reduce((s,r)=>s+Number(r[i]||0),0)};
      x.numFmt=FORMATO[c.tipo]||undefined;x.font={name:"Arial",bold:true,size:10,color:{argb:"FF"+HEX.verde}};
      x.fill={type:"pattern",pattern:"solid",fgColor:{argb:"FF"+HEX.claro}};x.border={top:{style:"thin",color:{argb:"FF"+HEX.verde}}};});
     f++;
    }
    if(h.filas.length){ws.autoFilter={from:{row:cab,column:1},to:{row:cab,column:cols.length}};ws.views=[{state:"frozen",ySplit:cab,showGridLines:false}];}
   }
   // Sello de autenticidad (en la primera hoja).
   if(n===0){
    f+=2;
    // Sello oficial, luego el QR y a la derecha el texto (que se desborda hacia las celdas vacías).
    ws.addImage(img.sello,{tl:ancla(6,f-1),ext:{width:150,height:150}});
    if(img.qr)ws.addImage(img.qr,{tl:ancla(170,f-1,15),ext:{width:120,height:120}});
    const tc=colDesde(img.qr?300:170)+1;
    const txt=(i,v,font)=>{const c=ws.getCell(f+i,tc);c.value=v;c.font=font;};
    txt(0,"SELLO DE AUTENTICIDAD",{name:"Arial",bold:true,size:12,color:{argb:"FF"+HEX.verde}});
    txt(1,"Folio: "+e.folio,{name:"Consolas",bold:true,size:11});
    txt(2,"Emitido: "+fechaLarga(e.fecha)+" · "+e.emisor,{name:"Arial",size:9.5});
    txt(3,"Huella SHA-256: "+e.huella,{name:"Consolas",size:8.5,color:{argb:"FF5F6E68"}});
    if(e.registrado){const c=ws.getCell(f+4,tc);c.value={text:"Verificar autenticidad: "+e.url,hyperlink:e.url};c.font={name:"Arial",size:9.5,underline:true,color:{argb:"FF"+HEX.verde}};}
    else txt(4,"Folio sin verificación en línea: descárguelo de nuevo con conexión.",{name:"Arial",italic:true,size:9,color:{argb:"FFB42318"}});
    for(let i=0;i<8;i++)ws.getRow(f+i).height=Math.max(ws.getRow(f+i).height||15,20);
   }
   // Protegida para que no se modifique por accidente (se puede ordenar y filtrar).
   await ws.protect("",{selectLockedCells:true,selectUnlockedCells:true,formatColumns:true,formatRows:true,autoFilter:true,sort:true});
  }
  const buf=await wb.xlsx.writeBuffer();
  descargar(new Blob([buf],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}),nombreArchivo(archivo)+".xlsx");
 }

 // ---------- Tarjeta PNG para QR (repartidores, visitas) ----------
 async function tarjetaQr({qr,titulo,subtitulo,pasos=[],emision:e}){
  const r=await preparar();
  const [logo,sello,codigo]=await Promise.all([cargarImagen(r.logo),cargarImagen(r.sello),cargarImagen(qr)]);
  const marca=await cargarImagen(r.marca);
  return lienzo(1240,1754,(x)=>{
   x.fillStyle="#fff";x.fillRect(0,0,1240,1754);
   x.drawImage(marca,170,560,900,695);
   x.fillStyle="#0C3924";x.fillRect(0,0,1240,250);x.fillStyle="#B5964F";x.fillRect(0,250,1240,10);
   x.fillStyle="#fff";x.beginPath();x.roundRect?x.roundRect(60,40,220,170,24):x.rect(60,40,220,170);x.fill();x.drawImage(logo,75,50,190,147);
   x.fillStyle="#fff";x.font="bold 34px Georgia, serif";x.fillText("PRIVADA",320,100);x.font="bold 58px Georgia, serif";x.fillText("VALLE DE LOS BETELES",320,165);
   x.fillStyle="#E7D4A1";x.font="26px Arial";x.fillText("A D M I N I S T R A C I Ó N   R E S I D E N C I A L",322,210);
   x.textAlign="center";x.fillStyle="#0C3924";x.font="bold 52px Arial";x.fillText(titulo,620,350);
   x.fillStyle="#3c4a44";x.font="30px Arial";x.fillText(subtitulo||"",620,400);
   x.fillStyle="#fff";x.fillRect(320,440,600,600);x.strokeStyle="#B5964F";x.lineWidth=6;x.strokeRect(320,440,600,600);
   x.imageSmoothingEnabled=false;x.drawImage(codigo,350,470,540,540);x.imageSmoothingEnabled=true;
   x.textAlign="left";x.fillStyle="#0C3924";x.font="bold 34px Arial";
   pasos.forEach((p,i)=>{x.beginPath();x.fillStyle="#0C3924";x.arc(190,1130+i*78,26,0,7);x.fill();x.fillStyle="#fff";x.textAlign="center";x.fillText(String(i+1),190,1142+i*78);
    x.textAlign="left";x.fillStyle="#1f2d28";x.font="32px Arial";x.fillText(p,240,1142+i*78);x.font="bold 34px Arial";});
   x.drawImage(sello,900,1330,290,290);
   x.fillStyle="#0C3924";x.fillRect(0,1660,1240,94);x.fillStyle="#B5964F";x.fillRect(0,1652,1240,8);
   x.fillStyle="#fff";x.font="24px Arial";x.textAlign="left";x.fillText("Privada Valle de los Beteles · Administración Residencial",60,1700);
   x.font="bold 22px Consolas, monospace";x.fillText("Folio "+e.folio+(e.registrado?" · verificable en "+new URL(e.url).host+"/verificar.html":""),60,1734);
  });
 }

 const api={preparar,emitir,descargar,pdfReporte,pdfMarcaAgua,pdfPieFolio,pdfAutenticidad,excel,tarjetaQr,qrPng,
  nuevoFolio,canonico,sha256,limpiarResumen,huellaCorta,nombreArchivo,pesos,textoPdf,RX_FOLIO};
 if(typeof window!=="undefined")window.DocOficial=api;
 if(typeof module!=="undefined")module.exports=api;
})();
