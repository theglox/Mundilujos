/**
 * Límite de intentos en memoria (mejor esfuerzo: en serverless es por instancia, así que frena
 * ráfagas desde un mismo origen pero no es una barrera absoluta; para eso usar el WAF del hosting).
 */
const attempts = new Map<string, number[]>();

export function rateLimited(key: string, max = 15, windowMs = 10 * 60 * 1000): boolean {
  const now = Date.now();
  const recent = (attempts.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= max) {
    attempts.set(key, recent);
    return true;
  }
  recent.push(now);
  attempts.set(key, recent);
  return false;
}
