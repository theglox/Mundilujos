/**
 * Sube fotos de productos al WordPress y las asigna como imagen principal.
 * Une cada archivo con un producto por NOMBRE (todas las palabras del archivo deben estar en el nombre del producto).
 * Reduce cada foto a WebP de máx. 1200 px antes de subirla.
 *
 *   node scripts/upload-product-images.mjs "C:\ruta\carpeta" --target staging --only "MANILAR MOTOPRO,STOP INTEGRADO" --dry
 *   node scripts/upload-product-images.mjs "C:\ruta\carpeta" --target staging --only "MANILAR MOTOPRO,STOP INTEGRADO"
 *
 * --only   lista (separada por comas) de textos: solo se procesan los archivos cuyo nombre los contiene.
 * --dry    muestra el emparejamiento sin subir nada.
 * --force  reemplaza la imagen de productos que ya tienen una.
 * Con --target staging usa STAGING_* de .env; sin él, el WordPress local. Se niega a correr contra otro destino.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";

const args = process.argv.slice(2);
const dir = args.find((a) => !a.startsWith("--") && args[args.indexOf(a) - 1] !== "--only" && args[args.indexOf(a) - 1] !== "--target");
const dry = args.includes("--dry");
const force = args.includes("--force");
const staging = args[args.indexOf("--target") + 1] === "staging";
const onlyArg = args[args.indexOf("--only") + 1];
const only = args.includes("--only") && onlyArg ? onlyArg.split(",").map((s) => norm(s)) : null;
if (!dir) {
  console.error('Uso: node scripts/upload-product-images.mjs "carpeta" [--target staging] [--only "A,B"] [--dry] [--force]');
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

function norm(s) {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase()
    .replace(/\.(JPG|JPEG|PNG|WEBP)$/i, "").replace(/\(\d+\)/g, "").replace(/[^A-Z0-9.]+/g, " ").trim();
}
const STOP = new Set(["DE", "DEL", "LA", "EL", "PARA", "CON", "Y", "X", "TIPO"]);
const toks = (s) => new Set(norm(s).split(" ").filter((t) => t && !STOP.has(t)));

const catalog = await (await fetch(`${WP}/wp-json/mundilujos/v1/products`)).json();
const products = (Array.isArray(catalog) ? catalog : catalog.products).map((p) => ({ ...p, t: toks(p.name) }));

const files = readdirSync(dir).filter((f) => /\.(jpe?g|png)$/i.test(f)).filter((f) => !only || only.some((o) => norm(f).includes(o)));

const plan = [];
for (const f of files) {
  const ft = toks(f);
  let best = null;
  for (const p of products) {
    const inter = [...ft].filter((x) => p.t.has(x)).length;
    if (inter !== ft.size) continue; // todas las palabras del archivo deben estar en el producto
    const score = inter / Math.max(ft.size, p.t.size);
    if (!best || score > best.score) best = { p, score };
  }
  plan.push({ f, p: best?.p, score: best?.score ?? 0 });
}

for (const x of plan) {
  const state = !x.p ? "SIN PAREJA" : x.p.images?.length && !force ? "ya tiene imagen" : "ok";
  console.log(`${state.padEnd(16)} ${x.f}  →  ${x.p ? `${x.p.name} (${x.p.ref})` : "-"}`);
}
if (dry) process.exit(0);

async function api(method, path, body, headers = {}) {
  const res = await fetch(`${WP}/wp-json${path}`, { method, headers: { Authorization: auth, ...headers }, body });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${json.message ?? ""}`);
  return json;
}

let done = 0;
for (const x of plan) {
  if (!x.p || (x.p.images?.length && !force)) continue;
  const webp = await sharp(join(dir, x.f)).rotate().resize({ width: 1200, height: 1200, fit: "inside", withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
  const name = `${x.p.ref || x.p.slug}.webp`;
  const media = await api("POST", "/wp/v2/media", webp, {
    "Content-Type": "image/webp",
    "Content-Disposition": `attachment; filename="${name}"`,
  });
  await api("POST", `/wc/v3/products/${x.p.id}`, JSON.stringify({ images: [{ id: media.id }] }), { "Content-Type": "application/json" });
  done++;
  console.log(`subida ${name} (${Math.round(webp.length / 1024)} KB) → producto ${x.p.id}`);
}
console.log(`Listo: ${done} imágenes asignadas.`);
