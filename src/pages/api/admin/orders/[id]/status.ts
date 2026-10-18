import type { APIRoute } from "astro";

export const prerender = false;

const EDITABLE_STATUSES = new Set(["processing", "on-hold", "completed", "cancelled", "refunded"]);

export const POST: APIRoute = async ({ params, request, cookies }) => {
  const cookie = cookies.get("ml_admin")?.value;
  const sessionSecret = import.meta.env.ADMIN_SESSION_SECRET;
  if (!sessionSecret || cookie !== sessionSecret) {
    return new Response(JSON.stringify({ error: "No autorizado" }), { status: 401 });
  }

  const orderId = params.id;
  let body: { status?: string };
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ error: "JSON inválido" }), { status: 400 });
  }

  if (!body.status || !EDITABLE_STATUSES.has(body.status)) {
    return new Response(JSON.stringify({ error: "Estado inválido" }), { status: 400 });
  }

  const wpUrl = import.meta.env.WP_API_URL;
  const wpUser = import.meta.env.WP_API_USERNAME;
  const wpPass = import.meta.env.WP_API_PASSWORD;

  if (!wpUrl || !wpUser || !wpPass) {
    return new Response(JSON.stringify({ error: "WooCommerce no está configurado" }), { status: 500 });
  }

  const basicAuth = "Basic " + Buffer.from(`${wpUser}:${wpPass}`).toString("base64");

  try {
    const res = await fetch(`${wpUrl}/wp-json/wc/v3/orders/${orderId}`, {
      method: "PUT",
      headers: { Authorization: basicAuth, "Content-Type": "application/json" },
      body: JSON.stringify({ status: body.status }),
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      return new Response(JSON.stringify({ error: `WooCommerce respondió ${res.status}: ${errBody.slice(0, 200)}` }), {
        status: 502,
      });
    }
  } catch {
    return new Response(JSON.stringify({ error: "No se pudo conectar con WooCommerce" }), { status: 502 });
  }

  return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } });
};
