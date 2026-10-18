import type { APIRoute } from "astro";

export const prerender = false;

export const GET: APIRoute = async ({ cookies }) => {
  const cookie = cookies.get("ml_admin")?.value;
  const sessionSecret = import.meta.env.ADMIN_SESSION_SECRET;
  const loggedIn = Boolean(sessionSecret && cookie === sessionSecret);

  return new Response(JSON.stringify({ loggedIn }), {
    status: 200,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
};
