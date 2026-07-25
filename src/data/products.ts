import { getCollection, type CollectionEntry } from "astro:content";
import type { FilterGroup } from "@/components/products/CatalogSidebar.astro";

type ProductEntry = CollectionEntry<"products">;
export type Product = ProductEntry["data"] & { slug: string };
export type SimpleProduct = Extract<Product, { type: "simple" }>;
export type VariableProduct = Extract<Product, { type: "variable" }>;

function byName(a: Product, b: Product): number {
  return a.name.localeCompare(b.name);
}

export async function getProducts(): Promise<Product[]> {
  const entries = await getCollection("products");
  return entries.map((entry: ProductEntry) => ({ slug: entry.id, ...entry.data })).sort(byName);
}

export async function getProduct(slug: string): Promise<Product | undefined> {
  const products = await getProducts();
  console.log("🚀 ~ getProduct ~ products:", products)
  return products.find((product) => product.slug === slug);
}

export function getRelated(products: Product[], slug: string, limit = 3): Product[] {
  const current = products.find((product) => product.slug === slug);
  if (!current) return products.slice(0, limit);

  return products
    .filter((product) => product.slug !== slug)
    .sort((a, b) => {
      const aScore = a.category === current.category ? -1 : 1;
      const bScore = b.category === current.category ? -1 : 1;
      return aScore - bScore || byName(a, b);
    })
    .slice(0, limit);
}

export function getProductFilters(products: Product[]): {
  categories: string[];
  brands: string[];
} {
  return {
    categories: [...new Set(products.map((product) => product.category))],
    brands: [...new Set(products.map((product) => product.brand).filter(Boolean))],
  };
}

export function formatPrice(value: number): string {
  return new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency: "COP",
    maximumFractionDigits: 0,
  }).format(value);
}

/** Precio a mostrar en catálogo/tarjeta: fijo para simples, "desde el menor" para variables. */
export function getDisplayPrice(product: Product): { amount: number; isFrom: boolean } {
  if (product.type === "simple") {
    return { amount: product.price, isFrom: false };
  }
  const amount = Math.min(...product.variations.map((v) => v.price));
  return { amount, isFrom: true };
}

/**
 * Tabla plana para el carrito: una fila por producto simple, y una fila por cada
 * variación de un producto variable (id compuesto `slug::variationId`) — así el
 * carrito siempre referencia un ítem con precio/ref/color inequívocos.
 */
export interface CartCatalogEntry {
  cartId: string;
  slug: string;
  name: string;
  brand: string;
  category: string;
  price: number;
  ref: string;
  color?: string;
}

export function getCartCatalog(products: Product[]): CartCatalogEntry[] {
  const entries: CartCatalogEntry[] = [];
  for (const product of products) {
    if (product.type === "simple") {
      entries.push({
        cartId: product.slug,
        slug: product.slug,
        name: product.name,
        brand: product.brand,
        category: product.category,
        price: product.price,
        ref: product.ref,
      });
    } else {
      for (const variation of product.variations) {
        entries.push({
          cartId: `${product.slug}::${variation.id}`,
          slug: product.slug,
          name: `${product.name} — ${variation.color}`,
          brand: product.brand,
          category: product.category,
          price: variation.price,
          ref: variation.ref,
          color: variation.color,
        });
      }
    }
  }
  return entries;
}

export async function getCatalogFilterGroups(products: Product[]): Promise<FilterGroup[]> {
  const [categories, brands] = await Promise.all([
    getCategoryOptions(products),
    getBrandOptions(products),
  ]);

  return [
    {
      id: "category",
      label: "Categoría",
      options: categories,
    },
    {
      id: "brand",
      label: "Marca",
      options: brands,
    },
    {
      id: "price",
      label: "Precio",
      options: [
        { value: "0-50000", label: "Menos de $50.000" },
        { value: "50000-150000", label: "$50.000 – $150.000" },
        { value: "150000+", label: "Más de $150.000" },
      ],
    },
    {
      id: "saletype",
      label: "Tipo de venta",
      // TODO WC: enlazar con tag/atributo personalizado en WooCommerce
      options: [
        { value: "detal", label: "Al detal" },
        { value: "mayor", label: "Por mayor" },
      ],
    },
  ];
}
// ── Cada grupo tiene su propia función de origen ─────────────────────────
// Así, cuando cambie la fuente, se ajusta UNA función a la vez sin tocar
// getCatalogFilterGroups ni el resto del catálogo.

async function getCategoryOptions(products: Product[]) {
  const unique = [...new Set(products.map((p) => p.category))];
  return unique.map((c) => ({ value: c, label: c }));
}

async function getBrandOptions(products: Product[]) {
  const unique = [...new Set(products.map((p) => p.brand).filter(Boolean))];
  return unique.map((b) => ({ value: b, label: b }));
}
