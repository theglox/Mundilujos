import type { APIRoute } from "astro";

export const prerender = false;

const CODE_PATTERN = /^ML-[A-HJ-NP-Z2-9]{8}$/;

function json(data: unknown, status: number) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export const GET: APIRoute = async ({ url, clientAddress }) => {
  const code = (url.searchParams.get("code") ?? "").trim().toUpperCase();
  if (!CODE_PATTERN.test(code)) {
    return json({ error: "El número de seguimiento no tiene un formato válido (ej. ML-ABCD2345)." }, 400);
  }

  const wpUrl = import.meta.env.WP_API_URL as string | undefined;
  if (!wpUrl) return json({ error: "Servicio de seguimiento no configurado." }, 500);

  let ip = "";
  try {
    ip = clientAddress;
  } catch {
    // clientAddress no está disponible en todos los entornos.
  }

  try {
    const res = await fetch(`${wpUrl}/wp-json/mundilujos/v1/order-tracking?code=${encodeURIComponent(code)}`, {
      headers: ip ? { "X-ML-Client-IP": ip } : {},
    });
    const data = await res.json().catch(() => ({}));
    return json(data, res.status);
  } catch {
    return json({ error: "No pudimos consultar el pedido en este momento. Intenta de nuevo." }, 502);
  }
};
