import { defineMiddleware } from "astro:middleware";
import { ADMIN_COOKIE, verifyAdminToken } from "@/lib/admin-session";

export const onRequest = defineMiddleware(async (context, next) => {
  const { pathname } = new URL(context.request.url);

  if (!pathname.startsWith("/admin")) return next();
  if (pathname === "/admin/login") return next();

  if (!verifyAdminToken(context.cookies.get(ADMIN_COOKIE)?.value)) {
    return context.redirect("/admin/login");
  }

  return next();
});
