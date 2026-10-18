import type { APIRoute } from "astro";

export const prerender = false;

export const POST: APIRoute = async ({ request, redirect }) => {
  const form = await request.formData();
  const key = form.get("key")?.toString() ?? "";
  const login = form.get("login")?.toString() ?? "";
  const newPassword = form.get("newPassword")?.toString() ?? "";
  const confirmPassword = form.get("confirmPassword")?.toString() ?? "";

  const qs = `key=${encodeURIComponent(key)}&login=${encodeURIComponent(login)}`;

  if (newPassword !== confirmPassword) {
    return redirect(`/cuenta/restablecer?${qs}&error=${encodeURIComponent("Las contraseñas no coinciden.")}`);
  }
  if (newPassword.length < 6) {
    return redirect(`/cuenta/restablecer?${qs}&error=${encodeURIComponent("La contraseña debe tener al menos 6 caracteres.")}`);
  }

  const wpUrl = import.meta.env.WP_API_URL;
  if (!wpUrl) {
    return new Response("Configuración incompleta: falta WP_API_URL en .env", { status: 500 });
  }

  try {
    const res = await fetch(`${wpUrl}/wp-json/mundilujos/v1/customer-reset-password`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key, login, newPassword }),
    });
    if (!res.ok) {
      const result = await res.json().catch(() => ({}));
      return redirect(`/cuenta/restablecer?${qs}&error=${encodeURIComponent(result.error ?? "No se pudo restablecer la contraseña.")}`);
    }
  } catch {
    return redirect(`/cuenta/restablecer?${qs}&error=${encodeURIComponent("No se pudo conectar con el servidor.")}`);
  }

  return redirect("/cuenta/login?reset=1");
};
