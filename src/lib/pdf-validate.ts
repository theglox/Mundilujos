/**
 * Validación de hojas de vida en PDF (solo servidor). No se confía en el nombre, la extensión ni el
 * tipo MIME que declara el navegador: se revisa el contenido real del archivo.
 */

export const MAX_PDF_BYTES = 5 * 1024 * 1024; // 5 MB

export type PdfValidation = { ok: true; bytes: Uint8Array } | { ok: false; error: string };

/** Marcas de PDF con contenido activo (JavaScript, lanzar programas, acciones al abrir). */
const ACTIVE_CONTENT = [/\/JavaScript\b/, /\/JS\b/, /\/Launch\b/, /\/OpenAction\b/, /\/AA\b/, /\/EmbeddedFile\b/, /\/RichMedia\b/];

function indexOfBytes(haystack: Uint8Array, needle: string, from = 0): number {
  const n = needle.length;
  outer: for (let i = from; i <= haystack.length - n; i++) {
    for (let j = 0; j < n; j++) if (haystack[i + j] !== needle.charCodeAt(j)) continue outer;
    return i;
  }
  return -1;
}

export async function validatePdf(file: unknown): Promise<PdfValidation> {
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false, error: "Adjunta tu hoja de vida en formato PDF." };
  }
  if (file.size > MAX_PDF_BYTES) {
    return { ok: false, error: "La hoja de vida pesa más de 5 MB. Comprime el PDF e intenta de nuevo." };
  }
  if (!/\.pdf$/i.test(file.name)) {
    return { ok: false, error: "El archivo debe tener extensión .pdf" };
  }
  if (file.type && file.type !== "application/pdf") {
    return { ok: false, error: "Solo se aceptan archivos PDF." };
  }

  const bytes = new Uint8Array(await file.arrayBuffer());

  // Firma real: un PDF empieza con "%PDF-" (se tolera algo de basura inicial, como permite el estándar).
  const header = indexOfBytes(bytes.subarray(0, 1024), "%PDF-");
  if (header === -1) {
    return { ok: false, error: "El archivo no es un PDF válido." };
  }
  // Estructura mínima: marcador de fin y al menos una página.
  const tail = bytes.subarray(Math.max(0, bytes.length - 2048));
  if (indexOfBytes(tail, "%%EOF") === -1 || indexOfBytes(bytes, "/Type") === -1) {
    return { ok: false, error: "El PDF parece estar dañado o incompleto." };
  }

  // Contenido activo: un currículum no lo necesita y es la vía habitual de PDFs maliciosos.
  const text = new TextDecoder("latin1").decode(bytes);
  if (/\/Encrypt\b/.test(text)) {
    return { ok: false, error: "El PDF está protegido con contraseña. Envíalo sin cifrar." };
  }
  if (ACTIVE_CONTENT.some((re) => re.test(text))) {
    return { ok: false, error: "El PDF contiene elementos no permitidos (scripts o archivos incrustados)." };
  }

  return { ok: true, bytes };
}

/** Nombre seguro para el adjunto: sin rutas ni caracteres raros. */
export function safePdfName(original: string): string {
  const base = original.replace(/\.pdf$/i, "").normalize("NFKD").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-");
  return `${(base || "hoja-de-vida").slice(0, 60)}.pdf`;
}
