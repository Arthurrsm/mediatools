import "server-only";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { checkUrl } from "@/lib/link/url";

/** Proteção contra SSRF: bloqueia IPs privados, reservados, loopback, link-local e metadados de nuvem. */
function isPrivateV4(ip: string): boolean {
  const p = ip.split(".").map(Number);
  const [a, b] = p;
  return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) ||
    a >= 224 || (a === 192 && b === 88 && p[2] === 99);
}

function isPrivateV6(ip: string): boolean {
  const x = ip.toLowerCase();
  if (x === "::" || x === "::1") return true;
  if (x.startsWith("fc") || x.startsWith("fd") || x.startsWith("fe80") || x.startsWith("ff")) return true;
  const mapped = x.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateV4(mapped[1]);
  if (x.startsWith("64:ff9b:") || x.startsWith("2001:db8") || x.startsWith("100::")) return true;
  return false;
}

export function isPrivateIp(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) return isPrivateV4(ip);
  if (v === 6) return isPrivateV6(ip);
  return true;
}

/**
 * SOMENTE PARA TESTES LOCAIS: libera hosts específicos (ex.: 127.0.0.1:8099).
 * Ignorado sempre que o código roda na Vercel.
 */
function testAllowed(url: string): URL | null {
  const allow = process.env.MEDIATOOLS_TEST_ALLOW_HOSTS;
  if (!allow || process.env.VERCEL) return null;
  try {
    const u = new URL(url);
    return allow.split(",").map((h) => h.trim()).includes(u.host) ? u : null;
  } catch { return null; }
}

export async function assertPublicUrl(input: string): Promise<URL> {
  const t = testAllowed(input);
  if (t) return t;
  const c = checkUrl(input);
  if (!c.ok) throw new HttpError(400, c.error);
  const host = c.url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host)) {
    if (isPrivateIp(host)) throw new HttpError(400, "Endereços IP privados ou reservados não são permitidos.");
    return c.url;
  }
  let addrs: { address: string }[];
  try { addrs = await lookup(host, { all: true, verbatim: true }); } catch { throw new HttpError(400, "Não foi possível resolver o domínio do link."); }
  if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) throw new HttpError(400, "O link aponta para um endereço interno e foi bloqueado.");
  return c.url;
}

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/**
 * fetch com redirecionamentos manuais (no máximo 3), validando cada destino.
 * Observação: entre a validação de DNS e a conexão existe uma janela teórica de
 * DNS rebinding; o runtime da Vercel não expõe fixação de IP no fetch. Mitigação:
 * timeout curto, apenas http/https, portas padrão e respostas limitadas.
 */
export async function safeFetch(input: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<{ res: Response; finalUrl: URL }> {
  let url = await assertPublicUrl(input);
  for (let i = 0; i < 4; i++) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), init.timeoutMs ?? 10000);
    let res: Response;
    try {
      res = await fetch(url, { ...init, redirect: "manual", signal: ctrl.signal, headers: { "User-Agent": "MediaToolsBot/1.0 (+metadata)", ...(init.headers ?? {}) } });
    } catch (e) {
      throw new HttpError(502, (e as Error).name === "AbortError" ? "O servidor do link demorou demais para responder." : "Não foi possível acessar o link.");
    } finally { clearTimeout(t); }
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      url = await assertPublicUrl(new URL(res.headers.get("location")!, url).toString());
      continue;
    }
    return { res, finalUrl: url };
  }
  throw new HttpError(508, "Redirecionamentos demais.");
}
