import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../tema-beteles.css', import.meta.url), 'utf8');
const { modeloSaldo, iconoPara, EMOJI } = require('../tema-beteles.js');

test('tema cargado al final, claro por defecto y colores del logotipo', () => {
 assert.ok(html.indexOf('tema-beteles.css') > html.indexOf('ui-modern.css'));
 assert.ok(html.indexOf('tema-beteles.css') < html.indexOf('</head>'));
 assert.match(html, /tema-beteles\.js\?v=1/);
 assert.match(html, /localStorage\.getItem\('residencial_ui_theme'\)\|\|'light'/);
 assert.match(html, /window\.temaBetelesActualizar\?\.\(\)/);
 assert.match(css, /--ui-sidebar:#0C3924/);
 assert.match(css, /Space Grotesk/);
});

test('fecha de corte = vencimiento + 10 días', () => {
 const hoy = '2026-12-21';
 assert.deepEqual(modeloSaldo([{saldo:0}], hoy), {estado:'al_corriente',saldo:0});
 const p = modeloSaldo([{saldo:60,vencimiento:'2026-12-14'}], hoy);
 assert.equal(p.estado,'pendiente'); assert.equal(p.corte,'2026-12-24'); assert.equal(p.dias,3);
 const s = modeloSaldo([{saldo:60,vencimiento:'2026-12-01'},{saldo:60,vencimiento:'2026-12-20'}], hoy);
 assert.equal(s.estado,'suspendido'); assert.equal(s.saldo,120);
 assert.equal(modeloSaldo([{saldo:60,vencimiento:'2026-12-11'}], hoy).estado,'suspendido');
 assert.equal(modeloSaldo([{saldo:60,vencimiento:'2026-12-12'}], hoy).dias,1);
});

test('iconos del menú por sección y emojis compuestos', () => {
 const b = on => ({getAttribute:()=>on});
 assert.equal(iconoPara(b("show('finanzas')")),'grafica');
 assert.equal(iconoPara(b("show('deudas')")),'moneda');
 assert.equal(iconoPara(b("activarNotificaciones()")),'campana');
 assert.equal(iconoPara(b("show('desconocida')")),null);
 for (const t of ['💹 Finanzas','👨‍👩‍👧 Miembros','⚖️ Avisos','🖐️ Huellas']) assert.ok(EMOJI.test(t), t);
 assert.equal('👨‍👩‍👧 Miembros de mi casa'.replace(EMOJI,''),'Miembros de mi casa');
});
