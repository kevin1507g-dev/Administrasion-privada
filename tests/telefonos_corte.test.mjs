import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const sql = readFileSync(new URL('../database/telefonos_corte_20261221.sql', import.meta.url), 'utf8');
const fn = readFileSync(new URL('../supabase/functions/corte-llamar-residente/index.ts', import.meta.url), 'utf8');
const tabs = readFileSync(new URL('../telefonos-admin-secciones.js', import.meta.url), 'utf8');

test('resumen cuenta casas por estado', () => {
 const { resumen } = require('../telefonos-pendientes.js');
 assert.deepEqual(resumen([{estado:'listo'},{estado:'sin_telefono'},{estado:'sin_verificar'},{estado:'sin_telefono'}]),
  {total:4,sin_telefono:2,sin_verificar:1,listo:1});
});

test('pestañas e index cablean quién falta y avisos de corte', () => {
 assert.match(html, /telefonos-pendientes\.js\?v=1/);
 assert.match(html, /id="telefonosPendientesCard" class="card adminOnly hidden"/);
 assert.match(html, /id="corteLlamadasCard" class="card adminOnly hidden"/);
 assert.match(tabs, /id:"pendientes".*roles:\["owner","admin"\]/);
 assert.match(tabs, /id:"corte".*roles:\["owner","admin"\]/);
});

test('el menú agrupa lo monetario en Cobros y pagos', () => {
 const i = html.indexOf('<div class="navSectionLabel">Cobros y pagos</div>');
 const j = html.indexOf('<div class="navSectionLabel">Comunidad</div>');
 const bloque = html.slice(i, j);
 assert.ok(i > 0 && j > i);
 for (const b of ["show('cuotas')", "show('pagos')", "show('deudas')", "show('finanzas')", "show('gastos')"]) assert.ok(bloque.includes(b), b);
});

test('corte = vencimiento + 10, solo teléfonos verificados con consentimiento, sin números al navegador', () => {
 assert.match(sql, /q\.vencimiento\+10 as corte/);
 assert.match(sql, /verificado_at is not null and t\.consentimiento_at is not null/);
 assert.match(sql, /grant execute on function public\.corte_llamadas_preparar\(text\) to service_role/);
 assert.match(sql, /revoke all on function public\.corte_llamadas_preparar\(text\) from public,anon,authenticated/);
 assert.match(sql, /unique\(casa_id,fecha_corte,dias_antes\)/);
 assert.match(fn, /voice="'\+VOZ_TWILIO\+'"/);
 assert.match(fn, /"Polly\.Mia-Neural"/);
 assert.doesNotMatch(fn, /console\.log\([^)]*numero/);
});
