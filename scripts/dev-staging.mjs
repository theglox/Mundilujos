// Arranca `astro dev` en local apuntando al WordPress de staging en Hostinger.
// Lee las variables STAGING_* de .env (sin imprimirlas) y las pasa como WP_API_* solo a este proceso.
import { readFileSync } from "node:fs";
import { spawn } from "node:child_process";

const env = {};
for (const line of readFileSync(new URL("../.env", import.meta.url), "utf8").split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

const host = env.STAGING_WP_HOST;
if (!host || !host.endsWith(".hostingersite.com")) {
  console.error("STAGING_WP_HOST falta o no es un *.hostingersite.com");
  process.exit(1);
}

const child = spawn(process.platform === "win32" ? "pnpm.cmd" : "pnpm", ["exec", "astro", "dev", ...process.argv.slice(2)], {
  stdio: "inherit",
  shell: process.platform === "win32",
  env: {
    ...process.env,
    WP_API_URL: `https://${host}`,
    WP_API_USERNAME: env.STAGING_WP_ADMIN_USER ?? "",
    WP_API_PASSWORD: env.STAGING_WP_APP_PASSWORD ?? "",
  },
});
child.on("exit", (code) => process.exit(code ?? 0));
