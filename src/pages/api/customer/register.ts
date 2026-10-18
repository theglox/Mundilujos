import type { APIRoute } from "astro";

export const prerender = false;

export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  const form = await request.formData();
  const name = form.get("name")?.toString() ?? "";
  const email = form.get("email")?.toString() ?? "";
  const password = form.get("password")?.toString() ?? "";

  const wpUrl = import.meta.env.WP_API_URL;
  if (!wpUrl) {
    return new Response("Configuración incompleta: falta WP_API_URL en .env", { status: 500 });
  }

  let token: string | undefined;
  try {
    // El endpoint devuelve el token de sesión (JWT) directamente en la misma
    // respuesta del registro — evita una segunda llamada completa a WordPress
    // solo para hacer login justo después de crear la cuenta.
    const res = await fetch(`${wpUrl}/wp-json/mundilujos/v1/customer-register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, email, password }),
    });
    const result = await res.json();
    if (!res.ok) {
      return redirect("/cuenta/registro?error=" + encodeURIComponent(result.error ?? "No se pudo crear la cuenta"));
    }
    token = result.token;
  } catch {
    return redirect("/cuenta/registro?error=" + encodeURIComponent("No se pudo conectar con el servidor"));
  }

  if (!token) {
    return redirect("/cuenta/login");
  }

  cookies.set("ml_customer", token, {
    httpOnly: true,
    secure: import.meta.env.PROD,
    sameSite: "lax",
    maxAge: 60 * 60 * 24 * 30,
    path: "/",
  });

  return redirect("/cuenta");
};
