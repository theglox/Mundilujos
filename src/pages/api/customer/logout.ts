import type { APIRoute } from "astro";

export const prerender = false;

export const POST: APIRoute = async ({ cookies, redirect }) => {
  cookies.delete("ml_customer", { path: "/" });
  return redirect("/cuenta/login");
};
