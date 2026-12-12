import type { APIRoute } from "astro";
import { createHash } from "node:crypto";
import { getCartCatalog, getProducts } from "@/data/products.js";
import { buildReference, lookupWholesale, priceLines, WholesaleLookupError } from "@/lib/wholesale";
import { rateLimited } from "@/lib/rate-limit";

export const prerender = false;

interface CartItem {
  cartId: string;
  qty: number;
}

const CURRENCY = "COP";

export const POST: APIRoute = async ({ request, clientAddress }) => {
  let ip = "unknown";
  try {
    ip = clientAddress;
  } catch {
    // clientAddress no está disponible en todos los entornos.
  }
  // Cada firma puede disparar una consulta al registro de mayoristas en WordPress: se limita por origen.
  if (rateLimited(`signature:${ip}`, 30)) {
    return new Response(JSON.stringify({ error: "Demasiados intentos. Espera unos minutos e intenta de nuevo." }), {
      status: 429,
    });
  }

  let items: CartItem[];
  let document: string | undefined;
  let email: string | undefined;
  try {
    const body = await request.json();
    items = Array.isArray(body?.items) ? body.items : [];
    document = typeof body?.document === "string" ? body.document : undefined;
    email = typeof body?.email === "string" ? body.email : undefined;
  } catch {
    return new Response(JSON.stringify({ error: "JSON inválido" }), { status: 400 });
  }

  if (items.length === 0) {
    return new Response(JSON.stringify({ error: "El carrito está vacío" }), { status: 400 });
  }

  // El monto SIEMPRE se recalcula en el servidor a partir de los precios reales —
  // nunca se confía en un monto enviado por el cliente. `cartId` puede ser el slug
  // de un producto simple, o "slug::variationId" para una variación específica.
  const catalog = getCartCatalog(await getProducts({ fresh: true }));
  const catalogById = new Map(catalog.map((entry) => [entry.cartId, entry]));

  const lines: { entry: NonNullable<ReturnType<typeof catalogById.get>>; qty: number }[] = [];
  for (const item of items) {
    const qty = Number(item.qty);
    if (!Number.isFinite(qty) || qty <= 0) {
      return new Response(JSON.stringify({ error: `Cantidad inválida para ${item.cartId}` }), { status: 400 });
    }
    const entry = catalogById.get(item.cartId);
    if (!entry) {
      return new Response(JSON.stringify({ error: `Producto no encontrado: ${item.cartId}` }), { status: 400 });
    }
    // Se avisa antes de cobrar: un pago aprobado de algo agotado ya no se puede deshacer aquí.
    if (entry.inStock === false) {
      return new Response(JSON.stringify({ error: `${entry.name} está agotado. Quítalo del carrito para continuar.` }), { status: 409 });
    }
    lines.push({ entry, qty });
  }

  // Precio mayorista: se valida de nuevo aquí (documento + correo contra el registro de
  // mayoristas), sin confiar en lo que haya mostrado el navegador. Si el registro no responde
  // no se cobra precio normal en silencio a un posible mayorista.
  let wholesale;
  try {
    wholesale = await lookupWholesale(document, email, lines.map((l) => l.entry.cartId));
  } catch (error) {
    if (error instanceof WholesaleLookupError) {
      return new Response(
        JSON.stringify({ error: "No pudimos validar tu registro mayorista en este momento. Intenta de nuevo." }),
        { status: 503 }
      );
    }
    throw error;
  }

  const { subtotal } = priceLines(lines, wholesale.prices);
  const total = subtotal;
  const amountInCents = Math.round(total * 100);
  const reference = buildReference(wholesale.wholesale ? wholesale.customerId : 0);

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
