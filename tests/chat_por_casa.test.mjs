// node tests/chat_por_casa.test.mjs
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const css=readFileSync(new URL('../chat-destinos.css',import.meta.url),'utf8');
const sql=readFileSync(new URL('../database/chat_enviar_por_casa_20261129.sql',import.meta.url),'utf8');

test('Se añade la opción Una casa a admin y Sistema Admin conservando las otras',()=>{
 assert.equal((html.match(/\['casa','Una casa'\]/g)||[]).length,2);
 assert.match(html,/\['residente','Un residente'\]/);
 assert.match(html,/\['residentes','Todos los residentes'\]/);
 assert.match(html,/\['sistema','Sistema Admin'\]/);
 assert.match(html,/\['admins','Todos los administradores'\]/);
 assert.match(html,/id="chatCasaPicker"/);
 assert.match(html,/id="chatCasaSelect"/);
 assert.match(html,/onchange="seleccionarChatCasa\(\)"/);
 assert.match(css,/#chatCasaSelect/);
 assert.match(html,/chat-destinos\.css\?v=2/);
});
test('El envío por casa muestra cantidad, pide confirmación y nunca envía a todos',()=>{
 assert.match(html,/function llenarCasasChat\(\)/);
 assert.match(html,/function residentesActivosDeCasaChat\(casaId\)/);
 assert.match(html,/p\.casa_id/);
 assert.match(html,/p\.estado_registro==='aprobado'/);
 assert.match(html,/p\.activo===true/);
 assert.match(html,/if\(mode==='casa'\)/);
 assert.match(html,/if\(!confirm\('¿Enviar este mensaje a Casa /);
 assert.match(html,/rpc='chat_enviar_casa'/);
 assert.match(html,/p_casa_id:casa\.id/);
 assert.match(html,/p_destino:'residentes'/);
 assert.match(html,/p_destino:'admins'/);
 assert.match(sql,/WHERE p\.casa_id=p_casa_id AND p\.rol='residente' AND p\.activo=true/);
 assert.match(sql,/VALUES\(v_persona\.id,v_rol\)/);
 assert.match(sql,/ON CONFLICT \(residente_id,destinatario_rol\)/);
 assert.match(sql,/INSERT INTO public\.chat_mensajes\(conversacion_id,autor_id,mensaje\)/);
});
test('La función SQL exige rol, casa activa y evita duplicados',()=>{
 assert.match(sql,/v_rol NOT IN \('admin','owner'\)/);
 assert.match(sql,/p\.id=v_uid AND p\.rol=v_rol AND p\.activo=true/);
 assert.match(sql,/p\.estado_registro='aprobado'/);
 assert.match(sql,/c\.id=p_casa_id AND c\.activo=true/);
 assert.match(sql,/p_solicitud_id IS NULL/);
 assert.match(sql,/ON CONFLICT \(solicitud_id\) DO NOTHING/);
 assert.match(sql,/ENABLE ROW LEVEL SECURITY/);
 assert.match(sql,/FOR SELECT TO authenticated USING\(remitente_id=\(SELECT auth\.uid\(\)\)\)/);
 assert.match(sql,/GRANT EXECUTE ON FUNCTION public\.chat_enviar_casa\(uuid,text,uuid\) TO authenticated/);
});
test('Los destinatarios se obtienen por casa y se excluyen residentes suspendidos',()=>{
 const i=html.indexOf('function residentesActivosDeCasaChat(casaId){');
 const j=html.indexOf('\nfunction llenarCasasChat(){',i);
 assert(i>=0&&j>i);
 const profileList=[
  {id:'a',casa_id:'63',rol:'residente',activo:true,estado_registro:'aprobado'},
  {id:'b',casa_id:'63',rol:'residente',activo:true,estado_registro:'aprobado'},
  {id:'c',casa_id:'45',rol:'residente',activo:true,estado_registro:'aprobado'},
  {id:'d',casa_id:'63',rol:'residente',activo:false,estado_registro:'aprobado'},
  {id:'e',casa_id:'63',rol:'residente',activo:true,estado_registro:'pendiente'},
  {id:'f',casa_id:'63',rol:'admin',activo:true,estado_registro:'aprobado'}
 ];
 const select=new Function('profiles',html.slice(i,j)+';return residentesActivosDeCasaChat;')(profileList);
 assert.deepEqual(select('63').map(p=>p.id),['a','b']);
 assert.deepEqual(select('45').map(p=>p.id),['c']);
 assert.deepEqual(select('40'),[]);
});
test('La página conserva JavaScript válido',()=>{
 for(const [,inline] of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g))new Function(inline);
});
