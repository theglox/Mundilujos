import type { APIRoute } from "astro";

export const prerender = false;

export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  const token = cookies.get("ml_customer")?.value;
  if (!token) {
    return redirect("/cuenta/login");
  }

  const wpUrl = import.meta.env.WP_API_URL;
  if (!wpUrl) {
    return new Response("Configuración incompleta: falta WP_API_URL en .env", { status: 500 });
  }

  const form = await request.formData();
  const name = form.get("name")?.toString() ?? "";
  const newPassword = form.get("newPassword")?.toString() ?? "";
  const confirmPassword = form.get("confirmPassword")?.toString() ?? "";

  if (newPassword && newPassword !== confirmPassword) {
    return redirect("/cuenta/perfil?error=" + encodeURIComponent("Las contraseñas nuevas no coinciden."));
  }
  if (newPassword && newPassword.length < 6) {
    return redirect("/cuenta/perfil?error=" + encodeURIComponent("La nueva contraseña debe tener al menos 6 caracteres."));
  }

  const payload = {
    name,
    newPassword,
    billing: {
      first_name: form.get("billing_first_name")?.toString() ?? "",
      last_name: form.get("billing_last_name")?.toString() ?? "",
      phone: form.get("billing_phone")?.toString() ?? "",
      document: form.get("billing_document")?.toString() ?? "",
      address_1: form.get("billing_address_1")?.toString() ?? "",
      city: form.get("billing_city")?.toString() ?? "",
      state: form.get("billing_state")?.toString() ?? "",
      postcode: form.get("billing_postcode")?.toString() ?? "",
    },
    shipping: {
      first_name: form.get("shipping_first_name")?.toString() ?? "",
      last_name: form.get("shipping_last_name")?.toString() ?? "",
      address_1: form.get("shipping_address_1")?.toString() ?? "",
      city: form.get("shipping_city")?.toString() ?? "",
      state: form.get("shipping_state")?.toString() ?? "",
      postcode: form.get("shipping_postcode")?.toString() ?? "",
    },
  };

  try {
    const res = await fetch(`${wpUrl}/wp-json/mundilujos/v1/customer-profile`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.status === 401) {
      return redirect("/cuenta/login");
    }
    if (!res.ok) {
      const result = await res.json().catch(() => ({}));
      return redirect("/cuenta/perfil?error=" + encodeURIComponent(result.error ?? "No se pudo actualizar el perfil"));
    }
  } catch {
    return redirect("/cuenta/perfil?error=" + encodeURIComponent("No se pudo conectar con el servidor"));
  }

  return redirect("/cuenta/perfil?ok=1");
};
