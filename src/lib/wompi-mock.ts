import { createHash } from "node:crypto";

/**
 * Wompi SIMULADO — solo para desarrollo local, para probar el flujo de compra completo sin llaves.
 * Se activa con PUBLIC_WOMPI_MOCK=true y SOLO en `astro dev`: en un build de producción
 * (import.meta.env.DEV === false) queda siempre desactivado, aunque la variable esté puesta.
 */
export const WOMPI_MOCK = import.meta.env.DEV && import.meta.env.PUBLIC_WOMPI_MOCK === "true";

export interface MockTransaction {
  id: string;
  status: "APPROVED" | "PENDING" | "DECLINED";
  amount_in_cents: number;
  currency: string;
  reference: string;
  customer_email: string;
  customer_data: { full_name: string; phone_number: string };
  shipping_address: { address_line_1: string; city: string; region: string; country: string };
}

// En memoria del proceso de desarrollo (sobrevive entre rutas; se pierde al reiniciar el servidor).
const g = globalThis as unknown as { __mlMockWompi?: Map<string, MockTransaction> };
export const mockTransactions: Map<string, MockTransaction> = (g.__mlMockWompi ??= new Map());

/** Misma fórmula de integridad que usa el widget real: sha256(referencia + monto + moneda + secreto). */
export function expectedSignature(reference: string, amountInCents: number, currency: string): string {
  const secret = import.meta.env.WOMPI_INTEGRITY_SECRET as string | undefined;
  return createHash("sha256").update(`${reference}${amountInCents}${currency}${secret}`).digest("hex");
}

export const notFound = () => new Response("Not found", { status: 404 });
