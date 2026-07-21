import type { APIRoute } from "astro";
import { createHash } from "node:crypto";
import { getCartCatalog, getProducts } from "@/data/products.js";

export const prerender = false;

interface CartItem {
  cartId: string;
  qty: number;
}

const SHIPPING_COST = 15000;
const CURRENCY = "COP";

export const POST: APIRoute = async ({ request }) => {
  let items: CartItem[];
  try {
    const body = await request.json();
    items = Array.isArray(body?.items) ? body.items : [];
  } catch {
    return new Response(JSON.stringify({ error: "JSON inválido" }), { status: 400 });
  }

  if (items.length === 0) {
    return new Response(JSON.stringify({ error: "El carrito está vacío" }), { status: 400 });
  }

  // El monto SIEMPRE se recalcula en el servidor a partir de los precios reales —
  // nunca se confía en un monto enviado por el cliente. `cartId` puede ser el slug
  // de un producto simple, o "slug::variationId" para una variación específica.
  const catalog = getCartCatalog(await getProducts());
  const catalogById = new Map(catalog.map((entry) => [entry.cartId, entry]));

  let subtotal = 0;
  for (const item of items) {
    const qty = Number(item.qty);
    if (!Number.isFinite(qty) || qty <= 0) {
      return new Response(JSON.stringify({ error: `Cantidad inválida para ${item.cartId}` }), { status: 400 });
    }
    const entry = catalogById.get(item.cartId);
    if (!entry) {
      return new Response(JSON.stringify({ error: `Producto no encontrado: ${item.cartId}` }), { status: 400 });
    }
    subtotal += entry.price * qty;
  }

  const total = subtotal + SHIPPING_COST;
  const amountInCents = Math.round(total * 100);
  const reference = `ML-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const integritySecret = import.meta.env.WOMPI_INTEGRITY_SECRET;
  const publicKey = import.meta.env.PUBLIC_WOMPI_PUBLIC_KEY;

  if (!integritySecret || !publicKey) {
    return new Response(
      JSON.stringify({ error: "Wompi no está configurado (faltan WOMPI_INTEGRITY_SECRET / PUBLIC_WOMPI_PUBLIC_KEY)" }),
      { status: 500 }
    );
  }

  const signature = createHash("sha256")
    .update(`${reference}${amountInCents}${CURRENCY}${integritySecret}`)
    .digest("hex");

  return new Response(
    JSON.stringify({ reference, amountInCents, currency: CURRENCY, signature, publicKey }),
    { status: 200, headers: { "Content-Type": "application/json" } }
  );
};
