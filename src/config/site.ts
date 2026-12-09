/**
 * Configuração central do site. Para renomear o projeto, altere apenas `name`
 * (e, se quiser, `shortName`/`tagline`). Todas as páginas, metadados, Open
 * Graph e o manifesto usam estes valores.
 */
export const siteConfig = {
  name: "MediaTools",
  shortName: "MediaTools",
  tagline: "Ferramentas multimídia gratuitas, direto no seu navegador",
  description:
    "Converta, comprima, corte, junte e analise vídeos, áudios, imagens e legendas. O processamento acontece no seu próprio dispositivo: seus arquivos não são enviados a servidores.",
  brand: "SwiftMC",
  locale: "pt_BR",
  lang: "pt-BR",
  keywords: [
    "conversor de vídeo",
    "compressor de vídeo",
    "cortar vídeo",
    "vídeo para gif",
    "conversor de áudio",
    "legendas",
    "conversor de imagens",
    "ffmpeg online",
  ],
};

export function getSiteUrl(): string {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL;
  if (explicit) return explicit.replace(/\/$/, "");
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
  if (vercel) return `https://${vercel}`;
  return "http://localhost:3000";
}
