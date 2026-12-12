import type { CartCatalogEntry } from "@/data/products.js";

/**
 * Precios mayoristas — SOLO servidor. El navegador nunca habla con WordPress para esto;
 * siempre pasa por las rutas de Astro, que consultan el endpoint protegido de WooCommerce
 * con el Application Password.
 */

export interface WholesaleResult {
  wholesale: boolean;
  /** Id del usuario mayorista en WordPress (0 si no es mayorista). Nunca se envía al navegador. */
  customerId: number;
  /** cartId → precio mayorista unitario (solo productos que tengan uno válido). */
  prices: Record<string, number>;
}

export class WholesaleLookupError extends Error {}

/**
 * Interruptor del precio mayorista. En false no se consulta el registro de mayoristas en WordPress
 * (ni desde el checkout, ni al firmar el pago, ni al crear el pedido) y todos pagan precio normal.
 */
export const WHOLESALE_ENABLED = false;

const NOT_WHOLESALE: WholesaleResult = { wholesale: false, customerId: 0, prices: {} };

/**
 * Consulta si (documento + correo) pertenece a un mayorista y qué precio le corresponde
 * en cada ítem. Sin documento o correo no se consulta (no es mayorista).
 * Lanza WholesaleLookupError si WordPress no responde: quien llama decide si falla el cobro
 * (nunca se cobra precio normal en silencio a alguien que sí es mayorista).
 */
export async function lookupWholesale(
  document: string | undefined,
  email: string | undefined,
  cartIds: string[]
): Promise<WholesaleResult> {
  if (!WHOLESALE_ENABLED) return NOT_WHOLESALE;
  const doc = (document ?? "").trim();
  const mail = (email ?? "").trim();
  if (!doc || !mail || cartIds.length === 0) return NOT_WHOLESALE;
  return queryWholesale({ document: doc, email: mail }, cartIds);
}

/** Precios para un mayorista ya validado antes (id recibido en la referencia firmada del pago). */
export async function lookupWholesaleByCustomerId(customerId: number, cartIds: string[]): Promise<WholesaleResult> {
  if (!WHOLESALE_ENABLED) return NOT_WHOLESALE;
  if (!Number.isInteger(customerId) || customerId <= 0 || cartIds.length === 0) return NOT_WHOLESALE;
  return queryWholesale({ customerId }, cartIds);
}

async function queryWholesale(identity: { document: string; email: string } | { customerId: number }, cartIds: string[]): Promise<WholesaleResult> {
  const wpUrl = import.meta.env.WP_API_URL as string | undefined;
  const wpUser = import.meta.env.WP_API_USERNAME as string | undefined;
  const wpPass = import.meta.env.WP_API_PASSWORD as string | undefined;
  if (!wpUrl || !wpUser || !wpPass) throw new WholesaleLookupError("WooCommerce no está configurado");

  let res: Response;
  try {
    res = await fetch(`${wpUrl}/wp-json/mundilujos/v1/wholesale/prices`, {
      method: "POST",
      headers: {
        Authorization: "Basic " + Buffer.from(`${wpUser}:${wpPass}`).toString("base64"),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ ...identity, cartIds }),
    });
  } catch {
    throw new WholesaleLookupError("No se pudo consultar el registro de mayoristas");
  }
  if (!res.ok) throw new WholesaleLookupError(`El registro de mayoristas respondió HTTP ${res.status}`);

  const data = (await res.json().catch(() => null)) as Partial<WholesaleResult> | null;
  if (!data || typeof data.wholesale !== "boolean") throw new WholesaleLookupError("Respuesta inválida del registro de mayoristas");
  if (!data.wholesale) return NOT_WHOLESALE;

  return {
    wholesale: true,
    customerId: Number(data.customerId) || 0,
    prices: data.prices && typeof data.prices === "object" ? (data.prices as Record<string, number>) : {},
  };
}

export interface PricedLine {
  entry: CartCatalogEntry;
  qty: number;
  /** Precio normal unitario (catálogo). */
  regularPrice: number;
  /** Precio unitario efectivo (mayorista si aplica, si no el normal). */
  unitPrice: number;
  wholesaleApplied: boolean;
}

/** Precio unitario efectivo. El precio mayorista solo se acepta si es positivo y MENOR al normal. */
export function effectiveUnitPrice(entry: CartCatalogEntry, wholesalePrices: Record<string, number>): number {
  const w = Number(wholesalePrices[entry.cartId]);
  return Number.isFinite(w) && w > 0 && w < entry.price ? Math.round(w) : entry.price;
}

export function priceLines(
  lines: { entry: CartCatalogEntry; qty: number }[],
  wholesalePrices: Record<string, number>
): { lines: PricedLine[]; subtotal: number; regularSubtotal: number; savings: number } {
  const priced = lines.map(({ entry, qty }) => {
    const unitPrice = effectiveUnitPrice(entry, wholesalePrices);
    return { entry, qty, regularPrice: entry.price, unitPrice, wholesaleApplied: unitPrice < entry.price };
  });
  const subtotal = priced.reduce((t, l) => t + l.unitPrice * l.qty, 0);
  const regularSubtotal = priced.reduce((t, l) => t + l.regularPrice * l.qty, 0);
  return { lines: priced, subtotal, regularSubtotal, savings: regularSubtotal - subtotal };
}

/**
 * La referencia de Wompi la genera y firma SOLO este servidor (la firma de integridad cubre
 * referencia + monto), así que el sufijo "-W<id>" no lo puede falsificar el navegador y sirve
 * para que, tras el pago, la creación del pedido sepa que el cobro fue mayorista.
 */
export function buildReference(wholesaleCustomerId: number): string {
  const base = `ML-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return wholesaleCustomerId > 0 ? `${base}-W${wholesaleCustomerId}` : base;
}

export function wholesaleCustomerFromReference(reference: unknown): number {
  const match = /-W(\d+)$/.exec(typeof reference === "string" ? reference : "");
  return match ? Number(match[1]) : 0;
}

export { rateLimited } from "./rate-limit";
