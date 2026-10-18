import type { APIRoute } from "astro";

export const prerender = false;

export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  const form = await request.formData();
  const email = form.get("email")?.toString() ?? "";
  const password = form.get("password")?.toString() ?? "";

  const wpUrl = import.meta.env.WP_API_URL;
  if (!wpUrl) {
    return new Response("Configuración incompleta: falta WP_API_URL en .env", { status: 500 });
  }

  let token: string;
  try {
    // El login lo resuelve el plugin "JWT Authentication for WP REST API" —
    // wp_authenticate() por debajo, emite un JWT HS256 estándar firmado con
    // JWT_AUTH_SECRET_KEY (definido en wp-config.php).
    const res = await fetch(`${wpUrl}/wp-json/jwt-auth/v1/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: email, password }),
    });
    const result = await res.json();
    // Solo credenciales correctas emiten sesión — un backend caído o una
    // contraseña incorrecta nunca deben dejar entrar a nadie.
    if (!res.ok || !result.token) {
      return redirect("/cuenta/login?error=1");
    }
    token = result.token;
  } catch {
    return redirect("/cuenta/login?error=offline");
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
