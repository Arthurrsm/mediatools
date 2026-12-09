import "server-only";

/** Tamanho máximo (MB) servido pelo proxy de links. 0 desativa o proxy; vazio ou inválido = 200. */
export function proxyMaxMB(): number {
  const raw = process.env.LINK_PROXY_MAX_MB?.trim();
  const n = raw ? Number(raw) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : 200;
}
