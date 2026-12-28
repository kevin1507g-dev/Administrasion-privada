/* Foto de perfil. Cada quien sube la suya (botón de la barra superior); solo Administración y
   Sistema Admin ven las de los demás (lo impone el almacenamiento, bucket privado «avatares»).
   La foto se reduce en el teléfono a 512 px JPEG antes de subirla. */
(function(){
 "use strict";
 const BUCKET="avatares",LADO=512,CACHE_MS=50*60*1000;
 const cache=new Map(); // path -> {url, hasta}
 const el=id=>document.getElementById(id);
 const yo=()=>typeof profile!=="undefined"?profile:null;
 const cliente=()=>typeof sb!=="undefined"?sb:null;
 const err=e=>String(e?.message||e||"Error");
 const iniciales=n=>String(n||"?").trim().split(/\s+/).slice(0,2).map(x=>x[0]||"").join("").toUpperCase()||"?";
 const escHtml=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);

 // Marcador para listas: <span class="fp-av" data-foto="…">AB</span>. Luego fotoPerfilHidratar() pone la imagen.
 function avatar(p,tam=32){
  const path=p?.foto_path||"";
  return '<span class="fp-av" style="--fp:'+Number(tam)+'px" '+(path?'data-foto="'+escHtml(path)+'"':"")+' aria-hidden="true">'+escHtml(iniciales(p?.nombre))+'</span>';
 }
 async function urls(paths){
  const ahora=Date.now(),faltan=[...new Set(paths)].filter(p=>p&&!(cache.get(p)?.hasta>ahora));
  const c=cliente();
  if(faltan.length&&c){
   const {data}=await c.storage.from(BUCKET).createSignedUrls(faltan,3600);
   for(const x of data||[])if(x.signedUrl&&!x.error)cache.set(x.path,{url:x.signedUrl,hasta:ahora+CACHE_MS});
  }
  return p=>cache.get(p)?.url||null;
 }
 async function hidratar(root=document){
  const nodos=[...root.querySelectorAll(".fp-av[data-foto]")];
  if(!nodos.length)return;
  const url=await urls(nodos.map(n=>n.dataset.foto));
  for(const n of nodos){
   const u=url(n.dataset.foto);if(!u||n.querySelector("img"))continue;
   const img=new Image();img.alt="";img.decoding="async";img.src=u;img.onerror=()=>img.remove();
   n.append(img);n.classList.add("fp-con");
  }
 }
 // Reduce y recorta al centro en cuadrado.
 async function preparar(file){
  if(!/^image\//.test(file?.type||""))throw Error("Elige una imagen.");
  if(file.size>15*1024*1024)throw Error("La imagen es demasiado grande (máximo 15 MB).");
  const bmp=await createImageBitmap(file).catch(()=>null);
  if(!bmp)throw Error("No se pudo leer la imagen.");
  const lado=Math.min(bmp.width,bmp.height),cv=document.createElement("canvas");
  cv.width=cv.height=Math.min(LADO,lado);
  cv.getContext("2d").drawImage(bmp,(bmp.width-lado)/2,(bmp.height-lado)/2,lado,lado,0,0,cv.width,cv.height);
  const blob=await new Promise(r=>cv.toBlob(r,"image/jpeg",.85));
  if(!blob)throw Error("No se pudo preparar la foto.");
  return blob;
 }
 function pintarBoton(){
  const b=el("miFotoBtn"),p=yo();
  if(!b)return;
  b.hidden=!p;
  if(!p)return;
  b.innerHTML=avatar(p,34);
  b.title=b.ariaLabel="Mi foto de perfil";
  hidratar(b);
 }
 async function abrir(){
  const d=el("miFotoDialog"),p=yo();if(!d||!p)return;
  el("miFotoPrevia").innerHTML=avatar(p,120);
  el("miFotoQuitar").hidden=!p.foto_path;
  el("miFotoMsg").textContent="";
  hidratar(el("miFotoPrevia"));
  d.showModal?.();
 }
 async function subir(file){
  const p=yo(),c=cliente(),msg=el("miFotoMsg");
  if(!p||!c||!file)return;
  try{
   msg.textContent="Preparando foto…";
   const blob=await preparar(file);
   const path=p.id+"/"+crypto.randomUUID()+".jpg";
   msg.textContent="Subiendo…";
   const up=await c.storage.from(BUCKET).upload(path,blob,{contentType:"image/jpeg",upsert:false,cacheControl:"3600"});
   if(up.error)throw up.error;
   const r=await c.rpc("perfil_foto_guardar",{p_path:path});
   if(r.error){await c.storage.from(BUCKET).remove([path]);throw r.error;}
   if(r.data&&r.data!==path)await c.storage.from(BUCKET).remove([r.data]);
   p.foto_path=path;
   if(typeof profiles!=="undefined"){const x=profiles.find(z=>z.id===p.id);if(x)x.foto_path=path;}
   msg.textContent="✅ Foto actualizada.";
   el("miFotoQuitar").hidden=false;
   el("miFotoPrevia").innerHTML=avatar(p,120);hidratar(el("miFotoPrevia"));
   refrescar();
  }catch(e){msg.textContent="❌ "+err(e);}
 }
 async function quitar(usuario){
  const c=cliente(),p=yo();if(!c||!p)return;
  const ajena=usuario&&usuario!==p.id;
  if(!confirm(ajena?"¿Quitar la foto de perfil de esta persona?":"¿Quitar tu foto de perfil?"))return;
  const r=await c.rpc("perfil_foto_quitar",ajena?{p_usuario:usuario}:{});
  if(r.error)return alert("No se pudo quitar: "+err(r.error));
  if(r.data)await c.storage.from(BUCKET).remove([r.data]);
  const id=ajena?usuario:p.id;
  if(!ajena)p.foto_path=null;
  if(typeof profiles!=="undefined"){const x=profiles.find(z=>z.id===id);if(x)x.foto_path=null;}
  if(!ajena){el("miFotoPrevia").innerHTML=avatar(p,120);el("miFotoQuitar").hidden=true;el("miFotoMsg").textContent="Foto quitada.";}
  refrescar();
 }
 function refrescar(){
  pintarBoton();
  if(typeof renderResidentes==="function")renderResidentes();
  if(typeof renderHistorial==="function")renderHistorial();
 }
 if(typeof window!=="undefined"){
  Object.assign(window,{fotoPerfilAvatar:avatar,fotoPerfilHidratar:hidratar,fotoPerfilBoton:pintarBoton,
   fotoPerfilAbrir:abrir,fotoPerfilSubir:subir,fotoPerfilQuitar:quitar});
 }
 if(typeof module!=="undefined")module.exports={iniciales,avatar};
})();
