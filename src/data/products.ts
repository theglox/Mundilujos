import { getCollection, type CollectionEntry } from "astro:content";
import type { FilterGroup } from "@/components/products/CatalogSidebar.astro";
type ProductEntry = CollectionEntry<"products">;
export type Product = ProductEntry["data"] & { slug: string; description: string };

function slugFromEntry(entry: ProductEntry): string {
  return entry.id.replace(/\.(md|mdx)$/, "");
}

function descriptionFromEntry(entry: ProductEntry): string {
  return (entry.body ?? "").trim().replace(/\s+/g, " ");
}

function byOrderThenName(a: Product, b: Product): number {
  return a.order - b.order || a.name.localeCompare(b.name);
}

export async function getProducts(): Promise<Product[]> {
  const entries = await getCollection("products");
  return entries
    .map((entry: ProductEntry) => ({
      slug: slugFromEntry(entry),
      description: descriptionFromEntry(entry),
      ...entry.data,
    }))
    .sort(byOrderThenName);
}

export async function getProduct(slug: string): Promise<Product | undefined> {
  const products = await getProducts();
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
      return aScore - bScore || byOrderThenName(a, b);
    })
    .slice(0, limit);
}

export function getProductFilters(products: Product[]): {
  categories: string[];
  brands: string[];
} {
  return {
    categories: [...new Set(products.map((product) => product.category))],
    brands: [...new Set(products.map((product) => product.brand))],
  };
}

export function formatPrice(value: number): string {
  return new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency: "COP",
    maximumFractionDigits: 0,
  }).format(value);
}

export function productForJson(product: Product) {
  return {
    slug: product.slug,
    name: product.name,
    brand: product.brand,
    category: product.category,
    price: product.price,
    shortDescription: product.shortDescription,
    description: product.description,
    ref: product.ref,
    garantia: product.garantia,
  };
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
// Así, cuando migres, cambias UNA función a la vez sin tocar
// getCatalogFilterGroups ni el resto del catálogo.

async function getCategoryOptions(products: Product[]) {
  // hoy: derivado de los productos locales
  const unique = [...new Set(products.map((p) => p.category))];
  return unique.map((c) => ({ value: c, label: c }));

  // mañana:
  // const { data } = await WooCommerce.get("products/categories");
  // return data.map((c: any) => ({ value: c.slug, label: c.name }));
}

async function getBrandOptions(products: Product[]) {
  // hoy: derivado de los productos locales
  const unique = [...new Set(products.map((p) => p.brand))];
  return unique.map((b) => ({ value: b, label: b }));

  // mañana:
  // const { data } = await WooCommerce.get("products/attributes/1/terms");
  // return data.map((t: any) => ({ value: t.slug, label: t.name }));
}
