import type { APIRoute } from "astro";

export const prerender = false;

export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  const form = await request.formData();
  const password = form.get("password")?.toString() ?? "";

  const adminPassword = import.meta.env.ADMIN_PASSWORD;
  const sessionSecret = import.meta.env.ADMIN_SESSION_SECRET;

  if (!adminPassword || !sessionSecret) {
    return new Response("Configuración incompleta: faltan ADMIN_PASSWORD o ADMIN_SESSION_SECRET en .env", {
      status: 500,
    });
  }

  if (password !== adminPassword) {
    return redirect("/admin/login?error=1");
  }

  cookies.set("ml_admin", sessionSecret, {
    httpOnly: true,
    secure: import.meta.env.PROD,
    sameSite: "lax",
    maxAge: 60 * 60 * 24 * 7,
    path: "/",
  });

  return redirect("/admin");
};
