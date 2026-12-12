import { defineConfig } from "astro/config";
import sitemap from "@astrojs/sitemap";
import icon from "astro-icon";
import vercel from "@astrojs/vercel";
import node from "@astrojs/node";

import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  site: process.env.SITE ?? "https://atelier-ko-topaz.vercel.app",
  integrations: [sitemap(), icon()],
  // El sitio es estático por defecto; el adapter habilita las rutas con `export const prerender = false`.
  // Vercel por defecto. En Hostinger (Node.js): DEPLOY_TARGET=node → servidor propio (`pnpm start`).
  adapter: process.env.DEPLOY_TARGET === "node" ? node({ mode: "standalone" }) : vercel(),

  vite: {
    plugins: [tailwindcss()],
  },
});