// Gera a versão estática do MediaTools usada pelo app para Windows (pasta servidor/mt).
// Uso: node scripts/build-mediatools.mjs [caminho do repositório mediatools] (padrão: a pasta acima de desktop/)
// O repositório não é alterado: tudo é feito numa cópia temporária, onde:
//  - o Next.js passa a exportar HTML estático (output: "export");
//  - as rotas de servidor (/api/link/*, /og) são removidas: o servidor local responde /api/link/*;
//  - as ferramentas "Vídeo por link" e "Recortar por link" ganham o yt-dlp (overlay/LocalYtdlp.tsx).
import { cpSync, rmSync, readFileSync, writeFileSync, existsSync, mkdtempSync, unlinkSync, rmdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const app = resolve(here, "..");
const repo = resolve(process.argv[2] || join(app, ".."));
if (!existsSync(join(repo, "package.json")) || !existsSync(join(repo, "node_modules"))) {
  console.error(`Repositório do MediaTools (com node_modules) não encontrado em ${repo}`);
  process.exit(1);
}

// A cópia fica ao lado do repositório: o Turbopack só compila arquivos dentro da raiz informada
// (turbopack.root), e a raiz comum aos dois é a pasta que contém o repositório.
const work = join(mkdtempSync(join(dirname(repo), ".mt-export-")), "mediatools");
console.log("Copiando para", work);
cpSync(repo, work, {
  recursive: true,
  filter: (src) => !/[\\/](\.git|\.next|out|desktop|tests[\\/]output|\.vercel)$/.test(src) && !src.includes(`${repo}${process.platform === "win32" ? "\\" : "/"}node_modules`),
});
// node_modules por link simbólico (rápido e sem copiar centenas de MB)
execFileSync(process.platform === "win32" ? "cmd" : "ln", process.platform === "win32" ? ["/c", "mklink", "/J", join(work, "node_modules"), join(repo, "node_modules")] : ["-s", join(repo, "node_modules"), join(work, "node_modules")]);

try {
const edit = (rel, fn) => {
  const p = join(work, rel);
  const before = readFileSync(p, "utf8").replace(/\r\n/g, "\n"); // no Windows o Git pode trazer CRLF
  const after = fn(before);
  if (after === before) throw new Error(`Nada mudou em ${rel}: o código do MediaTools mudou e o script precisa ser revisto.`);
  writeFileSync(p, after);
};

writeFileSync(join(work, "next.config.ts"), `import type { NextConfig } from "next";
const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  reactStrictMode: true,
  images: { unoptimized: true },
  typescript: { ignoreBuildErrors: true }, // o repositório já é verificado à parte
  turbopack: { root: ${JSON.stringify(dirname(repo))} },
};
export default nextConfig;
`);
// Rotas de servidor e arquivos só úteis para buscadores não existem no site estático
for (const dir of ["src/app/api", "src/app/og", "src/app/robots.ts", "src/app/sitemap.ts"]) rmSync(join(work, dir), { recursive: true, force: true });

// yt-dlp dentro das próprias ferramentas "Vídeo por link" e "Recortar por link" (só na versão local):
// o servidor local responde kind "ytdlp" para páginas de vídeo e o componente LocalYtdlp cuida do resto.
cpSync(join(app, "overlay", "LocalYtdlp.tsx"), join(work, "src", "tools", "link", "LocalYtdlp.tsx"));
cpSync(join(app, "overlay", "LocalCookies.tsx"), join(work, "src", "tools", "link", "LocalCookies.tsx"));
cpSync(join(app, "overlay", "LocalYtdlpUpdate.tsx"), join(work, "src", "tools", "link", "LocalYtdlpUpdate.tsx"));
edit("src/tools/link/LinkTool.tsx", (s) => {
  const out = s
    .replace('import type { LinkInfo } from "@/app/api/link/info/route";', 'import type { LinkInfo } from "@/app/api/link/info/route";\nimport LocalYtdlp, { type YtdlpInfo } from "./LocalYtdlp";\nimport LocalCookies, { needsCookies } from "./LocalCookies";\nimport LocalYtdlpUpdate from "./LocalYtdlpUpdate";')
    // Bloqueio por falta de login (ex.: anti-robô do YouTube) ao analisar o link: oferece adicionar os cookies
    // Aviso de atualização do yt-dlp (a cada abertura do aplicativo), no topo da ferramenta
    .replace('<Section title="1. Link">', '<Section title="1. Link">\n        <LocalYtdlpUpdate />')
    .replace('{error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}', '{error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}\n        {error && needsCookies(error) && <LocalCookies onSaved={analyze} />}')
    .replace("{info && (\n        <Section title=\"2. Informações\">", "{info && (info.kind as string) === \"ytdlp\" && <LocalYtdlp key={info.url} info={info as unknown as YtdlpInfo} variant={variant} />}\n      {info && (info.kind as string) !== \"ytdlp\" && (\n        <Section title=\"2. Informações\">")
    .replaceAll("{info?.downloadable && !encrypted && (", "{info?.downloadable && (info.kind as string) !== \"ytdlp\" && !encrypted && (")
    .replace("link do YouTube/Vimeo (somente informações)", "link do YouTube, Vimeo, TikTok, Instagram…");
  if ((out.match(/!== "ytdlp"/g) || []).length !== 3 || !out.includes("<LocalYtdlp ") || !out.includes("<LocalCookies ") || !out.includes("<LocalYtdlpUpdate />")) throw new Error("LinkTool.tsx mudou: revise o script.");
  return out;
});
const linkText = {
  "link-processor": ["Cole o link de um vídeo do YouTube, Vimeo, TikTok, Instagram e outros sites (ou de um arquivo direto/playlist HLS), escolha qualidade e formato e baixe inteiro ou só um trecho.",
    "Versão local: páginas de vídeo são baixadas pelo yt-dlp e pelo FFmpeg do seu computador, em até 4K, sem limite de tamanho. O yt-dlp se atualiza sozinho toda vez que o aplicativo abre."],
  "link-cutter": ["Cole o link de um vídeo (YouTube, Vimeo, TikTok, Instagram… ou arquivo direto), marque o início e o fim e baixe só esse trecho em MP4, MKV, WebM, MP3 ou M4A.",
    "Versão local: o yt-dlp baixa só o trecho escolhido e o FFmpeg corta no frame exato."],
};
edit("src/lib/tools/catalog.ts", (s) => {
  for (const [id, [desc, lim]] of Object.entries(linkText)) {
    s = s.replace(new RegExp(`(id: "${id}"[\\s\\S]*?description: )"[^"]*"`), (_, a) => `${a}${JSON.stringify(desc)}`)
         .replace(new RegExp(`(id: "${id}"[\\s\\S]*?limitation: )"[^"]*"`), (_, a) => `${a}${JSON.stringify(lim)}`)
         .replace(new RegExp(`(id: "${id}"[\\s\\S]*?viability: )"[^"]*"`), (_, a) => `${a}"full"`)
         .replace(new RegExp(`(id: "${id}"[\\s\\S]*?engine: )[^,]*,`), (_, a) => `${a}"yt-dlp + FFmpeg no seu computador",`);
  }
  return s;
});

console.log("Gerando o site estático (next build)…");
execFileSync(process.execPath, [join(work, "node_modules", "next", "dist", "bin", "next"), "build"], { cwd: work, stdio: "inherit", env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1", NEXT_PUBLIC_FFMPEG_CORE_SOURCE: "local" /* motor FFmpeg da pasta mt/vendor: funciona sem internet */ } });

const dest = join(app, "servidor", "mt");
rmSync(dest, { recursive: true, force: true });
cpSync(join(work, "out"), dest, { recursive: true });
console.log("Pronto:", dest);
} finally {
  // Remove o link/junction antes de apagar a cópia: assim nada do node_modules original é tocado
  try { unlinkSync(join(work, "node_modules")); } catch {}
  try { rmdirSync(join(work, "node_modules")); } catch {}
  if (existsSync(join(work, "node_modules"))) throw new Error("Não consegui remover o link do node_modules; apague a pasta temporária manualmente: " + dirname(work));
  rmSync(dirname(work), { recursive: true, force: true });
}
