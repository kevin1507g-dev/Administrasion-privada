// node tests/portero_owner_autorizar_manual.test.mjs
// Regresión: botón manual para Owner sin reactivar la autorización previa de repartidores.
// El chat especial se conserva en su ventana propia; el texto no emite órdenes.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const ia=readFileSync(new URL("../asistente-ia.js",import.meta.url),"utf8");
const qr=readFileSync(new URL("../repartidor.html",import.meta.url),"utf8");
const css=readFileSync(new URL("../asistente-ia.css",import.meta.url),"utf8");
const index=readFileSync(new URL("../index.html",import.meta.url),"utf8");
const sql=readFileSync(new URL("../database/desactivar_autorizacion_personal_portero_20261105.sql",import.meta.url),"utf8");

new Function(ia);
for(const match of qr.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g))if(match[1].trim())new Function(match[1]);
assert.doesNotMatch(ia,/portero_owner_autorizar|authorizeSpecialConversation|🔓 Autorizar entrada/);
assert.doesNotMatch(index,/portero_owner_autorizar\(/);
// El chat especial vive en su ventana propia: responder, finalizar y abrir con confirmación manual.
assert.match(index,/async function enviarChatEspecialOwner/);
assert.match(index,/async function cerrarConversacionEspecialOwner/);
assert.match(index,/async function abrirPortonChatEspecialOwner/);
assert.match(index,/if\(profile\?\.rol!=='owner'\|\|!chatEspecialOwnerActual\|\|chatEspecialAbriendo/);
assert.match(index,/confirm\('¿Solicitar una apertura normal del portón/);
assert.match(index,/digital_access_request',\{p_target:'porton'\}/);
assert.match(index,/digital_access_status/);
assert.match(index,/chatEspecialAperturaPedida=true/);
assert.match(index,/id="ownerChatEspecialAbrir"/);
assert.doesNotMatch(css,/Acción manual de Sistema Admin/);
assert.match(sql,/REVOKE EXECUTE ON FUNCTION public\.portero_owner_autorizar\(uuid\) FROM authenticated/);
assert.match(qr,/action:'poll'/);
assert.match(qr,/action:'send'/);
console.log("PASS: botón manual exclusivo de Owner y Control Digital; RPC antigua sigue deshabilitada.");
