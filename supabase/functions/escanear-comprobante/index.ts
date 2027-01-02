// escanear-comprobante: analiza un comprobante de transferencia (IA de visión + validaciones antifraude)
// y lo registra en public.comprobantes_transferencia. reportar_pago usa ese registro para decidir si el
// pago se aprueba solo; ya no confía en lo que diga el teléfono.
//
//  - Residente:               { path }        su comprobante ya subido (comprobantes/<uid>/<uuid>.<ext>).
//  - Administración / Owner:  { reporte_id }  analiza un reporte que no pasó por el escáner.
//  - Administración / Owner:  { prueba: true, archivo_base64, tipo?, cuenta? }  "Probar el lector": analiza
//                              un archivo y dice qué pasaría si un residente lo subiera. No guarda nada.
//  - Diagnóstico (sin guardar nada): header x-diagnostico-secret (Vault: comprobantes_diagnostico_secret)
//                              + { archivo_base64, tipo?, metodos? }.
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.57.0";
import { ErrorExtraccion, extraerConIA } from "./extraccion.ts";
import { ajustarArchivoPorEmisor, analizarArchivo, clabeValida, combinar, type Hallazgo, type MetodoPago, type Resultado, validarComprobante } from "./validacion.ts";

const H = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (v: unknown, status = 200) =>
  new Response(JSON.stringify(v), { status, headers: { ...H, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const MAX_BYTES = 10 * 1024 * 1024;
const RUTA = /^comprobantes\/([0-9a-f-]{36})\/[0-9a-f-]{36}\.(jpg|png|webp|pdf)$/;
const POR_EXTENSION: Record<string, string> = { jpg: "image/jpeg", png: "image/png", webp: "image/webp", pdf: "application/pdf" };
// La IA debe responder antes de que la app se canse de esperar (60 s) y use la lectura del teléfono.
const IA_TIMEOUT_MS = 45000;

class ErrorEntrada extends Error {
  status: number;
  constructor(m: string, status = 400) { super(m); this.status = status; }
}

function aBase64(b: Uint8Array) {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}
function deBase64(s: string) {
  const t = atob(s.replace(/^data:[^,]*,/, "").replace(/\s+/g, ""));
  const b = new Uint8Array(t.length);
  for (let i = 0; i < t.length; i++) b[i] = t.charCodeAt(i);
  return b;
}
async function sha256(b: Uint8Array) {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(b)));
  return [...d].map((x) => x.toString(16).padStart(2, "0")).join("");
}
async function metodosActivos(db: SupabaseClient): Promise<MetodoPago[]> {
  const { data, error } = await db.from("metodos_pago")
    .select("id,nombre,banco,beneficiario,numero_cuenta,terminaciones,activo").eq("activo", true);
  if (error) throw new Error("No se pudieron leer las cuentas de la administración.");
  return (data || []) as MetodoPago[];
}

// Cuenta opcional con la que se compara en "Probar el lector" (en vez de las cuentas registradas).
function cuentaDePrueba(c: unknown): MetodoPago | null {
  if (!c || typeof c !== "object") return null;
  const o = c as Record<string, unknown>;
  const clabe = String(o.clabe ?? "").replace(/\D/g, "");
  const term = String(o.terminacion ?? "").replace(/\D/g, "");
  if (clabe && !clabeValida(clabe)) throw new ErrorEntrada("La CLABE de la cuenta de prueba no es válida (revisa los 18 dígitos).");
  if (!clabe && term.length !== 4) return null;
  const texto = (v: unknown) => String(v ?? "").trim().slice(0, 120) || null;
  return { id: 0, nombre: "Cuenta de prueba", banco: texto(o.banco), beneficiario: texto(o.beneficiario),
    numero_cuenta: clabe || null, terminaciones: [clabe ? clabe.slice(-4) : term], activo: true };
}

// "Probar el lector": ¿el comprobante ya está registrado? Solo consulta; no guarda ni avisa a nadie.
async function yaRegistrado(db: SupabaseClient, sha: string, n: Resultado["normalizado"]) {
  const campos = "id,casa_id,reporte_id,creado_at";
  const filas: { id: string; casa_id: string | null; reporte_id: string | null; creado_at: string }[] = [];
  const a = await db.from("comprobantes_transferencia").select(campos).eq("vigente", true).eq("archivo_sha256", sha).limit(5);
  filas.push(...(a.data || []));
  if (n.clave_rastreo) {
    let q = db.from("comprobantes_transferencia").select(campos).eq("vigente", true).eq("clave_rastreo", n.clave_rastreo);
    q = n.fecha_operacion ? q.eq("fecha_operacion", n.fecha_operacion) : q.is("fecha_operacion", null);
    const b = await q.limit(5);
    for (const x of b.data || []) if (!filas.some((y) => y.id === x.id)) filas.push(x);
  }
  if (!filas.length) return { hallazgos: [] as Hallazgo[], usado: false };
  const reportes = filas.map((x) => x.reporte_id).filter(Boolean) as string[];
  const { data: reps } = reportes.length
    ? await db.from("reportes_pago").select("id,estado").in("id", reportes) : { data: [] as { id: string; estado: string }[] };
  const usado = ((reps || []) as { estado: string }[]).some((x) => x.estado === "pendiente" || x.estado === "aprobado");
  const casas = filas.map((x) => x.casa_id).filter(Boolean) as string[];
  const { data: cs } = casas.length
    ? await db.from("casas").select("id,numero").in("id", casas) : { data: [] as { id: string; numero: string }[] };
  const nums = [...new Set(((cs || []) as { numero: string }[]).map((x) => x.numero))].join(", ");
  const de = nums ? ` (casa ${nums})` : "";
  return {
    usado,
    hallazgos: [usado
      ? { codigo: "duplicado", nivel: "error", bloquea: true,
          mensaje: `Este comprobante ya se usó en un pago${de}. Si un residente lo sube, se rechazará solo.` }
      : { codigo: "ya_subido", nivel: "aviso", bloquea: true,
          mensaje: `Este comprobante ya se subió${de}, pero aún no se usa en un pago. Si otra casa lo sube, pasará a revisión.` }] as Hallazgo[],
  };
}

// Respuesta a la app, armada desde la fila guardada (igual si es nueva o si ya existía).
const COLUMNAS = "id,reporte_id,decision,riesgo,duplicado_de,hallazgos,metodo_pago_id,tipo_operacion,estado_operacion,monto,moneda," +
  "fecha_hora,fecha_operacion,banco_emisor,banco_receptor,cuenta_destino_clabe,cuenta_destino_terminacion,nombre_beneficiario," +
  "clave_rastreo,folio_operacion,concepto";
// deno-lint-ignore no-explicit-any
function respuesta(f: Record<string, any>, extra: Record<string, unknown> = {}) {
  const terminacion = f.cuenta_destino_terminacion || (f.cuenta_destino_clabe ? String(f.cuenta_destino_clabe).slice(-4) : "");
  const monto = f.monto == null ? null : Number(f.monto);
  return json({
    ok: true, id: f.id, decision: f.decision, riesgo: f.riesgo, duplicado: !!f.duplicado_de, hallazgos: f.hallazgos || [],
    metodo_pago_id: f.metodo_pago_id ?? null, ...extra,
    formulario: { folio: String(f.clave_rastreo || f.folio_operacion || "").slice(0, 50), monto, terminacion, fecha: f.fecha_operacion || "" },
    datos: {
      tipo_operacion: f.tipo_operacion, estado_operacion: f.estado_operacion, monto, moneda: f.moneda, fecha_hora: f.fecha_hora,
      fecha_operacion: f.fecha_operacion, banco_emisor: f.banco_emisor, banco_receptor: f.banco_receptor,
      cuenta_destino_terminacion: terminacion || null, nombre_beneficiario: f.nombre_beneficiario, clave_rastreo: f.clave_rastreo,
      folio_operacion: f.folio_operacion, concepto: f.concepto,
    },
  });
}

async function analizar(bytes: Uint8Array, metodos: MetodoPago[], key: string, modelo: string, tipoDeclarado: string | null) {
  if (!bytes.length || bytes.length > MAX_BYTES) throw new ErrorEntrada("El comprobante debe pesar menos de 10 MB.");
  const archivo = analizarArchivo(bytes, tipoDeclarado);
  const tipo = archivo.forense.tipo;
  if (!tipo) throw new ErrorEntrada("Sube una imagen JPG, PNG o WEBP, o un PDF.");
  const [ia, sha] = await Promise.all([
    extraerConIA({ key, modelo, archivo: { base64: aBase64(bytes), tipo }, timeoutMs: IA_TIMEOUT_MS }),
    sha256(bytes),
  ]);
  const v = combinar(validarComprobante(ia.datos, { metodos }), ajustarArchivoPorEmisor(archivo.hallazgos, ia.datos, archivo.forense));
  return { sha, archivo, ia, v, tipo };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: H });
  if (req.method !== "POST") return json({ ok: false, error: "Método no permitido." }, 405);
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false, autoRefreshToken: false } });
  const key = Deno.env.get("OPENAI_API_KEY") || "";
  const modelo = Deno.env.get("COMPROBANTE_MODELO") || "gpt-4.1";
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;

  try {
    // ---------- Diagnóstico: analiza un archivo de prueba y no guarda nada.
    const secreto = req.headers.get("x-diagnostico-secret");
    if (secreto) {
      const { data: ok } = await db.rpc("comprobante_diagnostico_ok", { p_secret: secreto });
      if (ok !== true) return json({ ok: false, error: "No autorizado." }, 401);
      if (!key) return json({ ok: false, error: "Falta OPENAI_API_KEY." }, 503);
      const metodos = Array.isArray(body.metodos) ? body.metodos as MetodoPago[] : await metodosActivos(db);
      const r = await analizar(deBase64(String(body.archivo_base64 || "")), metodos, key, modelo, String(body.tipo || "") || null);
      return json({ ok: true, diagnostico: true, modelo: r.ia.modelo, ms: r.ia.ms, tokens: r.ia.tokens, sha256: r.sha,
        extraccion: r.ia.datos, ...r.v, forense: r.archivo.forense });
    }

    // ---------- Usuario con sesión.
    const jwt = (req.headers.get("Authorization") || "").match(/^Bearer (.+)$/i)?.[1];
    if (!jwt) return json({ ok: false, error: "Inicia sesión." }, 401);
    const { data: u, error: eu } = await db.auth.getUser(jwt);
    if (eu || !u?.user) return json({ ok: false, error: "La sesión ya no es válida." }, 401);
    const { data: p } = await db.from("profiles").select("id,rol,activo,estado_registro,casa_id").eq("id", u.user.id).maybeSingle();
    if (!p || p.activo !== true || (p.estado_registro && p.estado_registro !== "aprobado") || !["residente", "admin", "owner"].includes(p.rol)) {
      return json({ ok: false, error: "Tu cuenta no puede analizar comprobantes." }, 403);
    }
    const personal = p.rol === "admin" || p.rol === "owner";

    // ---------- Probar el lector (Administración / Sistema Admin): analiza y no guarda nada.
    if (body.prueba === true) {
      if (!personal) return json({ ok: false, error: "Solo la administración puede probar el lector." }, 403);
      if (!key) return json({ ok: false, error: "El escáner con IA no está configurado." }, 503);
      const prueba = cuentaDePrueba(body.cuenta);
      let bytes: Uint8Array;
      try { bytes = deBase64(String(body.archivo_base64 || "")); } catch (_) { throw new ErrorEntrada("No se pudo leer el archivo."); }
      const { data: permitido } = await db.rpc("comprobante_permitir_escaneo", { p_usuario: p.id, p_limite: 200 });
      if (permitido !== true) return json({ ok: false, error: "Llegaste al límite de análisis de comprobantes por hoy." }, 429);
      const metodos = prueba ? [prueba] : await metodosActivos(db);
      const r = await analizar(bytes, metodos, key, modelo, String(body.tipo || "") || null);
      const reg = await yaRegistrado(db, r.sha, r.v.normalizado);
      const v = reg.hallazgos.length ? combinar(r.v, reg.hallazgos) : r.v;
      console.log("escanear-comprobante prueba:", JSON.stringify({ decision: reg.usado ? "rechazar" : v.decision, tipo: r.tipo, ms: r.ia.ms, tokens: r.ia.tokens }));
      return json({ ok: true, prueba: true, modelo: r.ia.modelo, ms: r.ia.ms, tokens: r.ia.tokens, sha256: r.sha,
        comparado_con: prueba ? "cuenta_prueba" : "registradas", cuentas: metodos.length,
        extraccion: r.ia.datos, normalizado: v.normalizado, metodo_pago_id: v.metodo_pago_id, hallazgos: v.hallazgos,
        decision: reg.usado ? "rechazar" : v.decision, riesgo: reg.usado ? "alto" : v.riesgo, forense: r.archivo.forense });
    }

    let path = "", casa: string | null = null, reporte: string | null = null, subidoPor: string | null = p.id;
    if (personal && typeof body.reporte_id === "string") {
      if (!/^[0-9a-f-]{36}$/i.test(body.reporte_id)) return json({ ok: false, error: "Reporte no válido." }, 400);
      const { data: rep } = await db.from("reportes_pago").select("id,casa_id,residente_id,comprobante_path").eq("id", body.reporte_id).maybeSingle();
      if (!rep) return json({ ok: false, error: "El reporte no existe." }, 404);
      const { data: ya } = await db.from("comprobantes_transferencia").select(COLUMNAS).eq("reporte_id", rep.id).maybeSingle();
      if (ya) return respuesta(ya, { ya_analizado: true });
      path = String(rep.comprobante_path || ""); casa = rep.casa_id; reporte = rep.id; subidoPor = rep.residente_id ?? null;
      if (!RUTA.test(path)) return json({ ok: false, error: "El comprobante de este reporte no se puede analizar." }, 400);
    } else {
      path = String(body.path || "");
      const m = path.match(RUTA);
      if (!m || m[1] !== p.id) return json({ ok: false, error: "Comprobante no válido." }, 400);
      if (p.rol !== "residente" || !p.casa_id) return json({ ok: false, error: "Solo residentes con casa asignada reportan pagos." }, 403);
      casa = p.casa_id;
    }

    // Ya analizado (reintento, o el reporte se envió sin ligarlo): se devuelve sin volver a pagar la IA.
    const { data: previo } = await db.from("comprobantes_transferencia").select(COLUMNAS).eq("archivo_path", path).maybeSingle();
    if (previo) {
      if (reporte && !previo.reporte_id) {
        await db.from("comprobantes_transferencia").update({ reporte_id: reporte }).eq("id", previo.id).is("reporte_id", null);
        previo.reporte_id = reporte;
      }
      return respuesta(previo, { ya_analizado: true });
    }

    if (!key) return json({ ok: false, error: "El escáner con IA no está configurado." }, 503);
    const { data: permitido } = await db.rpc("comprobante_permitir_escaneo", { p_usuario: p.id, p_limite: personal ? 200 : 25 });
    if (permitido !== true) return json({ ok: false, error: "Llegaste al límite de análisis de comprobantes por hoy." }, 429);

    const { data: blob, error: ed } = await db.storage.from("condominio-media").download(path);
    if (ed || !blob) return json({ ok: false, error: "No se encontró el comprobante subido." }, 404);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    // Se compara el contenido real con la extensión del archivo (no con el tipo que reporte Storage).
    const r = await analizar(bytes, await metodosActivos(db), key, modelo, POR_EXTENSION[path.split(".").pop() || ""] || null);
    const n = r.v.normalizado;

    const { data: reg, error: er } = await db.rpc("comprobante_registrar", {
      p: {
        subido_por: subidoPor, casa_id: casa, reporte_id: reporte,
        archivo_path: path, archivo_sha256: r.sha, archivo_tipo: r.tipo, archivo_bytes: bytes.length,
        es_comprobante: r.ia.datos.es_comprobante, tipo_operacion: r.ia.datos.tipo_operacion,
        estado_operacion: r.ia.datos.estado_operacion, ...n, confianza: r.ia.datos.confianza,
        metodo_pago_id: r.v.metodo_pago_id, decision: r.v.decision, riesgo: r.v.riesgo, hallazgos: r.v.hallazgos,
        extraccion: r.ia.datos, forense: r.archivo.forense, modelo: r.ia.modelo.slice(0, 60), duracion_ms: r.ia.ms,
      },
    });
    if (er || !reg?.id) throw new Error("No se pudo guardar el análisis: " + (er?.message || "sin respuesta"));
    console.log("escanear-comprobante:", JSON.stringify({ decision: reg.decision, riesgo: reg.riesgo, tipo: r.tipo, ms: r.ia.ms, tokens: r.ia.tokens }));
    const { data: fila, error: ef } = await db.from("comprobantes_transferencia").select(COLUMNAS).eq("id", reg.id).single();
    if (ef || !fila) throw new Error("No se pudo leer el análisis guardado.");
    return respuesta(fila);
  } catch (e) {
    if (e instanceof ErrorEntrada) return json({ ok: false, error: e.message }, e.status);
    if (e instanceof ErrorExtraccion) {
      console.error("escanear-comprobante IA:", e.message);
      return json({ ok: false, error: e.message, respaldo: true }, 502);
    }
    console.error("escanear-comprobante:", String((e as Error)?.message || e).slice(0, 200));
    return json({ ok: false, error: "No se pudo analizar el comprobante.", respaldo: true }, 500);
  }
});
