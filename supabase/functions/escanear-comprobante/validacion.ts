// Validación y antifraude de comprobantes de transferencia (SPEI y bancos de México).
// Módulo puro, sin red ni base de datos: lo usan la función escanear-comprobante (Deno)
// y las pruebas (Node, tests/escaner_comprobantes.test.mjs).
//
// Cada revisión produce un "hallazgo" { codigo, nivel, mensaje, bloquea }:
//  - nivel "ok"    → la revisión pasó.
//  - nivel "aviso" → algo raro; si bloquea=true el pago no se aprueba solo (pasa a revisión).
//  - nivel "error" → falla clara; siempre bloquea la aprobación automática.
// Los duplicados (mismo archivo o misma clave de rastreo) los decide la base de datos
// (public.comprobante_registrar), que tiene la vista completa y las restricciones UNIQUE.

export type Nivel = "ok" | "aviso" | "error";
export interface Hallazgo { codigo: string; nivel: Nivel; mensaje: string; bloquea: boolean }

export const TIPOS_OPERACION = ["spei", "mismo_banco", "deposito", "tarjeta", "codi_dimo", "otro", "desconocido"] as const;
export const ESTADOS_OPERACION = ["liquidada", "en_proceso", "programada", "rechazada", "devuelta", "desconocido"] as const;
export const CAMPOS = ["monto", "moneda", "fecha_hora", "banco_emisor", "banco_receptor", "cuenta_destino_clabe",
  "cuenta_destino_terminacion", "nombre_beneficiario", "clave_rastreo", "numero_referencia", "folio_operacion", "concepto"] as const;
const CAMPOS_CLAVE = ["monto", "fecha_hora", "cuenta_destino_clabe", "cuenta_destino_terminacion", "clave_rastreo", "folio_operacion"];

export type TipoOperacion = typeof TIPOS_OPERACION[number];
export type EstadoOperacion = typeof ESTADOS_OPERACION[number];

/** Lo que devuelve el modelo de visión (ya saneado con sanearExtraccion). */
export interface Extraccion {
  es_comprobante: boolean;
  tipo_operacion: TipoOperacion;
  estado_operacion: EstadoOperacion;
  monto: number | null;
  moneda: "MXN" | "USD" | null;
  fecha_hora: string | null;
  banco_emisor: string | null;
  banco_receptor: string | null;
  cuenta_destino_clabe: string | null;
  cuenta_destino_terminacion: string | null;
  nombre_beneficiario: string | null;
  clave_rastreo: string | null;
  numero_referencia: string | null;
  folio_operacion: string | null;
  concepto: string | null;
  campos_dudosos: string[];
  senales_alteracion: string[];
  confianza: number;
}

export interface MetodoPago {
  id: number; nombre: string; banco?: string | null; beneficiario?: string | null;
  numero_cuenta?: string | null; terminaciones?: string[] | null; activo?: boolean | null;
}

// ---------------------------------------------------------------- utilidades
const sinAcentos = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
export const soloDigitos = (s: unknown) => String(s ?? "").replace(/\D/g, "");
export const normalizarTexto = (s: unknown) =>
  sinAcentos(String(s ?? "")).toUpperCase().replace(/[^A-Z0-9* ]/g, " ").replace(/\s+/g, " ").trim();
const texto = (v: unknown, max = 120): string | null => {
  if (typeof v !== "string" && typeof v !== "number") return null;
  const s = String(v).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  return s && !/^(null|n\/a|na|ninguno|ninguna|-+)$/i.test(s) ? s.slice(0, max) : null;
};
const h = (codigo: string, nivel: Nivel, mensaje: string, bloquea = nivel === "error"): Hallazgo =>
  ({ codigo, nivel, mensaje, bloquea: nivel === "error" ? true : bloquea });

// ---------------------------------------------------------------- CLABE
// CLABE (18 dígitos) = banco (3) + plaza (3) + cuenta (11) + dígito verificador (1).
// Verificador: pesos 3,7,1 repetidos; se suma (dígito × peso) mod 10; control = (10 − suma mod 10) mod 10.
const PESOS_CLABE = [3, 7, 1];
export function clabeDigitoControl(primeros17: string): number {
  if (!/^\d{17}$/.test(primeros17)) throw new Error("Se esperan 17 dígitos.");
  let suma = 0;
  for (let i = 0; i < 17; i++) suma += (Number(primeros17[i]) * PESOS_CLABE[i % 3]) % 10;
  return (10 - (suma % 10)) % 10;
}
export const clabeValida = (clabe: string) =>
  /^\d{18}$/.test(clabe) && clabeDigitoControl(clabe.slice(0, 17)) === Number(clabe[17]);

// Claves de banco (los 3 primeros dígitos de la CLABE) de las instituciones más usadas.
// Una clave que no esté aquí no es un error: solo no se puede comparar el nombre del banco.
export const BANCOS: Record<string, { nombre: string; alias: string[] }> = {
  "002": { nombre: "Banamex", alias: ["BANAMEX", "CITIBANAMEX", "BANCO NACIONAL DE MEXICO"] },
  "012": { nombre: "BBVA", alias: ["BBVA", "BANCOMER"] },
  "014": { nombre: "Santander", alias: ["SANTANDER"] },
  "021": { nombre: "HSBC", alias: ["HSBC"] },
  "030": { nombre: "BanBajío", alias: ["BAJIO", "BANBAJIO"] },
  "036": { nombre: "Inbursa", alias: ["INBURSA"] },
  "042": { nombre: "Mifel", alias: ["MIFEL"] },
  "044": { nombre: "Scotiabank", alias: ["SCOTIABANK", "SCOTIA"] },
  "058": { nombre: "Banregio", alias: ["BANREGIO"] },
  "059": { nombre: "Invex", alias: ["INVEX"] },
  "062": { nombre: "Afirme", alias: ["AFIRME"] },
  "072": { nombre: "Banorte", alias: ["BANORTE"] },
  "127": { nombre: "Banco Azteca", alias: ["AZTECA"] },
  "130": { nombre: "Compartamos", alias: ["COMPARTAMOS"] },
  "132": { nombre: "Multiva", alias: ["MULTIVA"] },
  "137": { nombre: "BanCoppel", alias: ["BANCOPPEL", "COPPEL"] },
  "166": { nombre: "Banco del Bienestar", alias: ["BIENESTAR", "BANSEFI"] },
  "638": { nombre: "Nu México", alias: ["NU", "NU MEXICO", "NUBANK"] },
  "646": { nombre: "STP", alias: ["STP", "SISTEMA DE TRANSFERENCIAS Y PAGOS"] },
  "722": { nombre: "Mercado Pago", alias: ["MERCADO PAGO", "MERCADOPAGO"] },
  "728": { nombre: "Spin by OXXO", alias: ["SPIN"] },
};
/** Clave de 3 dígitos del banco a partir de su nombre ("BBVA México" → "012"); null si no se reconoce. */
export function bancoPorNombre(nombre: unknown): string | null {
  const n = " " + normalizarTexto(nombre) + " ";
  if (n.trim().length < 2) return null;
  for (const [codigo, b] of Object.entries(BANCOS)) {
    if (b.alias.some((a) => n.includes(" " + a + " "))) return codigo;
  }
  return null;
}
export const nombreBanco = (codigo: string | null) => (codigo && BANCOS[codigo]?.nombre) || null;

// ---------------------------------------------------------------- SPEI
// Clave de rastreo: alfanumérica, hasta 30 caracteres (Banxico). Menos de 6 es sospechoso.
export const normalizarRastreo = (s: unknown) => {
  const t = String(s ?? "").toUpperCase().replace(/\s+/g, "");
  return t || null;
};
export const rastreoValido = (s: string) => /^[A-Z0-9]{6,30}$/.test(s);
// Referencia numérica SPEI: hasta 7 dígitos.
export const referenciaSpeiValida = (s: string) => /^\d{1,7}$/.test(s);
/** Folio para el formulario: sin espacios ni símbolos ("#196563791058" → "196563791058"). */
export const limpiarFolio = (s: unknown) =>
  String(s ?? "").replace(/[^A-Za-z0-9\-./_]/g, "").replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, "").slice(0, 50);
/** Folio comparable: solo letras y números, en mayúsculas (igual que reporte_pago_folio_norm). */
export const folioNormalizado = (s: unknown) => String(s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

// ---------------------------------------------------------------- fechas
// México (zona Centro) usa UTC−6 todo el año desde octubre de 2022.
export const OFFSET_MEXICO_HORAS = 6;
export interface FechaHora { iso: string; fecha: string; conHora: boolean }
/** "AAAA-MM-DDTHH:MM(:SS)?" u "AAAA-MM-DD" en hora local de México → instante UTC y fecha local. */
export function interpretarFechaHora(s: unknown): FechaHora | null {
  const m = String(s ?? "").trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/);
  if (!m) return null;
  const [a, mes, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const [hh, mm, ss] = [Number(m[4] ?? 12), Number(m[5] ?? 0), Number(m[6] ?? 0)];
  if (mes < 1 || mes > 12 || d < 1 || d > 31 || hh > 23 || mm > 59 || ss > 59 || a < 2000 || a > 2100) return null;
  const local = new Date(Date.UTC(a, mes - 1, d));
  if (local.getUTCMonth() !== mes - 1 || local.getUTCDate() !== d) return null; // 30 de febrero, etc.
  const utc = new Date(Date.UTC(a, mes - 1, d, hh + OFFSET_MEXICO_HORAS, mm, ss));
  return { iso: utc.toISOString(), fecha: `${m[1]}-${m[2]}-${m[3]}`, conHora: m[4] != null };
}

// ---------------------------------------------------------------- nombres
const PALABRAS_VACIAS = new Set(["DE", "LA", "DEL", "LOS", "LAS", "Y", "SA", "CV", "SAPI", "SC", "AC", "RL", "S", "A", "C", "V"]);
const tokens = (s: unknown) => normalizarTexto(s).split(" ").filter((t) => t && !PALABRAS_VACIAS.has(t));
/** Compara nombres aunque vengan enmascarados ("KEV*** GOM***") o en otro orden. */
export function nombresCoinciden(a: unknown, b: unknown): boolean {
  const x = tokens(a), y = tokens(b);
  if (!x.length || !y.length) return false;
  const [corto, largo] = x.length <= y.length ? [x, y] : [y, x];
  const igual = (t: string, u: string) => {
    if (t === u) return true;
    const pt = t.replace(/\*+/g, ""), pu = u.replace(/\*+/g, "");
    if (t.includes("*") && pt.length >= 2) return pu.startsWith(pt);
    if (u.includes("*") && pu.length >= 2) return pt.startsWith(pu);
    return false;
  };
  const aciertos = corto.filter((t) => largo.some((u) => igual(t, u))).length;
  return aciertos / corto.length >= 0.5;
}

// ---------------------------------------------------------------- saneo de la respuesta del modelo
/** Nunca se confía en la forma de la respuesta del modelo: se limpia campo por campo. */
export function sanearExtraccion(raw: unknown): Extraccion {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const enumero = <T extends readonly string[]>(v: unknown, lista: T, def: T[number]) =>
    (lista as readonly string[]).includes(String(v)) ? (String(v) as T[number]) : def;
  let monto: number | null = typeof o.monto === "number" ? o.monto : typeof o.monto === "string" ? Number(String(o.monto).replace(/[$,\s]/g, "")) : null;
  if (monto != null && !(Number.isFinite(monto) && monto > 0 && monto < 1e9)) monto = null;
  if (monto != null) monto = Math.round(monto * 100) / 100;
  const term = soloDigitos(o.cuenta_destino_terminacion).slice(-4);
  const lista = (v: unknown, max: number) => Array.isArray(v) ? v.map((x) => texto(x, 160)).filter((x): x is string => !!x).slice(0, max) : [];
  const confianza = typeof o.confianza === "number" && Number.isFinite(o.confianza) ? Math.min(1, Math.max(0, o.confianza)) : 0;
  return {
    es_comprobante: o.es_comprobante === true,
    tipo_operacion: enumero(o.tipo_operacion, TIPOS_OPERACION, "desconocido"),
    estado_operacion: enumero(o.estado_operacion, ESTADOS_OPERACION, "desconocido"),
    monto,
    moneda: o.moneda === "MXN" || o.moneda === "USD" ? o.moneda : null,
    fecha_hora: texto(o.fecha_hora, 25),
    banco_emisor: texto(o.banco_emisor, 60),
    banco_receptor: texto(o.banco_receptor, 60),
    cuenta_destino_clabe: soloDigitos(o.cuenta_destino_clabe).length === 18 ? soloDigitos(o.cuenta_destino_clabe) : null,
    cuenta_destino_terminacion: term.length === 4 ? term : null,
    nombre_beneficiario: texto(o.nombre_beneficiario, 120),
    clave_rastreo: texto(o.clave_rastreo, 40),
    numero_referencia: texto(o.numero_referencia, 40),
    folio_operacion: texto(o.folio_operacion, 50),
    concepto: texto(o.concepto, 120),
    campos_dudosos: lista(o.campos_dudosos, 12).filter((c) => (CAMPOS as readonly string[]).includes(c)),
    senales_alteracion: lista(o.senales_alteracion, 6),
    confianza,
  };
}

// ---------------------------------------------------------------- forense del archivo
export type TipoArchivo = "image/jpeg" | "image/png" | "image/webp" | "application/pdf";
/** Tipo real por los primeros bytes (no por la extensión ni por lo que diga el teléfono). */
export function tipoPorFirma(b: Uint8Array): TipoArchivo | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b.length >= 12 && String.fromCharCode(...b.subarray(0, 4)) === "RIFF" && String.fromCharCode(...b.subarray(8, 12)) === "WEBP") return "image/webp";
  const cabeza = String.fromCharCode(...b.subarray(0, Math.min(b.length, 1024)));
  if (cabeza.includes("%PDF-")) return "application/pdf";
  return null;
}
// Programas de edición: si aparecen en los metadatos, el comprobante pasa a revisión (no se rechaza).
const EDITORES = /\b(photoshop|illustrator|gimp|canva|photopea|pixlr|picsart|snapseed|lightroom|fotor|pixelmator|affinity|inkscape|paint\.net|ilovepdf|smallpdf|sejda|pdfescape|pdf-xchange|pdfelement|wondershare|foxit (?:phantom|pdf editor)|nitro pro|acrobat pro|acrobat standard|microsoft(?:®)? word|libreoffice|openoffice|google docs)\b/i;

function cadenaPdf(crudo: string): string {
  if (crudo.startsWith("<")) {
    const hex = crudo.slice(1, -1).replace(/\s+/g, "");
    const bytes = (hex.match(/../g) || []).map((x) => parseInt(x, 16));
    if (bytes[0] === 0xfe && bytes[1] === 0xff) {
      let s = ""; for (let i = 2; i + 1 < bytes.length; i += 2) s += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]); return s;
    }
    return String.fromCharCode(...bytes);
  }
  const s = crudo.slice(1, -1).replace(/\\([nrtbf()\\]|[0-7]{1,3})/g, (_, e: string) =>
    /^[0-7]/.test(e) ? String.fromCharCode(parseInt(e, 8)) : ({ n: "\n", r: "\r", t: "\t", b: "\b", f: "\f" } as Record<string, string>)[e] ?? e);
  if (s.charCodeAt(0) === 0xfe && s.charCodeAt(1) === 0xff) {
    let u = ""; for (let i = 2; i + 1 < s.length; i += 2) u += String.fromCharCode((s.charCodeAt(i) << 8) | s.charCodeAt(i + 1)); return u;
  }
  return s;
}
const campoPdf = (txt: string, clave: string) => {
  const m = txt.match(new RegExp("/" + clave + "\\s*(\\((?:\\\\.|[^\\\\)])*\\)|<[0-9A-Fa-f\\s]*>)"));
  return m ? cadenaPdf(m[1]).slice(0, 120) : null;
};
/** "D:20261213184200-06'00'" → Date (UTC). */
export function fechaPdf(s: string | null): Date | null {
  const m = String(s || "").match(/D:(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?([Zz+\-])?(\d{2})?'?(\d{2})?/);
  if (!m) return null;
  const [a, mes, d, hh, mm, ss] = [m[1], m[2] ?? "01", m[3] ?? "01", m[4] ?? "00", m[5] ?? "00", m[6] ?? "00"].map(Number);
  let t = Date.UTC(a, mes - 1, d, hh, mm, ss);
  if (m[7] === "+" || m[7] === "-") t -= (m[7] === "+" ? 1 : -1) * (Number(m[8] ?? 0) * 60 + Number(m[9] ?? 0)) * 60000;
  return Number.isFinite(t) ? new Date(t) : null;
}

/**
 * Solo los metadatos de una imagen (sin los datos comprimidos, donde una palabra puede aparecer por azar):
 * JPEG: segmentos APPn/COM antes de SOS; PNG: tEXt/iTXt/eXIf antes de IDAT; WEBP: EXIF y XMP.
 */
export function metadatosImagen(b: Uint8Array, tipo: TipoArchivo): string {
  const lat = (i: number, j: number) => { let s = ""; for (let k = i; k < Math.min(j, b.length); k++) s += String.fromCharCode(b[k]); return s; };
  const partes: string[] = [];
  if (tipo === "image/jpeg") {
    let i = 2;
    while (i + 4 <= b.length && b[i] === 0xff) {
      const m = b[i + 1];
      if (m === 0xda || m === 0xd9) break;                 // SOS / EOI: empiezan los datos de la imagen
      if (m === 0xff) { i++; continue; }                     // relleno
      if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
      const largo = (b[i + 2] << 8) | b[i + 3];
      if (largo < 2) break;
      if ((m >= 0xe0 && m <= 0xef) || m === 0xfe) partes.push(lat(i + 4, i + 2 + largo));
      i += 2 + largo;
    }
  } else if (tipo === "image/png") {
    let i = 8;
    while (i + 12 <= b.length) {
      const largo = ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
      const t = lat(i + 4, i + 8);
      if (t === "IDAT" || t === "IEND") break;
      if (t === "tEXt" || t === "iTXt" || t === "eXIf") partes.push(lat(i + 8, i + 8 + largo));
      i += 12 + largo;
    }
  } else if (tipo === "image/webp") {
    let i = 12;
    while (i + 8 <= b.length) {
      const t = lat(i, i + 4);
      const largo = (b[i + 4] | (b[i + 5] << 8) | (b[i + 6] << 16) | (b[i + 7] << 24)) >>> 0;
      if (t === "EXIF" || t === "XMP ") partes.push(lat(i + 8, i + 8 + largo));
      i += 8 + largo + (largo & 1);
    }
  }
  return partes.join("\n");
}
/** Partes de un PDF donde van los metadatos: todo fuera de los streams, más los paquetes XMP. */
export function metadatosPdf(txt: string): string {
  const fuera = txt.replace(/stream\r?\n[\s\S]*?endstream/g, "");
  const xmp = (txt.match(/<x:xmpmeta[\s\S]*?<\/x:xmpmeta>/g) || []).join("\n");
  return fuera + "\n" + xmp;
}

export interface Forense {
  tipo: TipoArchivo | null; bytes: number;
  pdf?: { productor: string | null; creador: string | null; creado: string | null; modificado: string | null;
    actualizaciones: number; anotaciones: boolean; texto_agregado: boolean; cifrado: boolean; firmado: boolean };
  editor: string | null;
}
/** Revisión forense ligera, sin decodificar la imagen: firma del archivo, metadatos y rastros de edición. */
export function analizarArchivo(bytes: Uint8Array, tipoDeclarado?: string | null): { forense: Forense; hallazgos: Hallazgo[] } {
  const hallazgos: Hallazgo[] = [];
  const tipo = tipoPorFirma(bytes);
  const forense: Forense = { tipo, bytes: bytes.length, editor: null };
  if (!tipo) {
    hallazgos.push(h("archivo_tipo", "error", "El archivo no es una imagen JPG, PNG o WEBP ni un PDF."));
    return { forense, hallazgos };
  }
  if (tipoDeclarado && tipoDeclarado !== tipo && !(tipoDeclarado === "image/jpg" && tipo === "image/jpeg")) {
    hallazgos.push(h("archivo_extension", "aviso", "La extensión del archivo no corresponde a su contenido.", true));
  }
  const txt = new TextDecoder("latin1").decode(bytes);
  // Solo en los metadatos: en los datos comprimidos una palabra podría aparecer por casualidad.
  const editor = (tipo === "application/pdf" ? metadatosPdf(txt) : metadatosImagen(bytes, tipo)).match(EDITORES)?.[0] ?? null;
  forense.editor = editor;
  if (tipo === "application/pdf") {
    const eof = (txt.match(/%%EOF/g) || []).length;
    const linealizado = /\/Linearized\s/.test(txt);
    const actualizaciones = Math.max(0, eof - 1 - (linealizado ? 1 : 0));
    const productor = campoPdf(txt, "Producer"), creador = campoPdf(txt, "Creator");
    const creado = fechaPdf(campoPdf(txt, "CreationDate")), modificado = fechaPdf(campoPdf(txt, "ModDate"));
    const pdf = {
      productor, creador, creado: creado?.toISOString() ?? null, modificado: modificado?.toISOString() ?? null,
      actualizaciones, anotaciones: /\/Annots\s*\[/.test(txt) || /\/Annots\s+\d+\s+\d+\s+R/.test(txt),
      texto_agregado: /\/Subtype\s*\/FreeText/.test(txt), cifrado: /\/Encrypt\s/.test(txt), firmado: /\/Type\s*\/Sig\b/.test(txt),
    };
    forense.pdf = pdf;
    const herramienta = [productor, creador].find((x) => x && EDITORES.test(x)) || editor;
    if (herramienta) hallazgos.push(h("pdf_editor", "aviso", `El PDF pasó por un programa de edición (${herramienta.slice(0, 40)}).`, true));
    if (creado && modificado && modificado.getTime() - creado.getTime() > 120000) {
      hallazgos.push(h("pdf_modificado", "aviso", "El PDF se modificó después de generarse.", true));
    }
    if (actualizaciones > 0) hallazgos.push(h("pdf_actualizado", "aviso", `El PDF tiene ${actualizaciones} guardado(s) posterior(es) a su creación.`, true));
    if (pdf.texto_agregado) hallazgos.push(h("pdf_texto_agregado", "aviso", "El PDF tiene cuadros de texto agregados encima.", true));
    if (pdf.cifrado) hallazgos.push(h("pdf_cifrado", "aviso", "El PDF está cifrado: no se pudieron revisar sus metadatos.", false));
    if (!hallazgos.some((x) => x.codigo.startsWith("pdf_") && x.bloquea)) hallazgos.push(h("pdf_metadatos", "ok", "Los metadatos del PDF no muestran ediciones."));
  } else if (editor) {
    hallazgos.push(h("imagen_editor", "aviso", `La imagen pasó por un programa de edición (${editor.slice(0, 40)}).`, true));
  }
  return { forense, hallazgos };
}

/**
 * Mercado Pago genera las imágenes de sus comprobantes con metadatos de Adobe Photoshop, así que en sus
 * comprobantes ese rastro no manda a revisión. Solo aplica a imágenes con Photoshop: un PDF editado u otro
 * programa (Canva, GIMP…) se sigue revisando, y la IA sigue buscando señales visibles de edición.
 */
export function ajustarArchivoPorEmisor(hallazgos: Hallazgo[], ex: Extraccion, forense: Forense): Hallazgo[] {
  if (bancoPorNombre(ex.banco_emisor) !== "722" || !/photoshop/i.test(forense.editor || "")) return hallazgos;
  return hallazgos.map((x) => x.codigo === "imagen_editor"
    ? h("imagen_editor", "ok", "Comprobante de Mercado Pago: sus imágenes traen metadatos de Photoshop de origen; no se toma como edición.")
    : x);
}

// ---------------------------------------------------------------- validación principal
export interface Resultado {
  normalizado: {
    monto: number | null; moneda: string | null; fecha_hora: string | null; fecha_operacion: string | null;
    banco_emisor: string | null; banco_emisor_codigo: string | null; banco_receptor: string | null; banco_receptor_codigo: string | null;
    cuenta_destino_clabe: string | null; cuenta_destino_terminacion: string | null; nombre_beneficiario: string | null;
    clave_rastreo: string | null; numero_referencia: string | null; folio_operacion: string | null; concepto: string | null;
  };
  metodo_pago_id: number | null;
  hallazgos: Hallazgo[];
  decision: "auto" | "revisar";
  riesgo: "bajo" | "medio" | "alto";
  /** Lo que se escribe en el formulario del residente. */
  formulario: { folio: string; monto: number | null; terminacion: string; fecha: string };
}

/** Desde esta confianza de la IA (0 a 1) el comprobante puede aprobarse solo, si pasa todo lo demás. */
export const CONFIANZA_MINIMA = 0.7;
export interface Opciones { metodos: MetodoPago[]; ahora?: Date; diasMaximos?: number; confianzaMinima?: number }

export function validarComprobante(ex: Extraccion, op: Opciones): Resultado {
  const ahora = op.ahora ?? new Date();
  const diasMax = op.diasMaximos ?? 60;
  const hall: Hallazgo[] = [];

  // 1. ¿Es un comprobante?
  if (!ex.es_comprobante) hall.push(h("no_es_comprobante", "error", "El archivo no parece un comprobante de pago."));

  // 2. Monto y moneda.
  const monto = ex.monto != null && ex.monto > 0 && ex.monto < 1000000 && Math.abs(ex.monto * 100 - Math.round(ex.monto * 100)) < 1e-6 ? ex.monto : null;
  if (monto == null) hall.push(h("monto", "error", "No se pudo leer el monto."));
  else hall.push(h("monto", "ok", "Monto leído."));
  if (ex.moneda === "USD") hall.push(h("moneda", "error", "El comprobante está en dólares; solo se aceptan pesos (MXN)."));

  // 3. Fecha y hora.
  const fh = interpretarFechaHora(ex.fecha_hora);
  if (!fh) hall.push(h("fecha", "aviso", "No se pudo leer la fecha de la operación.", true));
  else {
    const t = new Date(fh.iso).getTime();
    const dias = (ahora.getTime() - t) / 86400000;
    // Solo con fecha (sin hora) se toma el mediodía: se tolera el desfase de horas.
    if (t > ahora.getTime() + (fh.conHora ? 15 * 60000 : 18 * 3600000)) hall.push(h("fecha_futura", "error", "La fecha del comprobante es posterior a hoy."));
    else if (dias > 365) hall.push(h("fecha_vieja", "error", "El comprobante tiene más de un año."));
    else if (dias > diasMax) hall.push(h("fecha_vieja", "aviso", `El comprobante tiene más de ${diasMax} días.`, true));
    else hall.push(h("fecha", "ok", "Fecha de operación reciente."));
  }

  // 4. Estado de la operación.
  if (ex.estado_operacion === "rechazada" || ex.estado_operacion === "devuelta") {
    hall.push(h("estado", "error", `La operación aparece como ${ex.estado_operacion}.`));
  } else if (ex.estado_operacion === "en_proceso" || ex.estado_operacion === "programada") {
    hall.push(h("estado", "aviso", ex.estado_operacion === "programada"
      ? "La transferencia está programada: todavía no se envía."
      : "La transferencia aparece en proceso: todavía no está liquidada.", true));
  }

  // 5. Clave de rastreo, referencia y folio.
  // Mercado Pago no imprime la clave de rastreo en sus comprobantes (usa "Comprobante #…"): no se pide,
  // y si la IA leyó algo sin formato SPEI se ignora. El número de comprobante sigue siendo obligatorio como folio.
  const desdeMercadoPago = bancoPorNombre(ex.banco_emisor) === "722";
  const rastreoLeido = normalizarRastreo(ex.clave_rastreo);
  const rastreo = desdeMercadoPago && rastreoLeido && !rastreoValido(rastreoLeido) ? null : rastreoLeido;
  if (rastreo) {
    if (rastreoValido(rastreo)) hall.push(h("rastreo", "ok", "Clave de rastreo con formato SPEI válido."));
    else hall.push(h("rastreo", "error", "La clave de rastreo no tiene el formato SPEI (6 a 30 letras o números)."));
  } else if (desdeMercadoPago) {
    if (limpiarFolio(ex.folio_operacion)) hall.push(h("rastreo", "ok", "Comprobante de Mercado Pago: no lleva clave de rastreo, se usa su número de comprobante."));
  } else if (ex.tipo_operacion === "spei") {
    hall.push(h("rastreo", "aviso", "Es una transferencia SPEI pero no se ve la clave de rastreo.", true));
  }
  const referencia = ex.numero_referencia ? soloDigitos(ex.numero_referencia) || ex.numero_referencia : null;
  if (referencia && ex.tipo_operacion === "spei" && !referenciaSpeiValida(referencia)) {
    hall.push(h("referencia", "aviso", "La referencia numérica SPEI debe tener de 1 a 7 dígitos.", false));
  }
  const folioOperacion = limpiarFolio(ex.folio_operacion) || null;
  // La referencia numérica no sirve como folio: muchos ponen "1" o su número de casa y se repetiría.
  const folio = (rastreo && rastreoValido(rastreo) ? rastreo : null) || folioOperacion || "";
  if (folioNormalizado(folio).length < 4) hall.push(h("folio", "error", "No se encontró clave de rastreo, folio ni número de operación."));

  // 6. Cuenta destino: debe ser de la administración.
  const metodos = (op.metodos || []).filter((m) => m && m.activo !== false);
  const clabe = ex.cuenta_destino_clabe;
  const terminacion = ex.cuenta_destino_terminacion || (clabe ? clabe.slice(-4) : null);
  let metodo: MetodoPago | null = null;
  if (clabe) {
    if (!clabeValida(clabe)) hall.push(h("clabe", "error", "La CLABE destino no pasa el dígito verificador (error de lectura o alteración)."));
    else hall.push(h("clabe", "ok", `CLABE destino válida${nombreBanco(clabe.slice(0, 3)) ? " (" + nombreBanco(clabe.slice(0, 3)) + ")" : ""}.`));
    const exacta = metodos.find((m) => soloDigitos(m.numero_cuenta) === clabe);
    const otraClabe = metodos.find((m) => soloDigitos(m.numero_cuenta).length === 18 && soloDigitos(m.numero_cuenta) !== clabe
      && (m.terminaciones || []).includes(clabe.slice(-4)));
    if (exacta) metodo = exacta;
    else if (otraClabe) hall.push(h("destino", "error", `La CLABE no es la registrada para "${otraClabe.nombre}" aunque termina igual.`));
    else metodo = metodos.find((m) => (m.terminaciones || []).includes(clabe.slice(-4))) || null;
  } else if (terminacion) {
    metodo = metodos.find((m) => (m.terminaciones || []).includes(terminacion)) || null;
  }
  if (!metodos.length) hall.push(h("destino", "aviso", "La administración no tiene cuentas registradas para comparar.", true));
  else if (metodo) hall.push(h("destino", "ok", `La cuenta destino coincide con "${metodo.nombre}".`));
  else if (!hall.some((x) => x.codigo === "destino")) {
    hall.push(terminacion
      ? h("destino", "error", `La cuenta destino (••••${terminacion}) no es de la administración.`)
      : h("destino", "aviso", "No se ve la cuenta destino en el comprobante.", true));
  }

  // 7. Coherencia interna: banco de la CLABE vs. banco receptor impreso y el registrado.
  const codEmisor = bancoPorNombre(ex.banco_emisor);
  const codReceptor = bancoPorNombre(ex.banco_receptor) || (clabe && BANCOS[clabe.slice(0, 3)] ? clabe.slice(0, 3) : null);
  if (clabe && bancoPorNombre(ex.banco_receptor) && bancoPorNombre(ex.banco_receptor) !== clabe.slice(0, 3) && BANCOS[clabe.slice(0, 3)]) {
    hall.push(h("banco_clabe", "aviso", `El banco receptor impreso (${ex.banco_receptor}) no corresponde a la CLABE (${nombreBanco(clabe.slice(0, 3))}).`, true));
  }
  if (metodo?.banco && bancoPorNombre(metodo.banco) && codReceptor && bancoPorNombre(metodo.banco) !== codReceptor) {
    hall.push(h("banco_metodo", "aviso", `El banco receptor (${nombreBanco(codReceptor)}) no es el de la cuenta registrada (${metodo.banco}).`, true));
  }

  // 8. Beneficiario vs. titular registrado.
  if (metodo?.beneficiario && ex.nombre_beneficiario) {
    if (nombresCoinciden(metodo.beneficiario, ex.nombre_beneficiario)) hall.push(h("beneficiario", "ok", "El beneficiario coincide con el titular de la cuenta."));
    else hall.push(h("beneficiario", "aviso", "El beneficiario del comprobante no coincide con el titular registrado.", true));
  }

  // 9. Calidad de lectura y señales visuales de edición (las reporta el modelo).
  const dudosos = ex.campos_dudosos.filter((c) => CAMPOS_CLAVE.includes(c));
  if (dudosos.length) hall.push(h("lectura_dudosa", "aviso", `Datos leídos con poca claridad: ${dudosos.join(", ").replace(/_/g, " ")}.`, true));
  // Confianza mínima para aprobar solo: 70 % (decisión de la administración).
  const minima = op.confianzaMinima ?? CONFIANZA_MINIMA;
  if (ex.confianza < minima) {
    hall.push(h("confianza", "aviso", `La IA leyó el comprobante con ${Math.round(ex.confianza * 100)} % de confianza (se necesita ${Math.round(minima * 100)} %): imagen borrosa, cortada u oscura.`, true));
  } else hall.push(h("confianza", "ok", `La IA leyó el comprobante con ${Math.round(ex.confianza * 100)} % de confianza.`));
  if (ex.senales_alteracion.length) {
    hall.push(h("alteracion", "aviso", "Posibles señales de edición: " + ex.senales_alteracion.slice(0, 3).join("; ") + ".", true));
  }

  const bloqueos = hall.filter((x) => x.bloquea).length;
  const errores = hall.filter((x) => x.nivel === "error").length;
  return {
    normalizado: {
      monto, moneda: ex.moneda, fecha_hora: fh?.conHora ? fh.iso : null, fecha_operacion: fh?.fecha ?? null,
      banco_emisor: ex.banco_emisor, banco_emisor_codigo: codEmisor,
      banco_receptor: ex.banco_receptor, banco_receptor_codigo: codReceptor,
      cuenta_destino_clabe: clabe, cuenta_destino_terminacion: terminacion,
      nombre_beneficiario: ex.nombre_beneficiario,
      clave_rastreo: rastreo && rastreoValido(rastreo) ? rastreo : null,
      numero_referencia: referencia, folio_operacion: folioOperacion, concepto: ex.concepto,
    },
    metodo_pago_id: metodo?.id ?? null,
    hallazgos: hall,
    decision: bloqueos ? "revisar" : "auto",
    riesgo: errores ? "alto" : bloqueos ? "medio" : "bajo",
    formulario: { folio: folio.slice(0, 50), monto, terminacion: terminacion || "", fecha: fh?.fecha ?? "" },
  };
}

/** Junta hallazgos del archivo y del contenido y recalcula decisión y riesgo. */
export function combinar(r: Resultado, extra: Hallazgo[]): Resultado {
  const hallazgos = [...r.hallazgos, ...extra];
  const bloqueos = hallazgos.filter((x) => x.bloquea).length, errores = hallazgos.filter((x) => x.nivel === "error").length;
  return { ...r, hallazgos, decision: bloqueos ? "revisar" : "auto", riesgo: errores ? "alto" : bloqueos ? "medio" : "bajo" };
}
