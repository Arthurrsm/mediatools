import { proxyMaxMB } from "@/lib/server/proxyLimit";
import { NextResponse } from "next/server";
import { safeFetch, HttpError } from "@/lib/server/ssrf";
import { rateLimit, clientIp } from "@/lib/server/rateLimit";
import { detectPlatform, proxyBlockedHosts, youtubeId } from "@/lib/link/url";
import { getSiteUrl } from "@/config/site";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export interface LinkInfo {
  url: string;
  platform: "youtube" | "vimeo" | "other";
  kind: "video" | "audio" | "hls" | "page" | "unknown";
  downloadable: boolean;
  reason?: string;
  title?: string;
  author?: string;
  thumbnail?: string;
  duration?: number;
  size?: number;
  contentType?: string;
  acceptRanges?: boolean;
  cors?: boolean;
  proxyAllowed?: boolean;
  videoId?: string;
}

const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(req: Request) {
  const rl = rateLimit(`info:${clientIp(req)}`, 30);
  if (!rl.ok) return json({ error: `Muitas consultas. Tente novamente em ${rl.retryAfter} s.` }, 429);
  const input = new URL(req.url).searchParams.get("url") ?? "";
  try {
    const { assertPublicUrl } = await import("@/lib/server/ssrf");
    const url = await assertPublicUrl(input);
    const platform = detectPlatform(url);

    if (platform === "youtube") {
      const id = youtubeId(url);
      const { res } = await safeFetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url.toString())}`);
      if (!res.ok) throw new HttpError(404, "Vídeo do YouTube não encontrado, privado ou com incorporação desativada.");
      const o = await res.json();
      return json({
        url: url.toString(), platform, kind: "video", downloadable: false, videoId: id ?? undefined,
        title: o.title, author: o.author_name, thumbnail: id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : o.thumbnail_url,
        reason: "Os Termos de Serviço do YouTube proíbem baixar conteúdo fora dos recursos oficiais da plataforma (como o modo offline do YouTube Premium ou o download dos seus próprios vídeos no YouTube Studio). Por isso, este site exibe apenas as informações públicas.",
      } satisfies LinkInfo);
    }

    if (platform === "vimeo") {
      const { res } = await safeFetch(`https://vimeo.com/api/oembed.json?url=${encodeURIComponent(url.toString())}`);
      if (!res.ok) throw new HttpError(404, "Vídeo do Vimeo não encontrado ou privado.");
      const o = await res.json();
      return json({
        url: url.toString(), platform, kind: "video", downloadable: false, title: o.title, author: o.author_name, thumbnail: o.thumbnail_url, duration: o.duration,
        reason: "O Vimeo só permite download quando o autor habilita o botão de download na própria página do vídeo. Use esse recurso oficial e depois envie o arquivo para as ferramentas deste site.",
      } satisfies LinkInfo);
    }

    // Outras fontes: inspeciona cabeçalhos com uma requisição de 1 byte
    const { res, finalUrl } = await safeFetch(url.toString(), { method: "GET", headers: { Range: "bytes=0-0", Origin: getSiteUrl() } });
    res.body?.cancel().catch(() => undefined);
    if (res.status >= 400) throw new HttpError(400, `O servidor do link respondeu com erro ${res.status}.`);
    const ct = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    const range = res.headers.get("content-range");
    const size = range?.match(/\/(\d+)$/) ? Number(range.match(/\/(\d+)$/)![1]) : Number(res.headers.get("content-length")) || undefined;
    const acao = res.headers.get("access-control-allow-origin");
    const isHls = /mpegurl/.test(ct) || /\.m3u8$/i.test(finalUrl.pathname);
    const kind: LinkInfo["kind"] = isHls ? "hls" : ct.startsWith("video/") ? "video" : ct.startsWith("audio/") ? "audio"
      : ct === "application/octet-stream" && /\.(mp4|webm|mkv|mov|mp3|m4a|ogg|wav|flac|ts)$/i.test(finalUrl.pathname) ? (/\.(mp3|m4a|ogg|wav|flac)$/i.test(finalUrl.pathname) ? "audio" : "video")
      : ct.startsWith("text/html") ? "page" : "unknown";
    const blocked = proxyBlockedHosts.some((re) => re.test(finalUrl.hostname));
    const maxMB = proxyMaxMB();
    const info: LinkInfo = {
      url: finalUrl.toString(), platform, kind, contentType: ct, size, acceptRanges: res.status === 206 || res.headers.get("accept-ranges") === "bytes",
      cors: acao === "*" || acao === getSiteUrl(),
      downloadable: kind === "video" || kind === "audio" || kind === "hls",
      proxyAllowed: !blocked && maxMB > 0 && (kind === "hls" || ((kind === "video" || kind === "audio") && (!size || size <= maxMB * 1024 * 1024))),
      title: decodeURIComponent(finalUrl.pathname.split("/").pop() || finalUrl.hostname),
    };
    if (kind === "page") info.reason = "Este link é uma página da web, não um arquivo de mídia. Use o link direto do arquivo (terminado em .mp4, .webm, .mp3, .m3u8…) de uma fonte que autorize o download, ou baixe o arquivo pelo recurso oficial do site e envie-o pelas ferramentas de upload.";
    if (kind === "unknown") info.reason = `O link não parece ser um arquivo de mídia (tipo: ${ct || "desconhecido"}).`;
    if (blocked) { info.downloadable = false; info.reason = "Esta plataforma não autoriza download por ferramentas de terceiros."; }
    return json(info);
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    return json({ error: e instanceof HttpError ? e.message : "Erro ao analisar o link." }, status);
  }
}
