import type { APIRoute } from "astro";
import { ADMIN_COOKIE, ADMIN_SESSION_SECONDS, createAdminToken, safeEqual } from "@/lib/admin-session";
import { rateLimited } from "@/lib/rate-limit";

export const prerender = false;

export const POST: APIRoute = async ({ request, cookies, redirect, clientAddress }) => {
  let ip = "unknown";
  try {
    ip = clientAddress;
  } catch {
    // clientAddress no está disponible en todos los entornos.
  }
  // Frena la fuerza bruta de la contraseña: 6 intentos cada 10 minutos por origen.
  if (rateLimited(`admin-login:${ip}`, 6)) {
    return redirect("/admin/login?error=rate");
  }

  const form = await request.formData();
  const password = form.get("password")?.toString() ?? "";

  const adminPassword = import.meta.env.ADMIN_PASSWORD as string | undefined;
  const token = createAdminToken();

  if (!adminPassword || !token) {
    return new Response("Configuración incompleta: faltan ADMIN_PASSWORD o ADMIN_SESSION_SECRET en .env", {
      status: 500,
    });
  }

  if (!safeEqual(password, adminPassword)) {
    return redirect("/admin/login?error=1");
  }

  cookies.set(ADMIN_COOKIE, token, {
    httpOnly: true,
    secure: import.meta.env.PROD,
    sameSite: "lax",
    maxAge: ADMIN_SESSION_SECONDS,
    path: "/",
  });

  // Cookie-pista (no sensible, legible por JS) solo para mostrar el acceso al panel en la
  // navbar; /admin sigue exigiendo la cookie de sesión httpOnly real.
  cookies.set("ml_admin_hint", "1", {
    secure: import.meta.env.PROD,
    sameSite: "lax",
    maxAge: ADMIN_SESSION_SECONDS,
    path: "/",
  });

  return redirect("/admin");
};
