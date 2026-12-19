import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const sql=readFileSync(new URL('../database/esp32_historial_huellas_20261219.sql',import.meta.url),'utf8');
function fn(name){
 const i=html.indexOf('function '+name+'(');assert.ok(i>=0,name);
 let depth=0,j=html.indexOf('{',i);
 for(let k=j;k<html.length;k++){if(html[k]==='{')depth++;else if(html[k]==='}'&&--depth===0)return html.slice(i,k+1);}
}
const ctx=new Function(fn('esp32PanelActor')+fn('esp32PanelMetodo')+fn('esp32PanelHouse')+';return {esp32PanelActor,esp32PanelMetodo,esp32PanelHouse};')();

test('historial ESP32: huella de familiar sin cuenta muestra nombre, parentesco y casa',()=>{
 const cmd={actor_name:'Sandra rubio',actor_role:'familiar',actor_nota:'Mama',actor_house:'52',metodo:'huella',huella_slot:61};
 assert.equal(ctx.esp32PanelActor(cmd),'Sandra rubio · Familiar sin cuenta (Mama)');
 assert.equal(ctx.esp32PanelHouse(cmd),'Casa 52');
 assert.equal(ctx.esp32PanelMetodo(cmd),'🖐️ Huella #61');
});
test('historial ESP32: distingue app, huella de residente y Sistema Admin',()=>{
 assert.equal(ctx.esp32PanelMetodo({metodo:'app'}),'📱 App');
 assert.equal(ctx.esp32PanelMetodo({metodo:'repartidor'}),'🛵 Repartidor');
 assert.equal(ctx.esp32PanelMetodo({}),'');
 assert.equal(ctx.esp32PanelActor({actor_name:'Kevin',actor_role:'owner'}),'Kevin · Sistema Admin');
 assert.match(html,/\(targetLabels\[cmd\.target\]\|\|'Desconocido'\)\+\(esp32PanelMetodo\(cmd\)/);
});
test('SQL: el historial une huella_personas y huella_eventos y sigue validando admin',()=>{
 assert.match(sql,/left join public\.huella_personas hp on hp\.id = cmd\.persona_id/);
 assert.match(sql,/from access_private\.huella_eventos e\s+where e\.command_id = cmd\.id/);
 assert.match(sql,/when he\.id is not null then 'huella'/);
 assert.match(sql,/p\.rol in \('admin','owner'\)/);
 assert.match(sql,/security definer\s+set search_path to ''/);
});
