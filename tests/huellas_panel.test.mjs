// Pruebas locales: panel único de huellas organizado por casa (como «Controles»).
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import test from "node:test";

const leer=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const js=leer("huellas-panel.js");
const html=leer("index.html");

function entorno({rol="owner",orden="asc",buscar="",opciones=["aa01","aa02","ad0e"]}={}){
 const els={};
 const el=(id,extra={})=>els[id]={id,innerHTML:"",textContent:"",value:"",...extra,
  querySelectorAll:()=>[]};
 el("huellasPorCasa");el("huellasPendientes");el("huellasPanelEstado");
 el("ordenHuellas",{value:orden});el("buscarHuellas",{value:buscar});
 el("bioResidente",{options:opciones.map(v=>({value:v}))});
 const registros=[];
 const ctx={
  profile:{rol,activo:true,estado_registro:"aprobado"},
  profiles:[{id:"aa01",nombre:"Ana Pérez",rol:"residente",casa_id:"c2"},{id:"aa02",nombre:"Beto",rol:"residente",casa_id:"c10"},
   {id:"ad0e",nombre:"Admin Uno",rol:"admin",casa_id:null}],
  bioSolicitudesActuales:[
   {id:"5001",residente_id:"aa01",casa_id:"c2",dedo:"indice_derecho",estado:"registrada",created_at:"2026-12-01"},
   {id:"5002",residente_id:"aa02",casa_id:"c10",dedo:"indice_derecho",estado:"pendiente_captura",created_at:"2026-12-02"},
   {id:"5003",residente_id:"aa02",casa_id:"c10",dedo:"indice_izquierdo",estado:"cancelada",created_at:"2026-12-02"},
   {id:"5004",residente_id:"ad0e",casa_id:null,dedo:"pulgar_derecho",estado:"registrada",created_at:"2026-12-03"}],
  casaNumero:id=>({c2:"2",c10:"10",c7:"7"})[id]||"",
  bioAccionesHuella:(x)=>x.estado==="registrada"?`<button onclick="huellaBorrar('${x.id}')">Borrar</button>`:`<button onclick="huellaCapturar('${x.id}')">Capturar</button>`,
  actualizarSeleccionBiometrica:()=>{},
  alert:()=>{},
  document:{getElementById:id=>els[id]??null},
  Intl,Date,String,Object,Array,Set,Map
 };
 ctx.window=ctx;
 ctx.huellaPersonasDatos=()=>({personas:[{id:"bb01",nombre:"María López",nota:"Familiar",casa_id:"c7",casa:"7",
  huellas:[{id:"h1",dedo:"indice_derecho",estado:"error"}]}],error:""});
 ctx.huellaAdminRegistrar=d=>registros.push([els.bioResidente.value,d]);
 vm.createContext(ctx);vm.runInContext(js,ctx);
 ctx.huellasPanelRender();
 return {els,ctx,registros};
}
const casasEnOrden=h=>[...h.matchAll(/<summary[^>]*><strong>([^<]+)<\/strong>/g)].map(m=>m[1]);

test("Panel único: secciones de huellas en #biometrico y fuera de Solicitudes",()=>{
 for(const id of ["huellaLectorPanel","bioResidente","huellaPersonaForm","ordenHuellas","buscarHuellas","huellasPorCasa","huellasPendientes","huellaUsosLector"])
  assert.match(html,new RegExp(`id="${id}"`),id);
 assert.match(html,/huellas-panel\.js\?v=\d+/);
 assert.doesNotMatch(html,/solicitudesIr\('huellas'\)/);
 assert.match(html,/onclick="show\('biometrico'\)">🖐️ Huellas digitales/);
 new Function(js);
});

test("Agrupa por casa (Administración primero) y ordena menor → mayor / mayor → menor",()=>{
 const asc=entorno();
 assert.deepEqual(casasEnOrden(asc.els.huellasPorCasa.innerHTML),["🛡️ Administración y Sistema Admin","Casa 2","Casa 7","Casa 10"]);
 const desc=entorno({orden:"desc"});
 assert.deepEqual(casasEnOrden(desc.els.huellasPorCasa.innerHTML),["🛡️ Administración y Sistema Admin","Casa 10","Casa 7","Casa 2"]);
 assert.match(asc.els.huellasPanelEstado.textContent,/2 huellas registradas en 3 casas/);
});

test("Resumen por casa, columna de pulgar solo en Administración, canceladas fuera",()=>{
 const {els}=entorno();
 const h=els.huellasPorCasa.innerHTML;
 const bloques=h.split("<details").slice(1);
 const adminB=bloques.find(b=>b.includes("Administración y Sistema Admin"));
 const casa10=bloques.find(b=>b.includes("Casa 10"));
 assert.match(adminB,/Pulgar der\. 🚛 2 hojas/);
 assert.doesNotMatch(casa10,/Pulgar der/);
 assert.match(casa10,/1 persona · 0 registradas · 1 pendiente/);
 assert.doesNotMatch(h,/5003/);
 const casa7=bloques.find(b=>b.includes("Casa 7"));
 assert.match(casa7,/Sin cuenta · Familiar/);
 assert.match(casa7,/huellaPersonaRegistrar\('bb01','indice_derecho'\)/);
 assert.match(casa7,/huellaPersonaBaja\('bb01'\)/);
 assert.match(casa7,/⚠️ 1 con error/);
});

test("Pendientes de captura reúne cuentas y personas sin cuenta",()=>{
 const {els}=entorno();
 const p=els.huellasPendientes.innerHTML;
 assert.match(p,/Casa 10/);assert.match(p,/Beto/);assert.match(p,/huellaCapturar\('5002'\)/);
 assert.match(p,/María López/);
 assert.match(p,/eliminarSolicitudHuellaSistemaAdmin\('5002'\)/);
 assert.doesNotMatch(p,/Ana Pérez/);
 const admin=entorno({rol:"admin"});
 assert.doesNotMatch(admin.els.huellasPendientes.innerHTML,/eliminarSolicitudHuellaSistemaAdmin/);
});

test("Búsqueda por número de casa o nombre",()=>{
 assert.deepEqual(casasEnOrden(entorno({buscar:"maria"}).els.huellasPorCasa.innerHTML),["Casa 7"]);
 assert.deepEqual(casasEnOrden(entorno({buscar:"10"}).els.huellasPorCasa.innerHTML),["Casa 10"]);
 assert.match(entorno({buscar:"zzz"}).els.huellasPorCasa.innerHTML,/No hay casas ni personas/);
});

test("Registrar desde la lista solo para cuentas permitidas",()=>{
 const {els,ctx,registros}=entorno();
 assert.match(els.huellasPorCasa.innerHTML,/huellasPanelRegistrar\('aa02','indice_izquierdo'\)/);
 assert.doesNotMatch(els.huellasPorCasa.innerHTML,/huellasPanelRegistrar\('aa01','pulgar_derecho'\)/);
 ctx.huellasPanelRegistrar("aa02","indice_izquierdo");
 assert.deepEqual(registros,[["aa02","indice_izquierdo"]]);
 const sinPermiso=entorno({opciones:[]});
 assert.doesNotMatch(sinPermiso.els.huellasPorCasa.innerHTML,/huellasPanelRegistrar/);
 sinPermiso.ctx.huellasPanelRegistrar("aa02","indice_izquierdo");
 assert.equal(sinPermiso.registros.length,0);
});

test("Residentes no ven el panel administrativo",()=>{
 const {els}=entorno({rol:"residente"});
 assert.equal(els.huellasPorCasa.innerHTML,"");
});

test("Residentes ya no solicitan huellas (página y servidor)",()=>{
 const bio=leer("biometrico.js");
 const sql=leer("database/huellas_sin_solicitud_residente_20261212.sql");
 assert.doesNotMatch(html,/solicitarHuellaResidente\(|bioConsentimiento|Solicitar índice/);
 assert.match(html,/El registro de huellas lo hace <strong>la administración en persona<\/strong>/);
 assert.doesNotMatch(bio,/\.from\('solicitudes_huella'\)\.insert/);
 assert.doesNotMatch(bio,/cancelarSolicitudHuella\('/);
 assert.match(sql,/drop policy if exists huella_insert_solo_residente_su_casa/);
 assert.match(sql,/revoke insert on public\.solicitudes_huella from authenticated, anon;/);
 assert.match(sql,/p\.rol in \('admin','owner'\)[\s\S]*El registro de huellas lo hace la administración en persona/);
});

test("Panel de Administración en pestañas como Cuotas",()=>{
 const sec=leer("huellas-secciones.js");
 const css=leer("huellas-secciones.css");
 new Function(sec);
 assert.match(html,/huellas-secciones\.js\?v=\d+/);
 assert.match(html,/huellas-secciones\.css\?v=\d+/);
 for(const a of ["huellasPorCasa","huellasPendientes","bioResidente","huellaPersonaForm","huellaLectorPanel","huellaUsosLector"]){
  assert.match(sec,new RegExp(`anchor:"${a}"`));
  assert.match(html,new RegExp(`id="${a}"`));
 }
 assert.match(sec,/closest\("#biometrico > \.adminOnly > \.card"\)/);
 assert.match(html,/window\.huellasSeccionesAbrir\?\.\(\)/);
 assert.match(css,/#biometrico \.hu-tabs\{/);
 assert.match(css,/grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
 assert.match(js,/window\.huellasSeccionesContador\?\.\(nPend\)/);
});
