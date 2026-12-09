/** Validação de URLs (compartilhada entre cliente e servidor). */
export type UrlCheck = { ok: true; url: URL } | { ok: false; error: string };

/**
 * Validação sintática (usada no navegador): formato, protocolo e credenciais.
 * As regras de rede (portas, hosts internos, IPs privados, DNS) ficam no servidor,
 * em checkUrl/assertPublicUrl, que é a única autoridade sobre o que pode ser acessado.
 */
export function checkUrlSyntax(input: string): UrlCheck {
  const raw = input.trim();
  if (!raw) return { ok: false, error: "Informe um link." };
  if (raw.length > 2048) return { ok: false, error: "Link muito longo." };
  let url: URL;
  try { url = new URL(raw); } catch { return { ok: false, error: "Link inválido. Ele deve começar com http:// ou https://." }; }
  if (url.protocol !== "https:" && url.protocol !== "http:") return { ok: false, error: "Somente links http:// ou https:// são aceitos." };
  if (url.username || url.password) return { ok: false, error: "Links com usuário/senha não são aceitos." };
  return { ok: true, url };
}

/** Validação completa (servidor): sintaxe + portas padrão + hosts locais/internos. */
export function checkUrl(input: string): UrlCheck {
  const syntax = checkUrlSyntax(input);
  if (!syntax.ok) return syntax;
  const raw = input.trim();
  if (!raw) return { ok: false, error: "Informe um link." };
  if (raw.length > 2048) return { ok: false, error: "Link muito longo." };
  let url: URL;
  try { url = new URL(raw); } catch { return { ok: false, error: "Link inválido. Ele deve começar com http:// ou https://." }; }
  if (url.protocol !== "https:" && url.protocol !== "http:") return { ok: false, error: "Somente links http:// ou https:// são aceitos." };
  if (url.username || url.password) return { ok: false, error: "Links com usuário/senha não são aceitos." };
  if (url.port && url.port !== "80" && url.port !== "443") return { ok: false, error: "Portas não padrão não são aceitas." };
  const host = url.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || !host.includes(".")) {
    return { ok: false, error: "Endereços locais ou internos não são permitidos." };
  }
  return { ok: true, url };
}

export type Platform = "youtube" | "vimeo" | "other";

export function detectPlatform(url: URL): Platform {
  const h = url.hostname.replace(/^www\.|^m\.|^music\./, "");
  if (h === "youtube.com" || h === "youtu.be" || h === "youtube-nocookie.com" || h.endsWith(".youtube.com")) return "youtube";
  if (h === "vimeo.com" || h === "player.vimeo.com") return "vimeo";
  return "other";
}

export function youtubeId(url: URL): string | null {
  const h = url.hostname.replace(/^www\.|^m\.|^music\./, "");
  if (h === "youtu.be") return url.pathname.slice(1).split("/")[0] || null;
  const v = url.searchParams.get("v");
  if (v) return v;
  const m = url.pathname.match(/^\/(?:shorts|embed|live|v)\/([\w-]{6,})/);
  return m ? m[1] : null;
}

/** Domínios que nunca passam pelo proxy (termos de serviço / streaming protegido). */
export const proxyBlockedHosts = [/(^|\.)youtube\.com$/, /(^|\.)youtu\.be$/, /(^|\.)googlevideo\.com$/, /(^|\.)vimeo\.com$/, /(^|\.)vimeocdn\.com$/,
  /(^|\.)netflix\.com$/, /(^|\.)nflxvideo\.net$/, /(^|\.)primevideo\.com$/, /(^|\.)disneyplus\.com$/, /(^|\.)tiktok\.com$/, /(^|\.)instagram\.com$/,
  /(^|\.)facebook\.com$/, /(^|\.)fbcdn\.net$/, /(^|\.)twitch\.tv$/, /(^|\.)spotify\.com$/];
