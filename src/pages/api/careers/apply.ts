import type { APIRoute } from "astro";
import { rateLimited } from "@/lib/rate-limit";
import { safePdfName, validatePdf } from "@/lib/pdf-validate";

export const prerender = false;

function json(data: unknown, status: number) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

const text = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");

/**
 * Solicitud de empleo: se valida aquí y se entrega a WordPress, que la envía por correo al
 * administrador. El navegador nunca habla con WordPress ni conoce la dirección de destino.
 */
export const POST: APIRoute = async ({ request, clientAddress }) => {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return json({ error: "Solicitud inválida" }, 400);
  }
  const body: Record<string, unknown> = Object.fromEntries(form.entries());

  // Campo trampa para bots: un humano nunca lo ve ni lo llena. Se responde "ok" sin enviar nada.
  if (text(body.website, 100)) return json({ ok: true }, 200);

  let ip = "unknown";
  try {
    ip = clientAddress;
  } catch {
    // clientAddress no está disponible en todos los entornos.
  }
  if (rateLimited(`careers:${ip}`, 5)) {
    return json({ error: "Demasiados envíos. Intenta de nuevo en unos minutos." }, 429);
  }

  const name = text(body.name, 120);
  const email = text(body.email, 160);
  const phone = text(body.phone, 40);
  const city = text(body.city, 80);
  const role = text(body.role, 120);
  const message = text(body.message, 3000);

  if (!name || !phone || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json({ error: "Completa tu nombre, un correo válido y tu teléfono." }, 400);
  }

  const cv = await validatePdf(form.get("cv"));
  if (!cv.ok) return json({ error: cv.error }, 400);
  const cvFile = form.get("cv") as File;

  const wpUrl = import.meta.env.WP_API_URL;
  const wpUser = import.meta.env.WP_API_USERNAME;
  const wpPass = import.meta.env.WP_API_PASSWORD;
  if (!wpUrl || !wpUser || !wpPass) return json({ error: "El envío no está configurado" }, 500);

  try {
    const res = await fetch(`${wpUrl}/wp-json/mundilujos/v1/job-application`, {
      method: "POST",
      headers: {
        Authorization: "Basic " + Buffer.from(`${wpUser}:${wpPass}`).toString("base64"),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        name,
        email,
        phone,
        city,
        role,
        message,
        cvName: safePdfName(cvFile.name),
        cvBase64: Buffer.from(cv.bytes).toString("base64"),
      }),
    });
    if (!res.ok) return json({ error: "No pudimos enviar tu solicitud. Intenta de nuevo en un momento." }, 502);
  } catch {
    return json({ error: "No pudimos enviar tu solicitud. Intenta de nuevo en un momento." }, 502);
  }

  return json({ ok: true }, 200);
};
