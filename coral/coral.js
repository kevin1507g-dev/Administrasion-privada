/* Coral en la nube: interfaz. Los permisos se validan en la función coral-nube. */
"use strict";
const $=s=>document.querySelector(s);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const sb=supabase.createClient("https://nndlfkuelwpwklldvtfo.supabase.co","sb_publishable_f5ZypC_Rs-07K5mKwV-j5A_JrUqHzW_");
const pref={get(k,d){try{return localStorage.getItem("coral_"+k)??d}catch{return d}},set(k,v){try{localStorage.setItem("coral_"+k,v)}catch{}}};
// Ejecuta las funciones junto a la base de datos (us-west-2): cada consulta tarda mucho menos.
const fn=n=>n+"?forceFunctionRegion=us-west-2";
let dentro=false,ocupada=false,codigo=null;

async function detalle(error,respaldo){try{return (await error.context.clone().json()).error||respaldo}catch{return respaldo}}
async function api(kind,datos={}){
 const {data,error}=await sb.functions.invoke(fn("coral-nube"),{body:{kind,...datos}});
 if(error){
  const st=error.context?.status,m=await detalle(error,"No pude conectar con Coral. Revisa tu internet.");
  if(st===401||st===403)entrada(st===403?m:"Tu sesión terminó. Entra de nuevo.");
  throw Error(m);
 }
 return data;
}
function toast(t){const d=document.createElement("div");d.textContent=t;$("#toast").append(d);setTimeout(()=>d.remove(),6000)}

/* ---------- sesión ---------- */
function entrada(msg=""){dentro=false;micOff();callar();$("#login").style.display="grid";$("#logErr").textContent=msg}
$("#loginF").onsubmit=async e=>{e.preventDefault();const u=$("#usu").value.trim(),password=$("#pas").value,b=$("#entrar");
 b.disabled=true;b.textContent="Entrando…";$("#logErr").textContent="";
 try{
  if(u.includes("@")){const {error}=await sb.auth.signInWithPassword({email:u,password});if(error)throw Error("Correo o contraseña incorrectos.")}
  else{
   const {data,error}=await sb.functions.invoke("login-by-name",{body:{nombre:u,password}});
   if(error)throw Error(await detalle(error,"Nombre o contraseña incorrectos."));
   if(data?.error)throw Error(data.error);
   const s=data?.session||data;
   const r=await sb.auth.setSession({access_token:s?.access_token,refresh_token:s?.refresh_token});
   if(r.error)throw Error("No se pudo iniciar la sesión.");
  }
  $("#pas").value="";await inicio();
 }catch(x){$("#logErr").textContent=x.message}
 finally{b.disabled=false;b.textContent="Entrar"}};
$("#salir").onclick=async()=>{if(!confirm("¿Cerrar sesión? También se cierra la de Privada Beteles en este navegador."))return;await sb.auth.signOut({scope:"local"});$("#msgs").replaceChildren();entrada()};
async function inicio(){const d=await api("inicio");dentro=true;$("#login").style.display="none";$("#msgs").replaceChildren();
 d.mensajes.forEach(m=>msg(m.rol==="user"?"u":"a",m.contenido));if(!d.mensajes.length)bienvenida();pintar(d)}

/* ---------- conversación ---------- */
function modo(m,l){document.body.dataset.mode=m;$("#stateLbl").textContent=l}
const reposo=()=>modo("idle",oyendo?($("#wake").checked?"Di «Hey, Coral»":"Te escucho"):"En espera");
function md(t){return esc(t).replace(/```([\s\S]*?)```/g,(_,c)=>'<code style="display:block;white-space:pre">'+c.trim()+"</code>").replace(/`([^`\n]+)`/g,"<code>$1</code>")
 .replace(/\[([^\]\n]+)\]\((https:\/\/[^\s)]+)\)/g,'<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
 .replace(/\*\*([^*\n]+)\*\*/g,"<b>$1</b>").replace(/^#{1,4}\s+(.+)$/gm,"<b>$1</b>").replace(/^\s*[-*]\s+/gm,"• ")}
const bajar=()=>{$("#msgs").scrollTop=1e9};
function msg(c,t){$(".welcome")?.remove();const d=document.createElement("div");d.className="m "+c;if(c==="a")d.innerHTML=md(t);else d.textContent=t;$("#msgs").append(d);bajar();return d}
function bienvenida(){const d=document.createElement("section");d.className="welcome";
 d.innerHTML='<h2>Hola, soy Coral. ¿En qué te ayudo hoy?</h2><p>Conozco toda la plataforma: puedo consultarla, explicarte cómo se usa y hacer cambios cuando los apruebes.</p><div class="starters"></div>';
 for(const q of ["Resumen de hoy del residencial","Casas con más adeudos","Ingresos y gastos de este mes","¿Qué hay por atender?","¿Qué recordatorios tengo?","¿Qué puedes hacer?"]){
  const b=document.createElement("button");b.type="button";b.textContent=q;b.onclick=()=>enviar(q);d.lastChild.append(b)}
 $("#msgs").append(d)}
function ocupar(si){ocupada=si;$("#enviar").disabled=si;$(".thinking")?.remove();if(si){const d=document.createElement("div");d.className="thinking";d.setAttribute("aria-label","Pensando");d.innerHTML="<i></i><i></i><i></i>";$("#msgs").append(d);bajar();modo("think","Pensando…")}}
// Con voz, el texto espera al audio y aparece al ritmo en que Coral habla. Sin voz, aparece conforme se escribe.
let volcar=null; // muestra de inmediato el texto pendiente si se interrumpe la voz
async function pedir(kind,datos){
 callar();ocupar(true);pausarMic();
 let burbuja=null,texto="",visto="",pendiente=false,fallo=null,conVoz=$("#speak").checked;
 const mostrar=s=>{if(!s||s===visto)return;visto=s;if(!burbuja){$(".thinking")?.remove();burbuja=msg("a","")}burbuja.innerHTML=md(s);bajar()};
 const voz=locutor(mostrar),alTurno=()=>{conVoz=false;mostrar(texto)};volcar=alTurno;
 try{
  const r=await api(kind,{...datos,stream:true});
  const lector=r.body.pipeThrough(new TextDecoderStream()).getReader();let resto="",completo=false;
  while(true){
   const {done,value}=await lector.read();if(done)break;
   const partes=(resto+value).split("\n\n");resto=partes.pop();
   for(const p of partes){
    const e=JSON.parse(p.slice(6));
    if(e.t==="texto"){texto+=e.v;voz.agregar(e.v);if(!conVoz&&!pendiente){pendiente=true;requestAnimationFrame(()=>{pendiente=false;mostrar(texto)})}}
    else if(e.t==="paso"){voz.soltar();voz.reiniciar();texto=""}
    else if(e.t==="fin"){if(!texto)voz.agregar(e.texto);texto=e.texto;voz.cerrar();completo=true;ocupada=false;$("#enviar").disabled=false;if(!conVoz){mostrar(texto);if(voz.vigente())reposo()}}
    else if(e.t==="error")throw Error(e.error);
    else if(e.t==="estado"){completo=true;pintar(e)}
   }}
  if(!completo)throw Error("Se cortó la conexión. Intenta de nuevo.");
 }catch(e){fallo=e;voz.cerrar();if(voz.vigente())callar()}
 if(!fallo){await voz.termina;if(volcar===alTurno)mostrar(texto)}
 if(volcar!==alTurno&&!voz.vigente()&&ocupada)return !fallo; // ya hay otra petición en curso
 volcar=null;ocupar(false);
 if(fallo){msg("a e",fallo.message);modo("error","Error")}else reposo();
 seguirMic();return !fallo}
async function enviar(t){t=(t||"").trim();if(!t||ocupada)return;callar();desbloquear();msg("u",t);await pedir("mensaje",{texto:t})}
$("#sendF").onsubmit=e=>{e.preventDefault();if(ocupada)return;const t=$("#txt").value;$("#txt").value="";ajustar();enviar(t)};
function ajustar(){const t=$("#txt");t.style.height="auto";t.style.height=Math.min(t.scrollHeight+2,120)+"px"}
$("#txt").oninput=ajustar;$("#txt").onkeydown=e=>{if(e.key==="Enter"&&!e.shiftKey&&!e.isComposing&&matchMedia("(pointer:fine)").matches){e.preventDefault();$("#sendF").requestSubmit()}};
$("#nueva").onclick=async()=>{if(ocupada||!confirm("¿Borrar esta conversación y empezar otra? Tus recordatorios y lo que recuerdo de ti se conservan."))return;try{await api("limpiar");callar();$("#msgs").replaceChildren();bienvenida()}catch(e){toast(e.message)}};

/* ---------- voz: la misma de la app residencial ---------- */
const SILENCIO="data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";
const VELOCIDAD=1.1;
const audio=new Audio();audio.defaultPlaybackRate=VELOCIDAD;let turno=0,fin=null;
$("#speak").checked=pref.get("voz","1")==="1";
$("#speak").onchange=e=>{pref.set("voz",e.target.checked?"1":"0");e.target.checked?desbloquear():callar()};
let listo=false;function desbloquear(){if(listo||!$("#speak").checked)return;audio.src=SILENCIO;audio.play().then(()=>{listo=true},()=>{})} // iPhone exige un toque
function callar(){turno++;const v=volcar;volcar=null;v?.();audio.pause();window.speechSynthesis?.cancel();fin?.();fin=null}
const limpio=t=>t.replace(/```[\s\S]*?```/g," ").replace(/\[([^\]]+)\]\([^)]*\)/g,"$1").replace(/https?:\/\/\S+/g,"").replace(/[*#`_|]/g,"").trim().slice(0,700);
// Habla la primera oración en cuanto está lista y prepara el resto mientras suena.
function locutor(mostrar){
 const n=turno,vigente=()=>n===turno;let buf="",partes=0,previo="",cola=Promise.resolve(),listo;
 const termina=new Promise(r=>listo=r).then(()=>cola);
 const decir=crudo=>{
  if(!vigente()||!$("#speak").checked||!crudo.trim())return;
  const t=limpio(crudo),antes=previo,todo=antes+crudo;previo=todo;partes++;
  const audio=t.length>1?pedirVoz(t):null;
  cola=cola.then(async()=>{if(!vigente())return;if(audio)await sonar(t,audio,n,f=>mostrar(recorte(antes,crudo,f)));if(vigente())mostrar(todo)})};
 return {termina,vigente,
  agregar(v){buf+=v;if(partes)return;const m=buf.match(/^[\s\S]{20,}?[.!?…:](?=\s)|^[\s\S]{20,}?(?=\n)/);if(m){decir(m[0]);buf=buf.slice(m[0].length)}},
  soltar(){decir(buf);buf=""},reiniciar(){previo="";partes=0},cerrar(){this.soltar();listo()}}}
// Texto visible cuando la voz va en la fracción f: palabras completas y sin formato a medias.
function recorte(antes,crudo,f){
 if(f>=1)return antes+crudo;
 let k=Math.ceil(crudo.length*f)+1;while(k<crudo.length&&/\S/.test(crudo[k]))k++;
 let s=(antes+crudo.slice(0,k)).replace(/\[[^\]\n]*(\]\([^)\n]*)?$/,"").replace(/\*\*$/,"");
 if((s.match(/\*\*/g)||[]).length%2)s=s.trimEnd()+"**";
 return s}
function pedirVoz(t){
 const p=sb.functions.invoke(fn("ia-voz"),{body:{text:t,voice:"coral"}}).then(({data,error})=>!error&&data instanceof Blob&&data.size?data:null,()=>null);
 return Promise.race([p,new Promise(r=>setTimeout(r,9000,null))])} // si tarda demasiado, usa la voz del teléfono
function seguir(avance,fraccion){let vivo=true;const paso=()=>{if(!vivo)return;avance(Math.min(.999,Math.max(0,fraccion())));requestAnimationFrame(paso)};paso();return()=>{vivo=false}}
async function sonar(t,pedido,n,avance){
 let parar=null;
 try{
  const data=await pedido;if(n!==turno)return;if(!data)throw 0;
  const u=URL.createObjectURL(new Blob([data],{type:"audio/mpeg"}));audio.src=u;audio.playbackRate=VELOCIDAD;
  try{await new Promise((ok,no)=>{fin=ok;audio.onended=ok;audio.onerror=no;
   audio.onplaying=()=>{if(parar||n!==turno)return;modo("speak","Hablando");parar=seguir(avance,()=>audio.currentTime/(Number.isFinite(audio.duration)&&audio.duration>0?audio.duration:t.length/14))};
   audio.play().catch(no)})}
  finally{audio.onplaying=null;URL.revokeObjectURL(u)}
 }catch{
  parar?.();parar=null;
  if(n===turno&&window.speechSynthesis)await new Promise(ok=>{fin=ok;const s=new SpeechSynthesisUtterance(t),dura=t.length/14*1000;s.lang="es-MX";s.onend=s.onerror=ok;
   s.onstart=()=>{const ini=performance.now();modo("speak","Hablando");parar??=seguir(avance,()=>(performance.now()-ini)/dura)};
   speechSynthesis.speak(s);setTimeout(()=>{if(!parar)ok()},2500);setTimeout(ok,dura*2+5000)});
 }
 parar?.();fin=null}
$("#headOrb").onclick=$("#core").onclick=callar;

/* ---------- micrófono: conversación continua con la app abierta ---------- */
const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
let rec=null,oyendo=false,pausa=false,activaHasta=0;
function arrancar(){
 if(!oyendo||pausa||rec||document.hidden)return;
 const r=rec=new SR();r.lang="es-MX";r.interimResults=false;r.maxAlternatives=1;
 r.onresult=e=>{let t=e.results[0][0].transcript.trim();
  if($("#wake").checked){const m=t.match(/^\W*(?:(?:hey|ey|oye|hola|ok)[,\s]+)?(?:coral|corral|koral)\b[,.\s]*(.*)$/i);
   if(m)t=m[1];else if(Date.now()>activaHasta)return;
   activaHasta=Date.now()+30000;if(!t){toast("Te escucho");return}}
  enviar(t)};
 r.onerror=e=>{if(e.error==="not-allowed"||e.error==="service-not-allowed"){toast("Permite el micrófono para esta página.");micOff()}};
 r.onend=()=>{if(rec===r)rec=null;setTimeout(arrancar,300)};
 try{r.start()}catch{rec=null}}
function pausarMic(){pausa=true;const r=rec;rec=null;if(r){r.onend=r.onresult=null;r.abort()}}
function seguirMic(){pausa=false;if(oyendo){if($("#wake").checked)activaHasta=Date.now()+15000;arrancar()}}
function micOn(){if(!SR){toast("Este navegador no reconoce voz. Usa el micrófono del teclado.");$("#wake").checked=false;return}
 desbloquear();oyendo=true;pausa=ocupada;$("#mic").classList.add("on");$("#mic").setAttribute("aria-pressed","true");reposo();arrancar()}
function micOff(){oyendo=false;pausarMic();pausa=false;$("#wake").checked=false;$("#mic").classList.remove("on");$("#mic").setAttribute("aria-pressed","false");if(!ocupada)reposo()}
$("#mic").onclick=()=>oyendo?micOff():micOn();
$("#wake").onchange=e=>{if(e.target.checked){activaHasta=0;oyendo?reposo():micOn()}else if(oyendo)micOff()};

/* ---------- paneles ---------- */
const NOMBRES={write_file:"Escribir un archivo",create_folder:"Crear una carpeta",move_path:"Mover",copy_path:"Copiar",delete_path:"Enviar a la papelera",open_app:"Abrir",close_app:"Cerrar una aplicación",media_key:"Controlar el sonido"};
const cuando=s=>new Intl.DateTimeFormat("es-MX",{timeZone:"America/Mexico_City",dateStyle:"medium",timeStyle:"short"}).format(new Date(s));
function pintar(d){
 if(d.por_aprobar)$("#pend").innerHTML=d.por_aprobar.map(o=>`<div class="item confirm"><b>${o.herramienta.startsWith("app_")?"¿Lo hago en Privada Beteles?":esc(NOMBRES[o.herramienta]||o.herramienta)+" en tu PC"}</b><pre>${esc(o.argumentos.resumen||Object.entries(o.argumentos).map(([k,v])=>k+": "+(typeof v==="string"?v:JSON.stringify(v))).join("\n"))}</pre><div class="acciones"><button class="btn ok" data-ok="${esc(o.id)}">Aprobar</button><button class="btn bad" data-no="${esc(o.id)}">Rechazar</button></div></div>`).join("");
 const x=(tipo,id,que)=>`<button class="x" data-${tipo}="${Number(id)}" aria-label="Borrar: ${esc(que)}">×</button>`;
 if(d.recordatorios)$("#rems").innerHTML=d.recordatorios.map(r=>`<div class="item fila"><div><b>${esc(r.mensaje)}</b><br><small>${esc(cuando(r.proximo_at))}${r.repetir==="no"?"":" · "+esc(r.repetir)}</small></div>${x("rem",r.id,r.mensaje)}</div>`).join("")||"<small>No tienes recordatorios.</small>";
 if(d.memoria)$("#mem").innerHTML=d.memoria.map(m=>`<div class="item fila"><div>${esc(m.contenido)}</div>${x("mem",m.id,m.contenido)}</div>`).join("")||"<small>Todavía nada. Dime «recuerda que…».</small>";
 if(d.pc)pintarPc(d.pc)}
function pintarPc(p){
 $("#dPc").className="dot"+(p.en_linea?" on":"");$("#pcLbl").textContent=p.en_linea?"PC conectada":p.vinculada?"PC apagada":"Tu asistente personal";
 if(p.vinculada)codigo=null;
 if(codigo)return;
 const s=p.estado||{},barra=(n,v)=>{v=Math.max(0,Math.min(100,Number(v)||0));return `<div class="kv"><span>${esc(n)}</span><span>${v}%</span></div><div class="bar ${v>85?"hi":""}"><i style="width:${v}%"></i></div>`};
 $("#pc").innerHTML=!p.vinculada?'<p class="nota">Coral funciona sin tu PC. Conéctala solo si quieres que abra programas o busque archivos en ella.</p><button class="btn" id="pcConectar">Conectar mi PC</button>':
  `<p class="nota">${esc(p.nombre||"PC")}: ${p.en_linea?"conectada":"sin conexión"+(p.visto_at?". Última vez: "+esc(cuando(p.visto_at)):"")}</p>`+
  (p.en_linea&&s.cpu_percent!=null?barra("CPU",s.cpu_percent)+barra("Memoria",s.memory_percent)+(s.disks||[]).map(k=>barra("Disco "+k.mount,k.used_percent)).join(""):"")+'<button class="btn bad" id="pcQuitar">Desvincular</button>'}
document.addEventListener("click",async e=>{const b=e.target.closest("button");if(!b)return;const {ok:si,no,rem,mem}=b.dataset;
 try{
  if(si||no){if(ocupada)return;desbloquear();$("#pend").replaceChildren();await pedir("resolver",{id:si||no,aprobar:!!si});actualizar()}
  else if(rem&&confirm("¿Borrar este recordatorio?"))pintar(await api("recordatorio_borrar",{id:+rem}));
  else if(mem&&confirm("¿Olvidar este dato?"))pintar(await api("memoria_borrar",{id:+mem}));
  else if(b.id==="pcConectar"){b.disabled=true;codigo=(await api("pc_codigo")).codigo;
   $("#pc").innerHTML=`<p class="nota">En tu PC, dentro de la carpeta de Coral, abre PowerShell y ejecuta:</p><pre class="cmd">.venv\\Scripts\\python.exe -m jarvis nube conectar</pre><p class="nota">Después escribe este código. Vence en 10 minutos.</p><div class="codigo">${esc(codigo)}</div><button class="btn" id="pcListo">Listo</button>`}
  else if(b.id==="pcListo"){codigo=null;await actualizar()}
  else if(b.id==="pcQuitar"&&confirm("¿Desvincular tu PC? Coral ya no podrá usarla."))pintar(await api("pc_desvincular"));
 }catch(x){b.disabled=false;toast(x.message)}});
$("#remF").onsubmit=async e=>{e.preventDefault();try{pintar(await api("recordatorio_crear",{mensaje:$("#remMsg").value,cuando:$("#remWhen").value.replace("T"," "),repetir:$("#remRep").value}));e.target.reset();toast("Recordatorio creado")}catch(x){toast(x.message)}};
document.querySelectorAll(".mobnav button").forEach(b=>b.onclick=()=>{document.querySelectorAll(".mobnav button").forEach(x=>x.classList.toggle("sel",x===b));$("#main").className=b.dataset.v==="center"?"":"show-"+b.dataset.v;if(b.dataset.v!=="center")actualizar()});
async function actualizar(){if(dentro&&!ocupada&&!document.hidden)try{const d=await api("estado");if(!ocupada)pintar(d)}catch{}}
setInterval(actualizar,60000);
document.addEventListener("visibilitychange",()=>{if(!document.hidden){actualizar();arrancar()}});
const red=()=>{$("#offline").hidden=navigator.onLine};addEventListener("online",()=>{red();actualizar()});addEventListener("offline",red);red();
if("serviceWorker" in navigator)navigator.serviceWorker.register("./sw.js").catch(()=>{});
sb.auth.getSession().then(({data})=>data.session?inicio().catch(e=>{if($("#login").style.display!=="grid")msg("a e",e.message)}):entrada());
