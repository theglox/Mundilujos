/**
 * Asigna a cada producto de WooCommerce la categoría que tiene en STEL ("Familia de productos").
 * El plugin de STEL no envía categoría al guardar un producto, así que todo llega como "Uncategorized".
 *
 *   node scripts/assign-wp-categories.mjs "C:\ruta\Productos.csv" --target staging          → aplica
 *   node scripts/assign-wp-categories.mjs "C:\ruta\Productos.csv" --target staging --dry    → solo muestra
 *
 * Con --target staging usa STAGING_* de .env (WooCommerce con claves ck_/cs_); sin él, el WordPress local.
 * Se niega a correr contra cualquier otro destino.
 */
import { readFileSync } from "node:fs";

const args = process.argv.slice(2);
const input = args.find((a) => !a.startsWith("--"));
const dry = args.includes("--dry");
const staging = args[args.indexOf("--target") + 1] === "staging";
if (!input) {
  console.error('Uso: node scripts/assign-wp-categories.mjs "ruta/export.csv" [--target staging] [--dry]');
  process.exit(1);
}

process.loadEnvFile(new URL("../.env", import.meta.url));
const WP = staging ? `https://${process.env.STAGING_WP_HOST}` : process.env.WP_API_URL;
const user = staging ? process.env.STAGING_WP_ADMIN_USER : process.env.WP_API_USERNAME;
const pass = staging ? process.env.STAGING_WP_APP_PASSWORD : process.env.WP_API_PASSWORD;
const allowed = staging ? /^https:\/\/[a-z0-9-]+\.hostingersite\.com$/ : /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
if (!WP || !allowed.test(WP)) {
  console.error(`Por seguridad solo corre contra un WordPress local o el staging de Hostinger (destino: ${WP}).`);
  process.exit(1);
}
const auth = "Basic " + Buffer.from(`${user}:${pass}`).toString("base64");

async function wp(method, path, body) {
  const res = await fetch(`${WP}/wp-json${path}`, {
    method,
    headers: { Authorization: auth, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${json.message ?? ""}`);
  return json;
}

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
const [headerRow, ...dataRows] = parseCsv(text.replace(/^\uFEFF/, ""), ";");
const header = headerRow.map((h) => h.trim());
const iRef = header.indexOf("Referencia");
const iFam = header.indexOf("Familia de productos");
if (iRef === -1 || iFam === -1) throw new Error('Faltan las columnas "Referencia" o "Familia de productos"');

const strip = (t) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
// Nombres bonitos (con tildes) tomados del portafolio, p. ej. "LINEA RACING" → "Línea racing".
const pretty = new Map();
for (const file of ["portafolio.json", "portafolio-auto.json"]) {
  for (const p of JSON.parse(readFileSync(new URL(`../src/data/${file}`, import.meta.url), "utf8"))) {
    if (p.category) pretty.set(strip(p.category), p.category);
  }
}
pretty.set("maniguetas", "Manigüetas");
function categoryName(familia) {
  const clean = familia.trim();
  if (!clean) return "Otros";
  return pretty.get(strip(clean)) ?? clean.charAt(0).toUpperCase() + clean.slice(1).toLowerCase();
}

const famByRef = new Map(dataRows.filter((r) => (r[iRef] ?? "").trim()).map((r) => [r[iRef].trim(), categoryName(r[iFam] ?? "")]));

// Productos de WooCommerce con SKU de STEL
const bySku = new Map();
for (let page = 1; ; page++) {
  const batch = await wp("GET", `/wc/v3/products?per_page=100&page=${page}&status=any&_fields=id,sku,categories`);
  for (const p of batch) if (p.sku && famByRef.has(p.sku)) bySku.set(p.sku, p);
  if (batch.length < 100) break;
}

const wanted = [...new Set([...bySku.keys()].map((sku) => famByRef.get(sku)))].sort();
const counts = {};
for (const sku of bySku.keys()) counts[famByRef.get(sku)] = (counts[famByRef.get(sku)] ?? 0) + 1;
console.log(`${bySku.size} productos de WooCommerce con referencia de STEL. Categorías a usar:`, counts);
if (dry) process.exit(0);

// Categorías existentes → crear las que faltan
const existing = new Map();
for (let page = 1; ; page++) {
  const batch = await wp("GET", `/wc/v3/products/categories?per_page=100&page=${page}&_fields=id,name`);
  for (const c of batch) existing.set(strip(c.name.replace(/&amp;/g, "&")), c.id);
  if (batch.length < 100) break;
}
const ids = new Map();
for (const name of wanted) {
  const key = strip(name);
  if (existing.has(key)) ids.set(name, existing.get(key));
  else ids.set(name, (await wp("POST", "/wc/v3/products/categories", { name })).id);
}

// Asignar por lotes de 100 (reemplaza "Uncategorized")
const updates = [...bySku].map(([sku, p]) => ({ id: p.id, categories: [{ id: ids.get(famByRef.get(sku)) }] }));
let done = 0;
for (let i = 0; i < updates.length; i += 100) {
  const chunk = updates.slice(i, i + 100);
  await wp("POST", "/wc/v3/products/batch", { update: chunk });
  done += chunk.length;
  console.log(`  ${done}/${updates.length}`);
}
console.log("Listo.");
