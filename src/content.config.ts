import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";

const products = defineCollection({
  loader: glob({ pattern: "**/*.md", base: "./src/content/products" }),
  schema: ({ image }) =>
    z.object({
      name: z.string(),
      brand: z.string(),
      category: z.string(),
      price: z.number().int().nonnegative(),
      shortDescription: z.string(),
      ref: z.string(),
      garantia: z.string(),
      images: z.array(image()).optional(),
      order: z.number().int().nonnegative().default(999),
      badge: z.string().optional(),
    }),
});

export const collections = { products };
