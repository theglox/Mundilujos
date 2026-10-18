import type { APIRoute } from "astro";
import { jwtVerify } from "jose";
import { getCartCatalog, getProducts, type CartCatalogEntry } from "@/data/products.js";

export const prerender = false;

interface CartItem {
  cartId: string;
  qty: number;
}

const SHIPPING_COST = 15000;

function json(data: unknown, status: number) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
}

/**
 * Verifica el JWT (HS256) emitido por el plugin "JWT Authentication for WP REST API"
 * usando el mismo secreto configurado como JWT_AUTH_SECRET_KEY en wp-config.php.
 */
async function verifyCustomerToken(token: string | undefined, secret: string): Promise<number | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(secret));
    const uid = (payload as any)?.data?.user?.id;
    return uid ? Number(uid) : null;
  } catch {
    return null;
  }
}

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

export const POST: APIRoute = async ({ request, cookies }) => {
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

  // 1. Recalcular el total server-side — nunca confiar en lo que mande el cliente.
  const catalog = getCartCatalog(await getProducts());
  const catalogById = new Map(catalog.map((entry) => [entry.cartId, entry]));

  let subtotal = 0;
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
    subtotal += entry.price * qty;
    resolvedItems.push({ entry, qty });
  }
  const total = subtotal + SHIPPING_COST;
  const amountInCents = Math.round(total * 100);

  // 2. Verificar la transacción directamente contra Wompi — el cliente ya la
  // verificó en confirmacion.astro, pero eso no es de fiar por sí solo.
  const wompiEnv = import.meta.env.PUBLIC_WOMPI_ENV === "production" ? "production" : "sandbox";
  const wompiHost = wompiEnv === "production" ? "https://production.wompi.co/v1" : "https://sandbox.wompi.co/v1";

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
  for (const { entry, qty } of resolvedItems) {
    const productId = await resolveProductId(entry.slug);
    if (!productId) {
      return json({ error: `Producto no encontrado en WooCommerce: ${entry.slug}` }, 400);
    }
    const variationId = entry.cartId.includes("::") ? Number(entry.cartId.split("::")[1]) : undefined;
    lineItems.push({
      product_id: productId,
      ...(variationId ? { variation_id: variationId } : {}),
      quantity: qty,
      subtotal: String(entry.price * qty),
      total: String(entry.price * qty),
    });
  }

  // 4. Si hay un cliente logueado (cookie ml_customer), asociar el pedido a su cuenta.
  const jwtSecret = import.meta.env.JWT_AUTH_SECRET_KEY as string | undefined;
  const customerToken = cookies.get("ml_customer")?.value;
  const customerId = jwtSecret ? await verifyCustomerToken(customerToken, jwtSecret) : null;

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

  const orderPayload = {
    status: "processing",
    customer_id: customerId ?? 0,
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
    shipping_lines: [{ method_id: "flat_rate", method_title: "Envío", total: String(SHIPPING_COST) }],
    meta_data: [
      { key: "_wompi_reference", value: transaction.reference },
      ...(contact?.document ? [{ key: "_billing_document", value: contact.document }] : []),
    ],
  };

  // 5. Crear el pedido en WooCommerce.
  let order: any;
  try {
    const res = await fetch(`${wpUrl}/wp-json/wc/v3/orders`, {
      method: "POST",
      headers: { Authorization: basicAuth, "Content-Type": "application/json" },
      body: JSON.stringify(orderPayload),
    });
    order = await res.json();
    if (!res.ok) {
      return json({ error: order?.message ?? "WooCommerce rechazó el pedido" }, 502);
    }
  } catch {
    return json({ error: "No se pudo crear el pedido en WooCommerce" }, 502);
  }

  return json({ orderId: order.id, orderNumber: order.number ?? order.id }, 201);
};
