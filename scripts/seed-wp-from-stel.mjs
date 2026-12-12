/**
 * SOLO DESARROLLO. Simula a STEL Order: carga en tu WordPress LOCAL los productos del export de
 * STEL llamando al endpoint de su plugin (stel/verifactu/v1/products), para ver cómo queda el
 * catálogo agrupado sin conectar la cuenta real.
 *
 *   node scripts/seed-wp-from-stel.mjs "C:\ruta\Productos.csv"                → carga la mitad (por grupos completos)
 *   node scripts/seed-wp-from-stel.mjs "C:\ruta\Productos.csv" --fraction 1   → carga todo
 *   node scripts/seed-wp-from-stel.mjs "C:\ruta\Productos.csv" --clean        → borra lo cargado (por referencia)
 *
 * Stock: stock virtual de ALMACEN + BODEGA. Los descatalogados no se cargan.
 * Lee WP_API_* de .env (o STAGING_* con --target staging) y se niega a correr contra cualquier otro destino.
 */
import { readFileSync } from "node:fs";

const args = process.argv.slice(2);
const input = args.find((a) => !a.startsWith("--"));
const clean = args.includes("--clean");
const fraction = Number(args[args.indexOf("--fraction") + 1]) || 0.5;
if (!input) {
  console.error('Uso: node scripts/seed-wp-from-stel.mjs "ruta/export.csv" [--fraction 0.5 | --clean]');
  process.exit(1);
}

process.loadEnvFile(new URL("../.env", import.meta.url));
// --target staging usa el WordPress de pruebas de Hostinger (STAGING_*); por defecto, el WordPress local.
const staging = args[args.indexOf("--target") + 1] === "staging";
const WP = staging ? `https://${process.env.STAGING_WP_HOST}` : process.env.WP_API_URL;
const user = staging ? process.env.STAGING_WP_ADMIN_USER : process.env.WP_API_USERNAME;
const pass = staging ? process.env.STAGING_WP_APP_PASSWORD : process.env.WP_API_PASSWORD;
const auth = "Basic " + Buffer.from(`${user}:${pass}`).toString("base64");
const allowed = staging ? /^https:\/\/[a-z0-9-]+\.hostingersite\.com$/ : /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
if (!WP || !allowed.test(WP)) {
  console.error(`Por seguridad solo corre contra un WordPress local o el staging de Hostinger (destino: ${WP}).`);
  process.exit(1);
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
const ix = (name) => {
  const i = header.indexOf(name);
  if (i === -1) throw new Error(`Falta la columna "${name}"`);
  return i;
};
const stockCols = ["Stock virtual ALMACEN", "Stock virtual BODEGA"].map(ix);
const products = new Map(
  dataRows
    .filter((r) => (r[ix("Referencia")] ?? "").trim())
    .map((r) => [
      r[ix("Referencia")].trim(),
      {
        ref: r[ix("Referencia")].trim(),
        name: r[ix("Nombre")].trim(),
        price: Number(r[ix("Precio base de venta")]),
        discontinued: r[ix("Descatalogado")].trim().toLowerCase() !== "no",
        stock: stockCols.reduce((sum, i) => sum + (Number(r[i]) || 0), 0),
      },
    ])
);

async function wp(method, path, body) {
  const res = await fetch(`${WP}/wp-json${path}`, {
    method,
    headers: { Authorization: auth, "Content-Type": "application/json" },
    body: typeof body === "string" ? body : body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${json.message ?? ""}`);
  return json;
}

/** Todos los productos de WooCommerce con SKU de STEL (PRO…): { sku → id }. */
async function existingBySku() {
  const map = new Map();
  for (let page = 1; ; page++) {
    const batch = await wp("GET", `/wc/v3/products?per_page=100&page=${page}&status=any&_fields=id,sku`);
    for (const p of batch) if (p.sku) map.set(p.sku, p.id);
    if (batch.length < 100) break;
  }
  return map;
}

if (clean) {
  const existing = await existingBySku();
  const mine = [...existing].filter(([sku]) => products.has(sku));
  console.log(`Borrando ${mine.length} productos cargados desde el export…`);
  let done = 0;
  for (const [, id] of mine) {
    await wp("DELETE", `/wc/v3/products/${id}?force=true`);
    if (++done % 50 === 0) console.log(`  ${done}/${mine.length}`);
  }
  console.log("Listo.");
  process.exit(0);
}

// Grupos completos (portafolio curado + automático): se toma uno de cada N para cubrir todas las categorías.
const read = (p) => JSON.parse(readFileSync(new URL(`../src/data/${p}`, import.meta.url), "utf8"));
const groups = [...read("portafolio.json"), ...read("portafolio-auto.json")]
  .map((g) => ({ ...g, refs: g.refs.filter((ref) => products.has(ref) && !products.get(ref).discontinued) }))
  .filter((g) => g.refs.length > 0);
const step = Math.max(1, Math.round(1 / fraction));
const chosen = fraction >= 1 ? groups : groups.filter((_, i) => i % step === 0);
const refs = chosen.flatMap((g) => g.refs);

const existing = await existingBySku();
const todo = refs.filter((ref) => !existing.has(ref));
console.log(`${chosen.length} grupos / ${refs.length} referencias elegidas (${refs.length - todo.length} ya estaban cargadas). Cargando ${todo.length}…`);

let done = 0;
let failed = 0;
const started = Date.now();
for (const ref of todo) {
  const p = products.get(ref);
  try {
    // El plugin de STEL exige el stock como decimal ("21.0"); JSON.stringify escribiría 21.
    const stock = Math.max(0, p.stock);
    const stockJson = Number.isInteger(stock) ? `${stock}.0` : String(stock);
    await wp(
      "PUT",
      "/stel/verifactu/v1/products",
      `{"name":${JSON.stringify(p.name)},"sku":${JSON.stringify(p.ref)},"price":${JSON.stringify(String(p.price))},"stock_quantity":${stockJson}}`
    );
  } catch (error) {
    failed++;
    console.warn(`  ✗ ${ref}: ${error.message}`);
  }
  if (++done % 25 === 0) {
    const perItem = (Date.now() - started) / done / 1000;
    console.log(`  ${done}/${todo.length} (${perItem.toFixed(1)} s por producto, faltan ~${Math.round(((todo.length - done) * perItem) / 60)} min)`);
  }
}
console.log(`Listo: ${done - failed} cargados, ${failed} con error.`);
