// Solo Sistema Admin registra teléfonos sin SMS y quedan verificados; residentes siguen con SMS.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const sql=readFileSync(new URL("../database/telefonos_owner_verificados_20261222.sql",import.meta.url),"utf8");
const js=readFileSync(new URL("../interfon-residentes-owner.js",import.meta.url),"utf8");
const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");
assert.match(sql,/rol='owner' and activo is true and estado_registro='aprobado'/);
assert.match(sql,/values\('casa',v_casa_id,p_slot,v_cifrado,right\(v_numero,4\),p_tipo,v_owner\.id,now\(\),now\(\),'sistema_admin'\)/);
assert.match(sql,/verificado_at=now\(\),\s*origen_registro='sistema_admin'/);
assert.match(sql,/'verificado',true/);
assert.doesNotMatch(sql,/interfon_residente_registrar\s*\(/i);
assert.match(js,/Verificado por Sistema Admin/);
assert.match(js,/Verificado por SMS/);
new Function(js);
assert.match(html,/interfon-residentes-owner\.js\?v=10/);
assert.match(html,/verificados de inmediato/);
