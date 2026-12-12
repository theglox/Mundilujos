import type { APIRoute } from "astro";
import { getCartCatalog, getProducts, type CartCatalogEntry } from "@/data/products.js";
import { WOMPI_MOCK } from "@/lib/wompi-mock";
import {
  lookupWholesaleByCustomerId,
  priceLines,
  WholesaleLookupError,
  wholesaleCustomerFromReference,
} from "@/lib/wholesale";

export const prerender = false;

interface CartItem {
  cartId: string;
  qty: number;
}


function json(data: unknown, status: number) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
}

const formatCop = (value: number) =>
  new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 }).format(value);

interface CheckoutContact {
  firstName?: string;
  lastName?: string;
  phone?: string;
  document?: string;
  email?: string;
  address?: string;
  city?: string;
  state?: string;
  postcode?: string;
}

export const POST: APIRoute = async ({ request }) => {
  let body: { transactionId?: string; items?: CartItem[]; contact?: CheckoutContact };
  try {
    body = await request.json();
  } catch {
    return json({ error: "JSON inválido" }, 400);
  }

  const transactionId = body.transactionId;
  const items = Array.isArray(body.items) ? body.items : [];
  const contact = body.contact ?? null;

  if (!transactionId) return json({ error: "Falta transactionId" }, 400);
  // El carrito ya se vació si esta ruta se vuelve a llamar tras una recarga —
  // esto evita crear un segundo pedido para la misma transacción sin necesitar
  // un lookup de idempotencia aparte.
  if (items.length === 0) return json({ error: "El carrito está vacío" }, 400);

  // 1. Verificar la transacción directamente contra Wompi — el cliente ya la
  // verificó en confirmacion.astro, pero eso no es de fiar por sí solo.
  const wompiEnv = import.meta.env.PUBLIC_WOMPI_ENV === "production" ? "production" : "sandbox";
  // Con PUBLIC_WOMPI_MOCK=true (solo en desarrollo) se verifica contra el Wompi simulado local.
  const wompiHost = WOMPI_MOCK
    ? `${new URL(request.url).origin}/api/mock-wompi`
    : wompiEnv === "production"
      ? "https://production.wompi.co/v1"
      : "https://sandbox.wompi.co/v1";

  let transaction: any;
  try {
    const res = await fetch(`${wompiHost}/transactions/${transactionId}`);
    const wompiBody = await res.json();
    transaction = wompiBody?.data;
  } catch {
    return json({ error: "No se pudo verificar la transacción con Wompi" }, 502);
  }

  if (!transaction) return json({ error: "Transacción no encontrada" }, 404);
  if (transaction.status !== "APPROVED") return json({ error: "El pago no está aprobado" }, 400);

  // 2. Recalcular el total server-side — nunca confiar en lo que mande el cliente.
  const catalog = getCartCatalog(await getProducts({ fresh: true }));
  const catalogById = new Map(catalog.map((entry) => [entry.cartId, entry]));

  const resolvedItems: { entry: CartCatalogEntry; qty: number }[] = [];
  for (const item of items) {
    const qty = Number(item.qty);
    if (!Number.isFinite(qty) || qty <= 0) {
      return json({ error: `Cantidad inválida para ${item.cartId}` }, 400);
    }
    const entry = catalogById.get(item.cartId);
    if (!entry) {
      return json({ error: `Producto no encontrado: ${item.cartId}` }, 400);
    }
    resolvedItems.push({ entry, qty });
  }

  // Si el cobro fue mayorista, la referencia (que solo genera y firma nuestro servidor)
  // trae el id del mayorista; los precios se vuelven a pedir al registro, no al navegador.
  const wholesaleCustomerId = wholesaleCustomerFromReference(transaction.reference);
  let wholesalePrices: Record<string, number> = {};
  if (wholesaleCustomerId > 0) {
    try {
      const result = await lookupWholesaleByCustomerId(
        wholesaleCustomerId,
        resolvedItems.map((l) => l.entry.cartId)
      );
      wholesalePrices = result.wholesale ? result.prices : {};
    } catch (error) {
      if (error instanceof WholesaleLookupError) {
        return json({ error: "No se pudo validar el precio mayorista del pedido" }, 502);
      }
      throw error;
    }
  }

  const priced = priceLines(resolvedItems, wholesalePrices);
  const total = priced.subtotal;
  const amountInCents = Math.round(total * 100);

  if (transaction.amount_in_cents !== amountInCents) {
    return json({ error: "El monto de la transacción no coincide con el carrito" }, 400);
  }

  const wpUrl = import.meta.env.WP_API_URL as string | undefined;
  const wpUser = import.meta.env.WP_API_USERNAME as string | undefined;
  const wpPass = import.meta.env.WP_API_PASSWORD as string | undefined;

  if (!wpUrl || !wpUser || !wpPass) {
    return json({ error: "WooCommerce no está configurado (faltan WP_API_URL/WP_API_USERNAME/WP_API_PASSWORD)" }, 500);
  }

  const basicAuth = "Basic " + Buffer.from(`${wpUser}:${wpPass}`).toString("base64");

  // Un pago solo puede generar UN pedido: antes de crear nada se reserva la transacción de forma
  // atómica en WordPress. Sin esto, alguien podría pagar una vez y repetir esta llamada para crear
  // pedidos gratis; si la transacción ya estaba reservada se devuelve el pedido existente.
  async function claimTransaction(action: "claim" | "complete" | "release", orderId?: number) {
    const res = await fetch(`${wpUrl}/wp-json/mundilujos/v1/transaction-claim`, {
      method: "POST",
      headers: { Authorization: basicAuth, "Content-Type": "application/json" },
      body: JSON.stringify({ transactionId, action, orderId }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as {
      claimed?: boolean;
      inProgress?: boolean;
      orderId?: number;
      number?: string;
      trackingCode?: string;
    };
  }

  let claim: Awaited<ReturnType<typeof claimTransaction>>;
  try {
    claim = await claimTransaction("claim");
  } catch {
    return json({ error: "No se pudo reservar la transacción en WooCommerce" }, 502);
  }
  if (!claim.claimed) {
    if (claim.orderId) {
      return json({ orderId: claim.orderId, orderNumber: claim.number ?? claim.orderId, trackingCode: claim.trackingCode ?? null }, 200);
    }
    return json({ error: "Este pago ya se está procesando. Intenta de nuevo en unos segundos." }, 409);
  }
  // Si algo falla a partir de aquí, se libera la reserva para poder reintentar.
  const releaseClaim = () => claimTransaction("release").catch(() => undefined);

  // 3. Resolver product_id (y variation_id) reales de WooCommerce por slug.
  const productIdCache = new Map<string, number>();
  async function resolveProductId(slug: string): Promise<number | null> {
    if (productIdCache.has(slug)) return productIdCache.get(slug)!;
    const res = await fetch(`${wpUrl}/wp-json/wc/v3/products?slug=${encodeURIComponent(slug)}`, {
      headers: { Authorization: basicAuth },
    });
    const arr = await res.json();
    const id = Array.isArray(arr) ? arr[0]?.id : undefined;
    if (id) productIdCache.set(slug, id);
    return id ?? null;
  }

  const lineItems = [];
  for (const line of priced.lines) {
    const { entry, qty } = line;
    // Variación de un producto agrupado: es un producto simple propio en WooCommerce (el que
    // sincroniza STEL), así que el pedido lleva ese producto y no una variación.
    const groupedProductId = entry.grouped ? Number(entry.cartId.split("::")[1]) : 0;
    const productId = groupedProductId || (await resolveProductId(entry.slug));
    if (!productId) {
      await releaseClaim();
      return json({ error: `Producto no encontrado en WooCommerce: ${entry.slug}` }, 400);
    }
    const variationId = !entry.grouped && entry.cartId.includes("::") ? Number(entry.cartId.split("::")[1]) : undefined;
    lineItems.push({
      product_id: productId,
      ...(variationId ? { variation_id: variationId } : {}),
      quantity: qty,
      // subtotal = precio normal, total = lo realmente cobrado: WooCommerce muestra el descuento.
      subtotal: String(line.regularPrice * qty),
      total: String(line.unitPrice * qty),
    });
  }

  // Los datos de contacto vienen del formulario de checkout (guardado en localStorage
  // justo antes de abrir el widget de Wompi) — trae más detalle que lo que Wompi
  // devuelve (documento, departamento, código postal). Si no llegó (localStorage
  // vacío/deshabilitado), se usa lo que sí devolvió la transacción de Wompi.
  const customerData = transaction.customer_data ?? {};
  const shippingAddress = transaction.shipping_address ?? {};

  let firstName: string;
  let lastName: string;
  if (contact?.firstName) {
    firstName = contact.firstName;
    lastName = contact.lastName || "-";
  } else {
    const fullName: string = customerData.full_name ?? "Cliente MundiLujos";
    const [fn, ...rest] = fullName.split(" ");
    firstName = fn;
    lastName = rest.join(" ") || "-";
  }

  const email = contact?.email ?? customerData.email ?? transaction.customer_email ?? "";
  const phone = contact?.phone ?? customerData.phone_number ?? "";
  const address1 = contact?.address ?? shippingAddress.address_line_1 ?? "";
  const city = contact?.city ?? shippingAddress.city ?? "";
  const state = contact?.state ?? "";
  const postcode = contact?.postcode ?? "";

  const isWholesaleOrder = wholesaleCustomerId > 0;

  const orderPayload = {
    // Primer estado tras un pago aprobado: "En espera" (el equipo lo pasa luego a "Preparando pedido").
    status: "on-hold",
    // Un pedido mayorista queda asociado al usuario mayorista en WooCommerce.
    ...(isWholesaleOrder ? { customer_id: wholesaleCustomerId } : {}),
    transaction_id: transactionId,
    billing: {
      first_name: firstName,
      last_name: lastName,
      email,
      phone,
      address_1: address1,
      city,
      state,
      postcode,
      country: "CO",
    },
    shipping: {
      first_name: firstName,
      last_name: lastName,
      address_1: address1,
      city,
      state,
      postcode,
      country: "CO",
    },
    line_items: lineItems,
    meta_data: [
      { key: "_wompi_reference", value: transaction.reference },
      ...(contact?.document ? [{ key: "_billing_document", value: contact.document }] : []),
      ...(isWholesaleOrder
        ? [
            { key: "_ml_wholesale", value: "1" },
            { key: "_ml_wholesale_customer_id", value: String(wholesaleCustomerId) },
            { key: "_ml_wholesale_savings", value: String(priced.savings) },
          ]
        : []),
    ],
  };

  // 4. Crear el pedido en WooCommerce.
  let order: any;
  try {
    const res = await fetch(`${wpUrl}/wp-json/wc/v3/orders`, {
      method: "POST",
      headers: { Authorization: basicAuth, "Content-Type": "application/json" },
      body: JSON.stringify(orderPayload),
    });
    order = await res.json();
    if (!res.ok) {
      // WooCommerce rechazó el pedido explícitamente: se libera la reserva para poder reintentar.
      await releaseClaim();
      return json({ error: order?.message ?? "WooCommerce rechazó el pedido" }, 502);
    }
  } catch {
    // Error de red: no se sabe si el pedido llegó a crearse, así que NO se libera la reserva
    // (evita duplicados; vence sola a los 10 minutos y se puede reintentar).
    return json({ error: "No se pudo crear el pedido en WooCommerce" }, 502);
  }

  // Se asocia el pedido creado a la transacción (los reintentos devolverán este mismo pedido).
  await claimTransaction("complete", order.id).catch(() => undefined);

  // 5. Nota interna para el equipo: pedido mayorista, para revisarlo (documento/correo).
  if (isWholesaleOrder) {
    const discounted = priced.lines.filter((l) => l.wholesaleApplied).length;
    const note =
      `PEDIDO MAYORISTA — precio mayorista aplicado a ${discounted} de ${priced.lines.length} producto(s). ` +
      `Ahorro: ${formatCop(priced.savings)}. Cliente mayorista #${wholesaleCustomerId}` +
      (contact?.document ? `, documento ${contact.document}` : "") +
      (email ? `, correo ${email}` : "") +
      ". Verificar antes de despachar.";
    try {
      await fetch(`${wpUrl}/wp-json/wc/v3/orders/${order.id}/notes`, {
        method: "POST",
        headers: { Authorization: basicAuth, "Content-Type": "application/json" },
        body: JSON.stringify({ note, customer_note: false }),
      });
    } catch {
      // La nota es informativa; el pedido ya está creado.
    }
  }

  return json(
    { orderId: order.id, orderNumber: order.number ?? order.id, trackingCode: order.tracking_code ?? null },
    201
  );
};
