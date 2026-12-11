// Baixa o yt-dlp e o FFmpeg (Windows x64) para servidor/bin, direto das fontes oficiais no GitHub.
// Os binários não ficam no repositório: rode isto antes de gerar o pacote (npm run binarios).
import { mkdirSync, writeFileSync, readdirSync, copyFileSync, rmSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const bin = join(dirname(fileURLToPath(import.meta.url)), "..", "servidor", "bin");
const YTDLP = "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe";
// FFmpeg "shared": ffmpeg.exe e ffprobe.exe dividem as DLLs (metade do tamanho da versão estática)
const FFMPEG = "https://github.com/yt-dlp/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl-shared.zip";

async function get(url) {
  console.log("Baixando", url);
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ao baixar ${url}`);
  return Buffer.from(await r.arrayBuffer());
}

mkdirSync(bin, { recursive: true });
writeFileSync(join(bin, "yt-dlp.exe"), await get(YTDLP));

const tmp = mkdtempSync(join(tmpdir(), "mt-ffmpeg-"));
try {
  const zip = join(tmp, "ffmpeg.zip");
  writeFileSync(zip, await get(FFMPEG));
  // O tar do Windows 10/11 (bsdtar) também extrai .zip
  if (process.platform === "win32") execFileSync("tar", ["-xf", zip, "-C", tmp], { stdio: "inherit" });
  else execFileSync("unzip", ["-q", "-o", zip, "-d", tmp], { stdio: "inherit" });
  const dir = readdirSync(tmp).find((d) => d.startsWith("ffmpeg-"));
  if (!dir) throw new Error("O zip do FFmpeg não tem a pasta esperada.");
  const src = join(tmp, dir, "bin");
  for (const f of readdirSync(src)) if (f === "ffmpeg.exe" || f === "ffprobe.exe" || f.endsWith(".dll")) copyFileSync(join(src, f), join(bin, f));
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
console.log("Pronto:", readdirSync(bin).join(", "));
