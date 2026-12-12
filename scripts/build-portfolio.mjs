/**
 * Convierte src/data/portafolio.csv (portafolio unificado: una fila por producto, con sus colores,
 * tallas y las referencias de STEL que lo componen) en src/data/portafolio.json, que usa el
 * catálogo para agrupar los productos de STEL (uno por color/talla) en un solo producto con variaciones.
 *
 * Uso: node scripts/build-portfolio.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";

const SRC = new URL("../src/data/portafolio.csv", import.meta.url);
const OUT = new URL("../src/data/portafolio.json", import.meta.url);

/** CSV con comillas ("a,b") y saltos de línea dentro de campos. */
function parseCsv(text) {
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
    else if (c === ",") {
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

const list = (value) =>
  (value ?? "")
    .split("|")
    .map((v) => v.trim())
    .filter(Boolean);

const [header, ...rows] = parseCsv(readFileSync(SRC, "utf8").replace(/^﻿/, ""));
const col = (name) => {
  const i = header.indexOf(name);
  if (i === -1) throw new Error(`Falta la columna "${name}" en el CSV`);
  return i;
};
const C = {
  id: col("ID producto"),
  name: col("Nombre unificado"),
  slug: col("Slug (URL)"),
  category: col("Categoría"),
  subcategory: col("Subcategoría"),
  description: col("Funcionalidad (descripción breve)"),
  sizes: col("Tallas disponibles"),
  colors: col("Colores disponibles"),
  refs: col("Referencias con stock"),
  badge: col("Etiqueta"),
};

const products = rows.map((r) => ({
  id: r[C.id].trim(),
  name: r[C.name].trim(),
  slug: r[C.slug].trim(),
  category: r[C.category].trim(),
  subcategory: r[C.subcategory].trim(),
  description: r[C.description].trim(),
  sizes: list(r[C.sizes]),
  colors: list(r[C.colors]),
  refs: list(r[C.refs]),
  badge: r[C.badge].trim() || null,
}));

// Filas con el mismo slug son el mismo producto (p. ej. un color cargado aparte): se fusionan.
const bySlug = new Map();
const merged = [];
for (const p of products) {
  const prev = bySlug.get(p.slug);
  if (!prev) {
    bySlug.set(p.slug, p);
    merged.push(p);
    continue;
  }
  const union = (a, b) => [...new Set([...a, ...b])];
  prev.colors = union(prev.colors, p.colors);
  prev.sizes = union(prev.sizes, p.sizes);
  prev.refs = union(prev.refs, p.refs);
  for (const key of ["category", "subcategory", "description", "badge"]) prev[key] = prev[key] || p[key];
  console.warn(`Aviso: ${p.id} y ${prev.id} comparten slug "${p.slug}" → fusionados en ${prev.id}`);
}

// Validación: una referencia no puede estar en dos productos distintos.
const seenRefs = new Map();
for (const p of merged) {
  if (!p.slug) throw new Error(`Producto sin slug: ${p.id}`);
  for (const ref of p.refs) {
    if (seenRefs.has(ref)) throw new Error(`La referencia ${ref} está en ${seenRefs.get(ref)} y en ${p.id}`);
    seenRefs.set(ref, p.id);
  }
}

writeFileSync(OUT, JSON.stringify(merged, null, 1) + "\n");
console.log(`${merged.length} productos, ${seenRefs.size} referencias → src/data/portafolio.json`);
