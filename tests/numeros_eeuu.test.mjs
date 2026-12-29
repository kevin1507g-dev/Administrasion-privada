// Estados Unidos (+1) solo en los números que registra Sistema Admin; México (+52) sigue igual para todos.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
const require=createRequire(import.meta.url);
const leer=f=>readFileSync(new URL("../"+f,import.meta.url),"utf8");
const {telefonoE164}=require("../telefono-pais.js");

// Armado del número antes de enviarlo (el servidor vuelve a validarlo).
assert.equal(telefonoE164("mx","33 1234 5678"),"+523312345678");
assert.equal(telefonoE164("mx","+52 33 1234 5678"),"+523312345678");
assert.equal(telefonoE164("mx","+52 1 33 1234 5678"),"+523312345678");
assert.equal(telefonoE164("mx","331234567"),null);
assert.equal(telefonoE164("us","(415) 555-0123"),"+14155550123");
assert.equal(telefonoE164("us","+1 415 555 0123"),"+14155550123");
assert.equal(telefonoE164("us","416 555 0123"),"+14165550123","Canadá también usa +1");
for(const malo of ["876 555 0123","809 555 0123","900 555 0123","211 555 0123","115 555 0123","415 155 0123","415 555 012"])
 assert.equal(telefonoE164("us",malo),null,malo);

// Los formularios de Sistema Admin envían el número ya armado; ya no se pega "+52" a mano.
const casas=leer("interfon-residentes-owner.js"),propio=leer("interfon-telefonos.js"),personal=leer("coral-telefono-personal.js");
for(const js of [casas,propio,personal]){new Function(js);assert.doesNotMatch(js,/"\+52"\+digits/);assert.match(js,/telefonoE164/);}
assert.match(casas,/p_numero:e164/);
assert.match(propio,/esOwner\(\)\?pais\.value:"mx"/,"los residentes siguen solo con México");
assert.match(propio,/paisCampo\.classList\.toggle\("hidden",!esOwner\(\)\)/);
assert.match(personal,/p_numero:e164\(pais\.value,input\.value\)/);
const html=leer("index.html");
const pos=n=>html.indexOf(n);
assert.ok(pos("telefono-pais.js?v=1")>0&&pos("telefono-pais.js")<pos("interfon-telefonos.js")&&pos("telefono-pais.js")<pos("interfon-residentes-owner.js")&&pos("telefono-pais.js")<pos("coral-telefono-personal.js"),"telefono-pais.js se carga antes que los formularios");
assert.match(html,/<select id="interfonOwnerPais" required><\/select>/);
assert.match(html,/<div id="interfonTelPaisCampo" class="hidden">/);

// Servidor: +1 solo para Sistema Admin; el registro de residentes no se toca.
const sql=leer("database/numeros_eeuu_owner_20261229.sql");
assert.match(sql,/revoke all on function access_private\.interfon_numero_valido\(text,boolean\) from public,anon,authenticated/);
assert.doesNotMatch(sql,/interfon_residente_registrar|interfon_residente_sms_preparar/,"los residentes siguen registrando solo +52");
assert.match(sql,/interfon_numero_valido\(v_numero,v\.rol='owner'\)/);
assert.match(sql,/\(t\.destino='sistema_admin' or t\.origen_registro='sistema_admin'\) into v_cifrado,v_eeuu/);
assert.match(sql,/interfon_numero_valido\(v_numero,v_tel\.origen_registro='sistema_admin'\)/);
assert.match(sql,/and \(v_num like '\+52%' or t\.origen_registro='sistema_admin'\)/);
for(const clave of ["876","809","900"])assert.match(sql,new RegExp("'"+clave+"'"));
console.log("PASS: números de Estados Unidos solo para los que registra Sistema Admin.");
