import type { APIRoute } from "astro";
import { expectedSignature, mockTransactions, notFound, WOMPI_MOCK, type MockTransaction } from "@/lib/wompi-mock";

export const prerender = false;

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

/** Registra una transacción simulada (la llama el widget simulado al elegir un resultado). */
export const POST: APIRoute = async ({ request }) => {
  if (!WOMPI_MOCK) return notFound();

  let body: any;
  try {
    body = await request.json();
  } catch {
    return json({ error: "JSON inválido" }, 400);
  }

  const { reference, amountInCents, currency, signature, status, customerData, shippingAddress } = body ?? {};
  if (typeof reference !== "string" || !Number.isInteger(amountInCents) || typeof currency !== "string") {
    return json({ error: "Faltan reference / amountInCents / currency" }, 400);
  }
  // Igual que Wompi real: la firma de integridad debe corresponder a referencia + monto + moneda.
  if (signature !== expectedSignature(reference, amountInCents, currency)) {
    return json({ error: "Firma de integridad inválida" }, 400);
  }
  if (!["APPROVED", "PENDING", "DECLINED"].includes(status)) {
    return json({ error: "Estado inválido" }, 400);
  }

  const tx: MockTransaction = {
    id: `mock-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    status,
    amount_in_cents: amountInCents,
    currency,
    reference,
    customer_email: String(customerData?.email ?? ""),
    customer_data: {
      full_name: String(customerData?.fullName ?? ""),
      phone_number: String(customerData?.phoneNumber ?? ""),
    },
    shipping_address: {
      address_line_1: String(shippingAddress?.addressLine1 ?? ""),
      city: String(shippingAddress?.city ?? ""),
      region: String(shippingAddress?.region ?? ""),
      country: "CO",
    },
  };
  mockTransactions.set(tx.id, tx);
  return json({ id: tx.id, status: tx.status }, 201);
};
