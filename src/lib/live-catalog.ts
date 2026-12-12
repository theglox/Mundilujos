/**
 * Catálogo en vivo: se consulta a WordPress/WooCommerce en el servidor (no en la construcción),
 * se agrupa según el portafolio y se guarda en memoria unos segundos para no golpear a WordPress
 * en cada visita. `fresh: true` se salta la memoria (úsalo al cobrar: el stock debe ser el real).
 */
import portfolio from "../data/portafolio.json";
import portfolioAuto from "../data/portafolio-auto.json";
import descatalogados from "../data/descatalogados.json";
import { groupProducts, type PortfolioProduct, type WooItem } from "./portfolio-grouping";

export interface Variation {
  id: number;
  color: string;
  size?: string;
  price: number;
  ref: string;
  images: string[];
  inStock?: boolean;
}

interface BaseProduct {
  slug: string;
  name: string;
  brand: string;
  category: string;
  shortDescription: string;
  description: string;
  garantia?: string | null;
  badge?: string | null;
}

export interface SimpleProduct extends BaseProduct {
  type: "simple";
  price: number;
  ref: string;
  images: string[];
  inStock?: boolean;
}

export interface VariableProduct extends BaseProduct {
  type: "variable";
  /** true = las variaciones son productos simples de WooCommerce agrupados (id de variación = id del producto). */
  grouped?: boolean;
  variations: Variation[];
}

export type Product = SimpleProduct | VariableProduct;

/** Segundos que el catálogo agrupado vive en memoria del servidor. */
const TTL_MS = 30_000;

let cache: { at: number; data: Product[] } | null = null;
let inflight: Promise<Product[]> | null = null;

async function load(): Promise<Product[]> {
  const apiUrl = import.meta.env.WP_API_URL;
  const response = await fetch(`${apiUrl}/wp-json/mundilujos/v1/products`);
  if (!response.ok) throw new Error(`WooCommerce devolvió HTTP ${response.status}`);
  const items = (await response.json()) as WooItem[];
  const grouped = groupProducts(
    items,
    [...(portfolio as PortfolioProduct[]), ...(portfolioAuto as PortfolioProduct[])],
    descatalogados as string[]
  );
  return grouped as unknown as Product[];
}

export async function fetchCatalog({ fresh = false }: { fresh?: boolean } = {}): Promise<Product[]> {
  if (!fresh && cache && Date.now() - cache.at < TTL_MS) return cache.data;
  // Varias visitas simultáneas comparten una sola consulta a WordPress.
  if (!inflight || fresh) {
    const request = load()
      .then((data) => {
        cache = { at: Date.now(), data };
        return data;
      })
      .finally(() => {
        if (inflight === request) inflight = null;
      });
    inflight = request;
  }
  try {
    return await inflight;
  } catch (error) {
    // WordPress caído: se sirve la última copia buena si existe (no al cobrar: ahí se exige el dato real).
    if (!fresh && cache) return cache.data;
    console.warn("[catalog] WordPress no disponible:", (error as Error).message);
    return [];
  }
}
