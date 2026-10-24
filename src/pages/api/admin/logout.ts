import type { APIRoute } from "astro";

export const prerender = false;

export const POST: APIRoute = async ({ cookies, redirect }) => {
  cookies.delete("ml_admin", { path: "/" });
  cookies.delete("ml_admin_hint", { path: "/" });
  return redirect("/admin/login");
};
