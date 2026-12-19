import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const leer=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
const html=leer('index.html'),js=leer('huellas-control-acceso.js'),sql=leer('database/huellas_bloqueo_control_acceso_20261219.sql');

test('sección renombrada a Control de acceso',()=>{
 assert.match(html,/<h2>🚧 Control de acceso<\/h2>/);
 assert.equal((html.match(/onclick="show\('porton'\)">🚧 Control de acceso</g)||[]).length,2);
 assert.doesNotMatch(html,/>🚧 Controles de portón</);
 assert.doesNotMatch(html,/<h2>Controles de portón<\/h2>/);
});
test('cuadros de huellas dentro de Control de acceso',()=>{
 const i=html.indexOf('<section id="porton"'),j=html.indexOf('</section>',i),sec=html.slice(i,j);
 assert.match(sec,/id="huellasCasaCard"/);
 assert.match(sec,/id="huellasCasaLista"/);
 assert.match(sec,/id="huellasMiCasaRows"/);
 assert.match(html,/huellas-control-acceso\.js\?v=1/);
 assert.match(html,/huellas-control-acceso\.css\?v=1/);
 assert.match(html,/if\(id==='porton'\)\{void window\.controlesBloqueosActualizar\?\.\(true\);void window\.huellasControlAccesoCargar\?\.\(\);\}/);
});
test('el módulo usa solo RPC y escapa el contenido',()=>{
 assert.match(js,/sb\.rpc\('huella_control_casas'\)/);
 assert.match(js,/sb\.rpc\('huella_bloquear',\{p_ids:ids,p_bloquear:bloquear,p_motivo:motivo\|\|null\}\)/);
 assert.doesNotMatch(js,/sb\.from\(/);
 assert.match(js,/e\(h\.titular\)/);
 assert.match(js,/if\(h\.puede_bloquear\)/);
});
test('SQL: bloqueo aplicado en huella_acceso y permisos por rol',()=>{
 assert.match(sql,/add column if not exists bloqueada boolean not null default false/);
 assert.match(sql,/when s\.bloqueada then 'Huella bloqueada por la administración\.'/);
 assert.match(sql,/perform access_private\.huella_admin_actual\(\);/);
 assert.match(sql,/access_private\.huella_puede_operar\(p_uid, s\)/);
 assert.match(sql,/revoke all on function access_private\.huella_puede_bloquear\(uuid, public\.solicitudes_huella\) from public, anon, authenticated/);
 assert.match(sql,/yo\.rol <> 'residente' or coalesce\(s\.casa_id, rp\.casa_id, hp\.casa_id\) = yo\.casa_id/);
 // El bloqueo no pide borrar la huella del lector.
 const i=sql.indexOf("when s.bloqueada");
 assert.doesNotMatch(sql.slice(i,i+2500),/'borrar',true/);
});
