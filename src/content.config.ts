import { defineCollection } from "astro:content";
import { z } from "astro/zod";

const simpleProductSchema = z.object({
  type: z.literal("simple"),
  name: z.string(),
  brand: z.string(),
  category: z.string(),
  price: z.number(),
  shortDescription: z.string(),
  description: z.string(),
  ref: z.string(),
  garantia: z.string().nullable().optional(),
  images: z.array(z.string()),
  badge: z.string().nullable().optional(),
});

const variationSchema = z.object({
  id: z.number(),
  color: z.string(),
  price: z.number(),
  ref: z.string(),
  images: z.array(z.string()),
});

const variableProductSchema = z.object({
  type: z.literal("variable"),
  name: z.string(),
  brand: z.string(),
  category: z.string(),
  shortDescription: z.string(),
  description: z.string(),
  garantia: z.string().nullable().optional(),
  badge: z.string().nullable().optional(),
  variations: z.array(variationSchema).min(1),
});

const products = defineCollection({
  // El catálogo vive en WooCommerce — este loader lee el endpoint propio
  // `mundilujos/v1/products` (público, de solo lectura) en build-time y ya
  // viene con las variaciones de los productos variables resueltas.
  loader: async () => {
    const apiUrl = import.meta.env.WP_API_URL;
    try {
      const response = await fetch(`${apiUrl}/wp-json/mundilujos/v1/products`);
      if (!response.ok) {
        console.warn(`[products] WooCommerce devolvió HTTP ${response.status} — usando catálogo vacío.`);
        return [];
      }
      const items = (await response.json()) as Array<{ slug: string } & Record<string, unknown>>;
      return items.map((item) => ({ ...item, id: item.slug }));
    } catch {
      console.warn("[products] WordPress no disponible — usando catálogo vacío.");
      return [];
    }
  },
  schema: z.union([simpleProductSchema, variableProductSchema]),
});

export const collections = { products };
