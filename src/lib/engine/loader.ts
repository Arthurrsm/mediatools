/**
 * Carregamento do FFmpeg.wasm.
 *
 * - A classe FFmpeg e seu worker são servidos de /vendor/ffmpeg (copiados do
 *   pacote @ffmpeg/ffmpeg no postinstall), sem passar pelo bundler.
 * - O núcleo (~31 MB) vem da CDN gratuita jsDelivr; se ela falhar, usa a cópia
 *   local em /vendor/ffmpeg-core. Configurável via NEXT_PUBLIC_FFMPEG_CORE_SOURCE.
 * - Usa o núcleo single-thread: não exige SharedArrayBuffer nem cabeçalhos
 *   COOP/COEP, o que mantém compatibilidade com Safari e celulares.
 */
import type { FFmpeg } from "@ffmpeg/ffmpeg";
import { ffmpegCoreVersion } from "@/config/limits";
import { AppError } from "@/lib/errors";

type FFmpegModule = typeof import("@ffmpeg/ffmpeg");

// import() em tempo de execução, invisível ao bundler
const runtimeImport = (url: string): Promise<unknown> =>
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  (new Function("u", "return import(u)") as (u: string) => Promise<unknown>)(url);

export interface LoadProgress {
  stage: "download" | "init";
  loaded: number;
  total: number;
}

const CDN_BASE = `https://cdn.jsdelivr.net/npm/@ffmpeg/core@${ffmpegCoreVersion}/dist/esm`;

function localBase() {
  return `${location.origin}/vendor/ffmpeg-core`;
}

async function reachable(url: string, ms = 8000): Promise<boolean> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctrl.signal, cache: "force-cache" });
    return r.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(t);
  }
}

/** Baixa o .wasm com progresso e devolve um blob: URL (aproveita o cache HTTP). */
async function fetchWithProgress(url: string, onProgress?: (p: LoadProgress) => void): Promise<string> {
  const res = await fetch(url, { cache: "force-cache" });
  if (!res.ok || !res.body) throw new AppError(`Falha ao baixar o motor de processamento (${res.status}).`, "load_failed");
  const total = Number(res.headers.get("content-length")) || 32_000_000;
  const reader = res.body.getReader();
  const chunks: BlobPart[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value as BlobPart);
    loaded += value.byteLength;
    onProgress?.({ stage: "download", loaded, total: Math.max(total, loaded) });
  }
  return URL.createObjectURL(new Blob(chunks, { type: "application/wasm" }));
}

let modPromise: Promise<FFmpegModule> | null = null;
let wasmBlobUrl: string | null = null;
let coreBase: string | null = null;

export async function createFFmpeg(onProgress?: (p: LoadProgress) => void): Promise<FFmpeg> {
  modPromise ??= runtimeImport(`${location.origin}/vendor/ffmpeg/index.js`) as Promise<FFmpegModule>;
  const { FFmpeg } = await modPromise;

  if (!coreBase) {
    const pref = process.env.NEXT_PUBLIC_FFMPEG_CORE_SOURCE || "cdn";
    coreBase = pref === "local" ? localBase() : (await reachable(`${CDN_BASE}/ffmpeg-core.js`)) ? CDN_BASE : localBase();
  }
  if (!wasmBlobUrl) {
    try {
      wasmBlobUrl = await fetchWithProgress(`${coreBase}/ffmpeg-core.wasm`, onProgress);
    } catch (e) {
      if (coreBase !== localBase()) {
        coreBase = localBase();
        wasmBlobUrl = await fetchWithProgress(`${coreBase}/ffmpeg-core.wasm`, onProgress);
      } else throw e;
    }
  }
  onProgress?.({ stage: "init", loaded: 1, total: 1 });
  const ff = new FFmpeg();
  try {
    await ff.load({ coreURL: `${coreBase}/ffmpeg-core.js`, wasmURL: wasmBlobUrl });
  } catch (e) {
    ff.terminate();
    throw new AppError(
      "Não foi possível iniciar o motor de processamento. Seu navegador precisa suportar WebAssembly e Web Workers (Chrome, Edge, Firefox ou Safari atualizados).",
      "load_failed",
      String(e),
    );
  }
  return ff;
}
