/**
 * Agrupa los productos de WooCommerce que vienen de STEL Order (uno por color/talla, cada uno con
 * su referencia) en un solo producto con variaciones, usando el portafolio unificado
 * (src/data/portafolio.json, generado desde el CSV con scripts/build-portfolio.mjs).
 *
 * - El portafolio dice qué referencias (SKU) forman un producto y qué colores/tallas tiene.
 * - El color y la talla de cada referencia se deducen del NOMBRE que trae STEL ("… ROJO", "… M").
 * - Los productos de WooCommerce cuyo SKU no está en el portafolio se dejan tal cual.
 */

export interface PortfolioProduct {
  id: string;
  name: string;
  slug: string;
  category: string;
  subcategory: string;
  description: string;
  sizes: string[];
  colors: string[];
  refs: string[];
  badge: string | null;
}

/** Producto tal como lo entrega el endpoint mundilujos/v1/products de WordPress. */
export interface WooItem {
  id: number;
  slug: string;
  name: string;
  type: "simple" | "variable";
  ref?: string;
  price?: number;
  images?: string[];
  inStock?: boolean;
  [key: string]: unknown;
}

export type GroupedEntry = Record<string, unknown> & { slug: string };

/** STEL escribe los colores en femenino ("NEGRA", "ROJA") y "MATTE": se llevan a la forma del portafolio. */
const WORD_ALIASES: Record<string, string> = {
  amarilla: "amarillo",
  roja: "rojo",
  negra: "negro",
  blanca: "blanco",
  morada: "morado",
  dorada: "dorado",
  rosada: "rosado",
  plateada: "plata",
  matte: "mate",
};

/** Minúsculas, sin acentos, guiones y signos como espacios: "Tornasol-Azul" → "tornasol azul". */
export function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/(\d)([a-z]{4,})/g, "$1 $2") // "zxd-01amarilla" → "zxd 01 amarilla"
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .map((word) => WORD_ALIASES[word] ?? word)
    .join(" ");
}

/** ¿Aparece `needle` (ya normalizado) como palabra(s) completa(s) dentro de `haystack`? */
function containsWords(haystack: string, needle: string): boolean {
  return ` ${haystack} `.includes(` ${needle} `);
}

/** La opción más específica (la más larga) de `options` que aparece en el nombre, o "". */
function findOption(normalizedName: string, options: string[]): string {
  const sorted = [...options].sort((a, b) => normalize(b).length - normalize(a).length);
  for (const option of sorted) {
    const n = normalize(option);
    if (n && containsWords(normalizedName, n)) return option;
  }
  return "";
}

/** Orden natural de tallas; las desconocidas van al final, en su orden original. */
const SIZE_ORDER = ["xxs", "xs", "s", "m", "l", "xl", "xxl", "xxxl", "unica", "unico"];

function sizeRank(size: string): number {
  const i = SIZE_ORDER.indexOf(normalize(size));
  return i === -1 ? SIZE_ORDER.length : i;
}

/** Categorías anteriores de WooCommerce → categorías del portafolio (para productos que no vienen de STEL). */
const LEGACY_CATEGORIES: Record<string, string> = {
  "Luces LED": "Iluminación",
  Repuestos: "Línea racing",
  "Luces led": "Iluminación",
  "luces-led": "Iluminación",
  repuestos: "Línea racing",
  accesorios: "Accesorios",
  lujos: "Lujos",
  espejos: "Espejos",
};

export function groupProducts(
  allItems: WooItem[],
  portfolio: PortfolioProduct[],
  /** Referencias descatalogadas en STEL: no se muestran en la tienda. */
  hiddenRefs: string[] = []
): GroupedEntry[] {
  const hidden = new Set(hiddenRefs.map((ref) => ref.trim().toUpperCase()));
  const items = allItems.filter((item) => !(item.ref && hidden.has(item.ref.trim().toUpperCase())));
  const bySku = new Map<string, WooItem>();
  for (const item of items) {
    if (item.type === "simple" && item.ref) bySku.set(item.ref.trim().toUpperCase(), item);
  }

  const used = new Set<number>();
  const grouped: GroupedEntry[] = [];

  for (const group of portfolio) {
    const members = group.refs
      .map((ref) => bySku.get(ref.trim().toUpperCase()))
      .filter((item): item is WooItem => Boolean(item));
    if (members.length === 0) continue;
    members.forEach((m) => used.add(m.id));

    const first = members[0];
    const common = {
      slug: group.slug,
      name: group.name,
      brand: (first.brand as string) ?? "",
      category: group.category || "Otros",
      shortDescription: group.description || (first.shortDescription as string) || "",
      description: group.description || (first.description as string) || "",
      garantia: (first.garantia as string | null) ?? null,
      badge: group.badge ?? (first.badge as string | null) ?? null,
    };

    // Una sola referencia cargada: no hay nada que elegir, se muestra como producto simple.
    if (members.length === 1) {
      grouped.push({
        ...common,
        type: "simple",
        price: first.price ?? 0,
        ref: first.ref ?? "",
        images: first.images ?? [],
        inStock: first.inStock ?? true,
      });
      continue;
    }

    // Una variación por referencia: color y talla salen del nombre del producto en STEL.
    const variations = members.map((member) => {
      const normalizedName = normalize(member.name);
      return {
        id: member.id,
        color: findOption(normalizedName, group.colors),
        size: findOption(normalizedName, group.sizes),
        price: member.price ?? 0,
        ref: member.ref ?? "",
        images: member.images ?? [],
        inStock: member.inStock ?? true,
      };
    });

    // Referencias distintas que quedaron con el mismo color y talla (o sin ninguno): se distinguen
    // por la referencia, para que el cliente siempre pueda elegir cada una.
    const keyOf = (v: (typeof variations)[number]) => `${v.color}|${v.size}`;
    const counts = new Map<string, number>();
    variations.forEach((v) => counts.set(keyOf(v), (counts.get(keyOf(v)) ?? 0) + 1));
    variations.forEach((v) => {
      if ((counts.get(keyOf(v)) ?? 0) > 1 || (!v.color && !v.size)) {
        v.color = v.color ? `${v.color} (${v.ref})` : v.ref;
      }
    });

    variations.sort((a, b) => sizeRank(a.size) - sizeRank(b.size) || a.color.localeCompare(b.color, "es"));

    // Imagen de la tarjeta del catálogo: la primera variación que tenga foto.
    const cardImages = variations.find((v) => v.images.length > 0)?.images ?? [];

    grouped.push({ ...common, type: "variable", grouped: true, images: cardImages, variations });
  }

  // Productos de WooCommerce que no están en el portafolio: se conservan sin cambios.
  // Si el slug de un producto suelto coincide con el de un grupo, gana el grupo (ids únicos en el catálogo).
  const groupedSlugs = new Set(grouped.map((g) => g.slug));
  const rest = items
    .filter((item) => !used.has(item.id) && !groupedSlugs.has(item.slug))
    .map((item) => ({ ...item, category: LEGACY_CATEGORIES[item.category as string] ?? item.category })) as GroupedEntry[];
  return [...grouped, ...rest];
}
