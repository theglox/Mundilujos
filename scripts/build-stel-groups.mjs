/**
 * Amplía el portafolio con los productos de STEL Order que NO están en el portafolio curado
 * (src/data/portafolio.json): los agrupa por nombre quitando el color, y genera
 *   - src/data/portafolio-auto.json  → grupos automáticos (mismo formato que el portafolio)
 *   - src/data/descatalogados.json   → referencias descatalogadas (no se muestran en la tienda)
 *
 * El export de STEL trae precios de compra y stock por bodega: NO se copia al proyecto. Solo se
 * guardan nombres, referencias, familias y descripciones públicas.
 *
 * Uso: node scripts/build-stel-groups.mjs "C:\ruta\Productos.csv"
 */
import { readFileSync, writeFileSync } from "node:fs";

const input = process.argv[2];
if (!input) {
  console.error('Uso: node scripts/build-stel-groups.mjs "ruta/al/export-de-STEL.csv"');
  process.exit(1);
}

const curated = JSON.parse(readFileSync(new URL("../src/data/portafolio.json", import.meta.url), "utf8"));
const OUT_AUTO = new URL("../src/data/portafolio-auto.json", import.meta.url);
const OUT_DESC = new URL("../src/data/descatalogados.json", import.meta.url);

// ── CSV de STEL: separado por ";", comillas con saltos de línea, codificación Windows-1252 ──
function parseCsv(text, sep) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.some((v) => v !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

const raw = readFileSync(input);
let text;
try {
  text = new TextDecoder("utf-8", { fatal: true }).decode(raw);
} catch {
  text = new TextDecoder("windows-1252").decode(raw);
}
const [header, ...data] = parseCsv(text.replace(/^\uFEFF/, ""), ";");
const col = (name) => {
  const i = header.findIndex((h) => h.trim() === name);
  if (i === -1) throw new Error(`Falta la columna "${name}" en el export de STEL`);
  return i;
};
const C = {
  name: col("Nombre"),
  ref: col("Referencia"),
  discontinued: col("Descatalogado"),
  family: col("Familia de productos"),
  descShop: col("Descripción Shop"),
};
const stel = data
  .filter((r) => (r[C.ref] ?? "").trim())
  .map((r) => ({
    name: r[C.name].trim(),
    ref: r[C.ref].trim(),
    discontinued: r[C.discontinued].trim().toLowerCase() !== "no",
    family: (r[C.family] ?? "").trim(),
    description: (r[C.descShop] ?? "").trim(),
  }));

// ── Utilidades de nombres ───────────────────────────────────────────────────────────────────
const strip = (t) =>
  t
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
const WORD_ALIASES = { amarilla: "amarillo", roja: "rojo", negra: "negro", blanca: "blanco", morada: "morado", dorada: "dorado", rosada: "rosado", matte: "mate" };
const normWord = (w) => WORD_ALIASES[strip(w).replace(/[^a-z0-9]/g, "")] ?? strip(w).replace(/[^a-z0-9]/g, "");

const BASE_COLORS = new Set([
  "amarillo", "azul", "blanco", "rojo", "negro", "plata", "dorado", "morado", "verde", "naranja", "gris", "rosado", "fucsia",
  "humo", "violeta", "tornasol", "camaleon", "perlado", "transparente", "cobre", "titanio", "cafe", "beige", "vinotinto", "oro", "lila",
]);
const MODIFIERS = new Set(["neon", "claro", "oscuro", "brillante", "mate"]);
const isColorWord = (w) => BASE_COLORS.has(w) || MODIFIERS.has(w);

/** Código de ubicación del almacén al final ("/ D-1", "/ F-P"): no es parte del nombre. */
const stripLocation = (name) => name.replace(/\s*\/\s*[A-Za-z]{1,2}-?\w*\s*$/, "").trim();

/**
 * Busca el último bloque de palabras de color del nombre (p. ej. "AZUL CLARO", "TORNASOL-AZUL",
 * "VERDE NEON"). Devuelve el nombre sin ese bloque (y sin el código de modelo que lo sigue, como
 * "ROSADO 271") y el color en texto legible.
 */
function splitColor(name) {
  const tokens = name.split(/\s+/);
  const flags = tokens.map((tok) => {
    const parts = tok.split("-").map(normWord);
    return parts.length > 0 && parts.every((p) => p && isColorWord(p)) && parts.some((p) => BASE_COLORS.has(p));
  });
  // Un modificador suelto ("NEON") pegado a un color también es parte del bloque.
  const modifierOnly = tokens.map((tok) => MODIFIERS.has(normWord(tok)));
  let end = -1;
  for (let i = tokens.length - 1; i >= 0; i--) {
    if (flags[i]) {
      end = i;
      break;
    }
  }
  if (end === -1) return { base: name, color: "" };
  let start = end;
  while (start - 1 >= 0 && (flags[start - 1] || modifierOnly[start - 1])) start--;
  let stop = end;
  while (stop + 1 < tokens.length && modifierOnly[stop + 1] && !flags[stop + 1]) stop++;
  const colorWords = tokens.slice(start, stop + 1).flatMap((t) => t.split("-")).map(normWord).filter(Boolean);
  let after = stop + 1;
  if (tokens[after] && /^\d{2,4}$/.test(tokens[after])) after++; // "ROSADO 271": el 271 es un modelo por color
  const base = [...tokens.slice(0, start), ...tokens.slice(after)].join(" ").trim();
  return { base, color: prettyColor(colorWords) };
}

function prettyColor(words) {
  const label = words.map((w) => (w === "neon" ? "neón" : w === "camaleon" ? "camaleón" : w)).join(" ");
  return label.charAt(0).toUpperCase() + label.slice(1);
}

const KEEP_UPPER = new Set(["led", "usb", "asv", "ns", "ngk", "mt", "yz", "fz", "xl", "rgb", "drl", "abs", "cnc", "gps", "cb", "ktm", "bws", "nmax", "xtz", "crf", "klr", "dr", "tc", "ml", "mm", "cc", "pro", "ctn", "kn"]);
const LOWER = new Set(["de", "del", "para", "con", "y", "sin", "en", "la", "el", "los", "las", "a", "al", "por", "tipo"]);
function titleCase(name) {
  return name
    .split(/\s+/)
    .map((w, i) => {
      const bare = strip(w).replace(/[^a-z0-9]/g, "");
      if (/\d/.test(w) || KEEP_UPPER.has(bare)) return w.toUpperCase();
      const lower = w.toLowerCase();
      if (i > 0 && LOWER.has(bare)) return lower;
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(" ")
    .trim();
}

const slugify = (t) =>
  strip(t)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

// Familias de STEL → nombre de categoría del portafolio (el que ya usa el sitio)
const CATEGORY_NAMES = new Map(
  [...new Set(curated.map((p) => p.category).filter(Boolean))].map((c) => [slugify(c), c])
);
CATEGORY_NAMES.set("manigueta", "Manigüetas");
CATEGORY_NAMES.set("maniguetas", "Manigüetas");
function categoryOf(family) {
  const key = slugify(family);
  if (!key || key === "otros") return "Otros";
  return CATEGORY_NAMES.get(key) ?? titleCase(family);
}

function cleanDescription(text) {
  const parts = text
    .split(/\r?\n/)
    .map((l) => l.replace(/^[\s*•\-]+/, "").trim())
    .filter(Boolean);
  return parts.join(". ").replace(/\.\./g, ".").slice(0, 500);
}

// ── Agrupación ──────────────────────────────────────────────────────────────────────────────
const inCurated = new Set(curated.flatMap((p) => p.refs));
const usedSlugs = new Set(curated.map((p) => p.slug));

const descatalogados = stel.filter((p) => p.discontinued).map((p) => p.ref);
const candidates = stel.filter((p) => !p.discontinued && !inCurated.has(p.ref));

const groups = new Map();
for (const item of candidates) {
  const cleaned = stripLocation(item.name);
  const { base, color } = splitColor(cleaned);
  // Sin color detectado: queda como producto propio (clave única por referencia).
  const key = color ? `${item.family}||${strip(base).replace(/[^a-z0-9]+/g, " ").trim()}` : `solo||${item.ref}`;
  if (!groups.has(key)) groups.set(key, { base: color ? base : cleaned, family: item.family, members: [] });
  groups.get(key).members.push({ ...item, color });
}

const auto = [];
let counter = 0;
for (const group of groups.values()) {
  const members = group.members;
  const colors = [...new Set(members.map((m) => m.color).filter(Boolean))];
  const multi = members.length > 1 && colors.length > 0;
  const name = titleCase(group.base);
  let slug = slugify(name);
  if (!slug) slug = slugify(members[0].ref);
  if (usedSlugs.has(slug)) slug = `${slug}-${slugify(members[0].ref)}`;
  usedSlugs.add(slug);
  counter++;
  const description = members.map((m) => cleanDescription(m.description)).find(Boolean) ?? "";
  auto.push({
    id: `A${String(counter).padStart(4, "0")}`,
    name,
    slug,
    category: categoryOf(group.family),
    subcategory: "",
    description,
    sizes: [],
    colors: multi ? colors : [],
    refs: members.map((m) => m.ref),
    badge: null,
    auto: true,
  });
}

writeFileSync(OUT_AUTO, JSON.stringify(auto, null, 1) + "\n");
writeFileSync(OUT_DESC, JSON.stringify(descatalogados) + "\n");

const grouped = auto.filter((g) => g.colors.length > 0);
console.log(`Export STEL: ${stel.length} productos (${descatalogados.length} descatalogados, ${inCurated.size} en el portafolio curado).`);
console.log(`Ampliación: ${candidates.length} productos activos → ${auto.length} productos (${grouped.length} con variaciones, ${auto.length - grouped.length} simples).`);
console.log("→ src/data/portafolio-auto.json, src/data/descatalogados.json");
