// Pruebas locales del aviso por llamada desde el Portero Virtual: no llaman a Twilio.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";

const fn=readFileSync(new URL("../supabase/functions/interfon-llamar-residente/index.ts",import.meta.url),"utf8");
const client=readFileSync(new URL("../interfon-llamada-portero.js",import.meta.url),"utf8");
const owner=readFileSync(new URL("../interfon-residentes-owner.js",import.meta.url),"utf8");
const sql=readFileSync(new URL("../database/interfon_portero_llamada_residente_20261206.sql",import.meta.url),"utf8");
const html=readFileSync(new URL("../repartidor.html",import.meta.url),"utf8");

// Extrae las funciones puras de la Edge Function quitando las anotaciones de tipo.
function helpers(){
 const start=fn.indexOf("export const TIPOS");
 const end=fn.indexOf("const config=()=>");
 const code=fn.slice(start,end)
  .replace(/export /g,"")
  .replace(/:Record<string,string>/g,"")
  .replace(/\(valor:unknown,max:number\):string/,"(valor,max)")
  .replace(/\(casa:string,tipo:string,nombre:string,empresa:string,motivo:string\):string/,"(casa,tipo,nombre,empresa,motivo)")
  .replace(/\(texto:string\)/,"(texto)")
  .replace(/\(s:string\)/,"(s)")
  .replace(/\(accion:string\)/,"(accion)")
  .replace(/\(mensaje:string,accion:string\):string/,"(mensaje,accion)")
  .replace(/\(respuesta:string,accion:string,confirmar="",extra:\{minutos\?:number,motivo\?:string\}=\{\}\):string/,"(respuesta,accion,confirmar=\"\",extra={})")
  .replace(/extra\.minutos!/g,"extra.minutos");
 return new Function(code+";return {TIPOS,CASA_RE,limpiar,construirMensaje,twiml,twimlTecla,OPCIONES};")();
}

test("El texto del visitante no puede inyectar TwiML",()=>{
 const {limpiar,twiml,construirMensaje}=helpers();
 const malicioso='Juan</Say><Dial>+5215555555555</Dial><Say>';
 const limpio=limpiar(malicioso,60);
 assert.doesNotMatch(limpio,/[<>]/);
 const xml=twiml(construirMensaje("63","paqueteria",limpio,"Amazon & Co","Entrega https://x.y/z"),"https://h/f?evento=tecla&id=1");
 assert.equal((xml.match(/<Dial/g)||[]).length,0);
 assert.equal(limpiar("a".repeat(200),60).length,60);
 assert.doesNotMatch(limpiar("ver https://phish.example/a",80),/https?:/);
});

test("Solo casas 40–66 y tipos conocidos",()=>{
 const {CASA_RE,TIPOS}=helpers();
 for(const c of ["40","52","66"])assert.match(c,CASA_RE);
 for(const c of ["39","67","6","063","63 "])assert.doesNotMatch(c,CASA_RE);
 assert.deepEqual(Object.keys(TIPOS).sort(),["comida","farmacia","otro","paqueteria","visita"]);
});

test("La función nunca devuelve el número y valida la firma de Twilio",()=>{
 assert.match(fn,/X-Twilio-Signature/);
 assert.match(fn,/params\.get\("AccountSid"\)!==config\(\)\.sid/);
 assert.doesNotMatch(fn,/json\(\{[^}]*numero/);
 assert.doesNotMatch(fn,/esp32|relay|rele|apertura_confirmar/i);
});

test("La base de datos exige casa habilitada, teléfono verificado y límites",()=>{
 assert.match(sql,/habilitado is not true then return jsonb_build_object\('ok',false,'motivo','casa_sin_llamadas'\)/);
 assert.match(sql,/verificado_at is not null and t\.consentimiento_at is not null/);
 assert.match(sql,/portero_servicio_activo\(\)/);
 assert.match(sql,/interval '2 minutes'/);
 assert.match(sql,/>=3 then/);
 assert.match(sql,/>=40 then/);
 for(const f of ["iniciar(text,text,text)","sid(uuid,int,text)","resultado(uuid,text,text,int)","estado(uuid)"]){
  assert.match(sql,new RegExp("revoke all on function public\\.interfon_portero_llamada_"+f.replace(/[()]/g,"\\$&")+" from public,anon,authenticated"));
 }
});

test("La interfaz del QR agrega el botón y consulta el estado sin números",()=>{
 new Function(client);new Function(owner);
 assert.match(html,/interfon-llamada-portero\.js\?v=5/);
 assert.match(client,/accion:"iniciar"/);
 assert.match(client,/accion:"estado"/);
 assert.match(client,/simulacion"\)==="voz"/);
 assert.match(owner,/interfon_owner_llamadas_habilitar/);
});

test("El residente abre con 1 + 9 o rechaza con 2",()=>{
 const {twiml,twimlTecla,OPCIONES}=helpers();
 const accion="https://x.supabase.co/functions/v1/interfon-llamar-residente?evento=tecla&id=abc";
 const confirmar=accion+"&paso=confirmar";
 const xml=twiml("Mensaje de prueba",accion);
 assert.equal((xml.match(/<Gather /g)||[]).length,2);
 assert.match(xml,/action="https:\/\/x\.supabase\.co\/functions\/v1\/interfon-llamar-residente\?evento=tecla&amp;id=abc"/);
 assert.match(OPCIONES,/1 para abrir/);
 assert.match(OPCIONES,/2 para rechazar/);
 const conf=twimlTecla("confirmar_apertura",accion,confirmar,{minutos:5});
 assert.match(conf,/paso=confirmar/);
 assert.match(conf,/por 5 minutos[\s\S]*marque 9/);
 assert.match(conf,/No se confirmó la apertura/);
 assert.doesNotMatch(twimlTecla("confirmar_apertura",accion,""),/<Gather[^>]*paso=confirmar/);
 assert.match(twimlTecla("abierto",accion,confirmar,{minutos:5}),/Se abrió el portón[\s\S]*5 minutos[\s\S]*<Hangup\/>/);
 assert.match(twimlTecla("no_abrio",accion,confirmar,{motivo:"adeudo"}),/saldo pendiente[\s\S]*<Hangup\/>/);
 assert.match(twimlTecla("cancelada",accion,confirmar),/Apertura cancelada[\s\S]*<Gather /);
 assert.match(twimlTecla("rechazado",accion),/Visita rechazada[\s\S]*<Hangup\/>/);
 assert.doesNotMatch(twimlTecla("invalida",accion),/<Say/);
 assert.match(fn,/paso&&paso!=="confirmar"/);
 assert.match(fn,/firmaTwilioValida\(req,params,callbackUrl\(id,"tecla",paso\)\)/);
 assert.match(fn,/paso==="confirmar"\?"interfon_portero_llamada_abrir":"interfon_portero_llamada_tecla"/);
 assert.match(client,/abierto:/);
 assert.match(client,/rechazado:/);
});

test("La apertura respeta las reglas de Paquetería y de la casa",()=>{
 const sqlAbrir=readFileSync(new URL("../database/interfon_portero_llamada_abrir_20261206.sql",import.meta.url),"utf8");
 assert.match(sqlAbrir,/p_digito is distinct from '9'/);
 assert.match(sqlAbrir,/apertura_solicitada_at<now\(\)-interval '60 seconds'/);
 assert.match(sqlAbrir,/v\.call_sid is distinct from p_sid/);
 for(const regla of ["portero_servicio_activo","interfon_casa_bloqueo","garbage_window","test_until","reservaciones","last_seen>now\\(\\)-interval '15 seconds'","interval '30 seconds'","7770123456"])
  assert.match(sqlAbrir,new RegExp(regla));
 assert.match(sqlAbrir,/control_suspendido/);
 assert.match(sqlAbrir,/adeudo/);
 assert.doesNotMatch(sqlAbrir,/auth\.uid\(\)\s*:=|set_config\('request\.jwt/);
 for(const f of ["tecla(uuid,text,text)","abrir(uuid,text,text)"])
  assert.match(sqlAbrir,new RegExp("revoke all on function public\\.interfon_portero_llamada_"+f.replace(/[()]/g,"\\$&")+" from public,anon,authenticated"));
});

test("Casa sin teléfono verificado: la llamada se transfiere a Sistema Admin",()=>{
 const sqlAdmin=readFileSync(new URL("../database/interfon_portero_llamada_admin_20261207.sql",import.meta.url),"utf8");
 assert.match(sqlAdmin,/t\.destino='sistema_admin' and t\.slot='sistema_admin'\s+and t\.verificado_at is not null and t\.consentimiento_at is not null/);
 assert.match(sqlAdmin,/Aviso para Sistema Admin: la casa /);
 assert.match(sqlAdmin,/t\.destino in \('casa','sistema_admin'\)/);
 assert.match(sqlAdmin,/'para_admin',para_admin/);
 assert.match(sqlAdmin,/grant execute on function public\.interfon_portero_llamada_iniciar\(text,text,text\) to service_role/);
 assert.match(fn,/para_admin:data\.para_admin===true/);
 assert.match(client,/Llamando a Administración/);
});

test("Solo queda el botón de llamada, el formulario se vacía y se avisa la salida",()=>{
 const sqlSalida=readFileSync(new URL("../database/interfon_portero_llamada_salida_20261207.sql",import.meta.url),"utf8");
 assert.match(client,/"porteroEnviar","porteroCodigoGrupo","porteroPedirConfirmacion"/);
 assert.match(client,/form\.onsubmit=/);
 assert.match(client,/vaciarFormulario\(\);/);
 assert.match(client,/ACCESO AUTORIZADO/);
 assert.match(client,/ACCESO NEGADO/);
 assert.match(client,/accion:"salida"/);
 assert.doesNotMatch(client+fn,/Usa «Verificar y continuar»/);
 assert.match(fn,/interfon_portero_llamada_salida/);
 assert.match(sqlSalida,/v\.estado<>'abierto'/);
 assert.match(sqlSalida,/interval '15 minutes'/);
 assert.match(sqlSalida,/insert into public\.notificaciones_push/);
 assert.match(sqlSalida,/p\.rol='residente' and p\.casa_id=v\.casa_id\) or \(v\.para_admin and p\.rol='owner'\)/);
 assert.match(sqlSalida,/grant execute on function public\.interfon_portero_llamada_salida\(uuid\) to service_role/);
});
