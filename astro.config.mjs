import { defineConfig } from "astro/config";
import sitemap from "@astrojs/sitemap";
import icon from "astro-icon";
import vercel from "@astrojs/vercel";

import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  site: process.env.SITE ?? "https://atelier-ko-topaz.vercel.app",
  integrations: [sitemap(), icon()],
  // El sitio sigue siendo estático por defecto; el adapter solo habilita
  // las rutas marcadas con `export const prerender = false` (ej. api/wompi-signature.ts).
  adapter: vercel(),

  vite: {
    plugins: [tailwindcss()],
  },
});