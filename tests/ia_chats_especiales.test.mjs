// Ejecutar: node tests/ia_chats_especiales.test.mjs
// Los chats especiales de repartidores ya no son una pestaña del asistente IA:
// se atienden en su propia ventana (diálogo) exclusiva de Sistema Admin.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const ia=readFileSync(new URL("../asistente-ia.js",import.meta.url),"utf8");
const css=readFileSync(new URL("../asistente-ia.css",import.meta.url),"utf8");
const index=readFileSync(new URL("../index.html",import.meta.url),"utf8");
const backend=readFileSync(new URL("../supabase/functions/delivery-owner-chat/index.ts",import.meta.url),"utf8");
new Function(ia);

// La IA ya no contiene la pestaña ni el código de Especiales.
assert.doesNotMatch(ia,/Especiales|special|delivery-owner-chat/);
assert.doesNotMatch(css,/ia-special|ia-tabs-three/);
assert.match(ia,/text:"Conversaciones"/);

// La ventana propia conserva responder, finalizar y la apertura manual.
assert.match(index,/window\.iaAbrirChatEspecial=async function/);
assert.match(index,/if\(profile\?\.rol!=='owner'\)return false/);
assert.match(index,/id="ownerChatEspecialDialog"/);
assert.match(index,/id="ownerChatEspecialAbrir"/);
assert.match(index,/function abrirPortonChatEspecialOwner\(/);
assert.doesNotMatch(index,/const integrado=await window\.iaAbrirChatEspecial/);
assert.match(index,/portero-owner-chat-unread/);
assert.doesNotMatch(index,/id="ownerChatEspecialBoton"/);

assert.match(backend,/admin\.auth\.getUser\(token\)/);
assert.match(backend,/\.eq\("rol","owner"\)/);
assert.match(backend,/action==="owner_reply"/);
assert.match(backend,/action==="owner_close"/);
assert.doesNotMatch(backend,/digital_access_request|digital_access_delivery_request/);
console.log("PASS: chats especiales en ventana propia, exclusiva de Sistema Admin.");
