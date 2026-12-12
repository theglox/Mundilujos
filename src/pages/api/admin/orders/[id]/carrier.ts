import type { APIRoute } from "astro";
import { ADMIN_COOKIE, verifyAdminToken } from "@/lib/admin-session";

export const prerender = false;

function json(data: unknown, status: number) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
}

/**
 * Guarda el enlace de seguimiento de la transportadora de un pedido (y el nombre de la
 * transportadora). Vacío = quitar el enlace. El cliente lo ve en /seguimiento.
 */
export const POST: APIRoute = async ({ params, request, cookies }) => {
  if (!verifyAdminToken(cookies.get(ADMIN_COOKIE)?.value)) return json({ error: "No autorizado" }, 401);

  const orderId = Number(params.id);
  if (!Number.isInteger(orderId) || orderId <= 0) return json({ error: "Pedido inválido" }, 400);

  let body: { url?: unknown; name?: unknown };
  try {
    body = await request.json();
  } catch {
    return json({ error: "JSON inválido" }, 400);
  }

  const name = typeof body.name === "string" ? body.name.trim().replace(/[\r\n]+/g, " ").slice(0, 60) : "";
  const rawUrl = typeof body.url === "string" ? body.url.trim() : "";

  // Solo http(s): un enlace javascript: o data: se ejecutaría al pulsarlo en la página del cliente.
  let url = "";
  if (rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      if (!["http:", "https:"].includes(parsed.protocol) || rawUrl.length > 500) throw new Error("bad");
      url = parsed.toString();
    } catch {
      return json({ error: "El enlace debe ser una dirección válida que empiece por http:// o https://" }, 400);
    }
  }

  const wpUrl = import.meta.env.WP_API_URL;
  const wpUser = import.meta.env.WP_API_USERNAME;
  const wpPass = import.meta.env.WP_API_PASSWORD;
  if (!wpUrl || !wpUser || !wpPass) return json({ error: "WooCommerce no está configurado" }, 500);

  try {
    const res = await fetch(`${wpUrl}/wp-json/wc/v3/orders/${orderId}`, {
      method: "PUT",
      headers: {
        Authorization: "Basic " + Buffer.from(`${wpUser}:${wpPass}`).toString("base64"),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        meta_data: [
          { key: "_ml_carrier_url", value: url },
          { key: "_ml_carrier_name", value: name },
        ],
      }),
    });
    if (!res.ok) return json({ error: `WooCommerce respondió ${res.status}` }, 502);
  } catch {
    return json({ error: "No se pudo conectar con WooCommerce" }, 502);
  }

  return json({ ok: true, url, name }, 200);
};
