// Borrar un residente o administrador conserva el historial y revoca sus pases de visita.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const sql=readFileSync(new URL("../database/borrar_cuentas_conservando_historial_20261225.sql",import.meta.url),"utf8");
assert.match(sql,/check \(num_nonnulls\(actor_id,persona_id,actor_nombre\)>=1\)/);
assert.match(sql,/before delete on public\.profiles/);
assert.match(sql,/update public\.visitor_passes set revoked_at=now\(\)\s+where sponsor_id=old\.id and revoked_at is null/);
assert.match(sql,/on delete set null/);
assert.match(sql,/on delete cascade/);
// Solo cambia las referencias que hoy bloquean el borrado (sin regla), no las que ya borran en cascada.
assert.match(sql,/c\.confdeltype in \('a','r'\)/);
assert.match(sql,/revoke all on function access_private\.antes_de_borrar_perfil\(\) from public, anon, authenticated/);
console.log("PASS: borrar cuentas conserva el historial.");
