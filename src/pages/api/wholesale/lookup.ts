import type { APIRoute } from "astro";
import { getCartCatalog, getProducts } from "@/data/products.js";
import { WHOLESALE_ENABLED, lookupWholesale, rateLimited, WholesaleLookupError, effectiveUnitPrice } from "@/lib/wholesale";

export const prerender = false;

function json(data: unknown, status: number) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

/**
 * Consulta de precios mayoristas desde el checkout. Devuelve solo {wholesale, prices} para los
 * ítems del carrito — nada de datos personales ni del registro de clientes.
 */
export const POST: APIRoute = async ({ request, clientAddress }) => {
  if (!WHOLESALE_ENABLED) return json({ wholesale: false, prices: {} }, 200);

  let body: { document?: string; email?: string; cartIds?: unknown };
  try {
    body = await request.json();
  } catch {
    return json({ error: "JSON inválido" }, 400);
  }

  let ip = "unknown";
  try {
    ip = clientAddress;
  } catch {
    // clientAddress no está disponible en todos los entornos.
  }
  if (rateLimited(`wholesale:${ip}`)) {
    return json({ error: "Demasiados intentos. Espera unos minutos e intenta de nuevo." }, 429);
  }

  const cartIds = Array.isArray(body.cartIds) ? body.cartIds.filter((c): c is string => typeof c === "string").slice(0, 60) : [];
  const catalogById = new Map(getCartCatalog(await getProducts()).map((e) => [e.cartId, e]));
  const knownIds = cartIds.filter((id) => catalogById.has(id));

  try {
    const result = await lookupWholesale(body.document, body.email, knownIds);
    // Solo se devuelven precios realmente menores al normal del catálogo.
    const prices: Record<string, number> = {};
    for (const id of knownIds) {
      const entry = catalogById.get(id)!;
      const unit = effectiveUnitPrice(entry, result.prices);
      if (unit < entry.price) prices[id] = unit;
    }
    return json({ wholesale: result.wholesale, prices }, 200);
  } catch (error) {
    if (error instanceof WholesaleLookupError) {
      return json({ error: "No pudimos validar tu registro mayorista en este momento. Intenta de nuevo." }, 503);
    }
    throw error;
  }
};
