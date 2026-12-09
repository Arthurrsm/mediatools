import { proxyMaxMB } from "@/lib/server/proxyLimit";
import { safeFetch, HttpError } from "@/lib/server/ssrf";
import { rateLimit, clientIp } from "@/lib/server/rateLimit";
import { proxyBlockedHosts } from "@/lib/link/url";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Proxy de mídia para fontes autorizadas que não enviam cabeçalhos CORS.
 * - Sempre por intervalos (Range) de no máximo 4 MB: respeita o limite de 4,5 MB
 *   de resposta das funções da Vercel Hobby e mantém cada execução curta.
 * - Apenas tipos de mídia/playlist; bloqueia plataformas que não autorizam download.
 * - Tamanho total limitado por LINK_PROXY_MAX_MB.
 * Atenção: o tráfego conta na cota gratuita de transferência da Vercel; por isso
 * o cliente só usa este proxy quando o download direto (CORS) falha.
 */
const CHUNK = 4 * 1024 * 1024;
const allowedType = /^(video\/|audio\/|application\/(vnd\.apple\.mpegurl|x-mpegurl|octet-stream|mp4|dash\+xml)|audio\/mpegurl|binary\/octet-stream)/i;

function err(status: number, message: string) {
  return new Response(JSON.stringify({ error: message }), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
}

export async function GET(req: Request) {
  const rl = rateLimit(`proxy:${clientIp(req)}`, 240);
  if (!rl.ok) return err(429, `Muitas requisições. Aguarde ${rl.retryAfter} s.`);
  // Só aceita chamadas do próprio site
  const fetchSite = req.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin") return err(403, "Origem não permitida.");

  const target = new URL(req.url).searchParams.get("url") ?? "";
  const maxBytes = proxyMaxMB() * 1024 * 1024;
  if (maxBytes === 0) return err(403, "O proxy de links está desativado neste servidor.");
  let start = 0, end = CHUNK - 1;
  const m = req.headers.get("range")?.match(/bytes=(\d+)-(\d*)/);
  if (m) { start = Number(m[1]); end = m[2] ? Number(m[2]) : start + CHUNK - 1; }
  if (end - start + 1 > CHUNK) end = start + CHUNK - 1;
  if (start >= maxBytes) return err(413, "Limite de tamanho do proxy atingido.");

  try {
    const { res, finalUrl } = await safeFetch(target, { headers: { Range: `bytes=${start}-${end}` }, timeoutMs: 20000 });
    if (proxyBlockedHosts.some((re) => re.test(finalUrl.hostname))) { res.body?.cancel(); return err(403, "Plataforma não autorizada."); }
    const ct = res.headers.get("content-type") ?? "application/octet-stream";
    const isPlaylist = /mpegurl/i.test(ct) || /\.m3u8$/i.test(finalUrl.pathname);
    const isSegment = /\.(ts|m4s|aac|mp4|m4a|m4v|vtt)$/i.test(finalUrl.pathname);
    if (!allowedType.test(ct) && !isPlaylist && !isSegment) { res.body?.cancel(); return err(415, "O link não é um arquivo de mídia."); }
    if (res.status >= 400) { res.body?.cancel(); return err(502, `A origem respondeu com erro ${res.status}.`); }
    const totalMatch = res.headers.get("content-range")?.match(/\/(\d+)$/);
    const total = totalMatch ? Number(totalMatch[1]) : res.status === 200 ? Number(res.headers.get("content-length")) || undefined : undefined;
    if (total && total > maxBytes && !isPlaylist) { res.body?.cancel(); return err(413, `Arquivo maior que o limite do proxy (${Math.round(maxBytes / 1048576)} MB).`); }

    // Origem sem suporte a Range (200): repassa no máximo CHUNK bytes
    let body: ReadableStream<Uint8Array> | null = res.body;
    if (res.status === 200 && body && total && total > CHUNK) {
      return err(416, "A origem não suporta download por partes e o arquivo é grande demais para o proxy.");
    }
    if (res.status === 200 && body) {
      let sent = 0;
      const reader = body.getReader();
      body = new ReadableStream({
        async pull(ctrl) {
          const { done, value } = await reader.read();
          if (done || sent >= CHUNK) { ctrl.close(); reader.cancel().catch(() => undefined); return; }
          sent += value.byteLength;
          ctrl.enqueue(value);
        },
        cancel() { reader.cancel().catch(() => undefined); },
      });
    }
    const headers = new Headers({ "Content-Type": ct, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
    if (res.headers.get("content-range")) headers.set("Content-Range", res.headers.get("content-range")!);
    if (res.headers.get("content-length")) headers.set("Content-Length", res.headers.get("content-length")!);
    headers.set("X-Final-Url", finalUrl.toString());
    return new Response(body, { status: res.status, headers });
  } catch (e) {
    return err(e instanceof HttpError ? e.status : 500, e instanceof HttpError ? e.message : "Falha no proxy.");
  }
}
