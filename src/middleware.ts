import { defineMiddleware } from "astro:middleware";

export const onRequest = defineMiddleware(async (context, next) => {
  const { pathname } = new URL(context.request.url);

  if (!pathname.startsWith("/admin")) return next();
  if (pathname === "/admin/login") return next();

  const cookie = context.cookies.get("ml_admin")?.value;
  const secret = import.meta.env.ADMIN_SESSION_SECRET;

  if (!secret || cookie !== secret) {
    return context.redirect("/admin/login");
  }

  return next();
});
