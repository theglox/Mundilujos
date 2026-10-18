import type { APIRoute } from "astro";

export const prerender = false;

export const POST: APIRoute = async ({ request, redirect }) => {
  const form = await request.formData();
  const email = form.get("email")?.toString() ?? "";

  const wpUrl = import.meta.env.WP_API_URL;
  if (!wpUrl) {
    return new Response("Configuración incompleta: falta WP_API_URL en .env", { status: 500 });
  }

  try {
    await fetch(`${wpUrl}/wp-json/mundilujos/v1/customer-forgot-password`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
  } catch {
    // La respuesta siempre es genérica — no se revela si el backend falló
    // ni si el correo existe, para no dar pistas a un atacante.
  }

  return redirect("/cuenta/recuperar?ok=1");
};
