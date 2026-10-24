import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/**
 * Sesión del panel /admin. La cookie ya NO es la clave secreta: es un token firmado
 * (HMAC-SHA256 con ADMIN_SESSION_SECRET) que lleva su fecha de vencimiento, así que una cookie
 * robada caduca sola y cambiar ADMIN_SESSION_SECRET invalida todas las sesiones.
 */
export const ADMIN_COOKIE = "ml_admin";
export const ADMIN_SESSION_SECONDS = 60 * 60 * 8; // 8 horas

const sign = (payload: string, key: string) => createHmac("sha256", key).update(payload).digest("hex");

/** Comparación en tiempo constante (hashea ambos lados para no depender de la longitud). */
export function safeEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

export function createAdminToken(): string | null {
  const key = import.meta.env.ADMIN_SESSION_SECRET as string | undefined;
  if (!key) return null;
  const payload = `v1.${Math.floor(Date.now() / 1000) + ADMIN_SESSION_SECONDS}`;
  return `${payload}.${sign(payload, key)}`;
}

export function verifyAdminToken(token: string | undefined): boolean {
  const key = import.meta.env.ADMIN_SESSION_SECRET as string | undefined;
  if (!key || !token) return false;

  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return false;

  const payload = `${parts[0]}.${parts[1]}`;
  if (!safeEqual(parts[2], sign(payload, key))) return false;

  const expires = Number(parts[1]);
  return Number.isFinite(expires) && expires > Math.floor(Date.now() / 1000);
}
