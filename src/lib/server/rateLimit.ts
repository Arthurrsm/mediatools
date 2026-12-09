import "server-only";

/**
 * Limite de requisições em memória (por instância da função). Não usa banco de
 * dados nem serviço pago; protege contra abuso básico. Em escala, cada instância
 * mantém sua própria contagem.
 */
const buckets = new Map<string, { count: number; reset: number }>();

export function rateLimit(key: string, limit = Number(process.env.API_RATE_LIMIT_PER_MINUTE) || 60, windowMs = 60_000): { ok: boolean; retryAfter: number } {
  const now = Date.now();
  if (buckets.size > 5000) for (const [k, v] of buckets) if (v.reset < now) buckets.delete(k);
  const b = buckets.get(key);
  if (!b || b.reset < now) { buckets.set(key, { count: 1, reset: now + windowMs }); return { ok: true, retryAfter: 0 }; }
  b.count++;
  return { ok: b.count <= limit, retryAfter: Math.ceil((b.reset - now) / 1000) };
}

export function clientIp(req: Request): string {
  return req.headers.get("x-real-ip") || req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "anon";
}
