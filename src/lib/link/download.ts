/** Download de mídia autorizada: direto (CORS) e, se necessário, via proxy por partes. */
import { AppError, CancelledError } from "@/lib/errors";

export type Progress = (loaded: number, total?: number) => void;

async function readAll(res: Response, onProgress?: Progress, signal?: AbortSignal, base = 0, total?: number): Promise<Uint8Array[]> {
  if (!res.body) return [new Uint8Array(await res.arrayBuffer())];
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    if (signal?.aborted) { reader.cancel(); throw new CancelledError(); }
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    onProgress?.(base + loaded, total);
  }
  return chunks;
}

export async function fetchDirect(url: string, onProgress?: Progress, signal?: AbortSignal): Promise<Blob> {
  const res = await fetch(url, { mode: "cors", signal, credentials: "omit", referrerPolicy: "no-referrer" });
  if (!res.ok) throw new AppError(`O servidor respondeu com erro ${res.status}.`);
  const total = Number(res.headers.get("content-length")) || undefined;
  const chunks = await readAll(res, onProgress, signal, 0, total);
  return new Blob(chunks as BlobPart[], { type: res.headers.get("content-type") ?? "" });
}

const proxyUrl = (u: string) => `/api/link/proxy?url=${encodeURIComponent(u)}`;

async function proxyError(res: Response): Promise<AppError> {
  try { const j = await res.json(); return new AppError(j.error ?? `Erro ${res.status} no proxy.`); } catch { return new AppError(`Erro ${res.status} no proxy.`); }
}

/** Baixa via proxy em partes de 4 MB (limite das funções da Vercel Hobby). */
export async function fetchViaProxy(url: string, onProgress?: Progress, signal?: AbortSignal): Promise<Blob> {
  const CHUNK = 4 * 1024 * 1024;
  const parts: Uint8Array[] = [];
  let offset = 0;
  let total: number | undefined;
  let type = "";
  for (let i = 0; i < 2000; i++) {
    if (signal?.aborted) throw new CancelledError();
    const res = await fetch(proxyUrl(url), { headers: { Range: `bytes=${offset}-${offset + CHUNK - 1}` }, signal });
    if (!res.ok) throw await proxyError(res);
    type ||= res.headers.get("content-type") ?? "";
    const cr = res.headers.get("content-range")?.match(/bytes (\d+)-(\d+)\/(\d+|\*)/);
    if (cr && cr[3] !== "*") total = Number(cr[3]);
    const chunk = await readAll(res, onProgress, signal, offset, total);
    const got = chunk.reduce((s, c) => s + c.byteLength, 0);
    parts.push(...chunk);
    offset += got;
    if (res.status === 200 || !cr || got === 0 || (total !== undefined && offset >= total)) break;
  }
  return new Blob(parts as BlobPart[], { type });
}

/** Tenta direto; se o navegador bloquear por CORS, usa o proxy (quando permitido). */
export async function fetchMedia(url: string, opts: { proxyAllowed: boolean; onProgress?: Progress; signal?: AbortSignal; onMode?: (m: "direct" | "proxy") => void }): Promise<Blob> {
  try {
    opts.onMode?.("direct");
    return await fetchDirect(url, opts.onProgress, opts.signal);
  } catch (e) {
    if (e instanceof CancelledError || opts.signal?.aborted) throw new CancelledError();
    if (e instanceof AppError) throw e;
    if (!opts.proxyAllowed) throw new AppError("O servidor de origem não permite download pelo navegador (CORS) e este link não pode usar o proxy.");
    opts.onMode?.("proxy");
    return fetchViaProxy(url, opts.onProgress, opts.signal);
  }
}

/** Busca texto (playlist) direto ou via proxy. */
export async function fetchText(url: string, proxyAllowed: boolean, signal?: AbortSignal): Promise<string> {
  try {
    const r = await fetch(url, { mode: "cors", signal, credentials: "omit" });
    if (!r.ok) throw new AppError(`Erro ${r.status} ao ler a playlist.`);
    return await r.text();
  } catch (e) {
    if (e instanceof AppError) throw e;
    if (!proxyAllowed) throw new AppError("A playlist não pode ser lida pelo navegador (CORS).");
    const r = await fetch(proxyUrl(url), { signal });
    if (!r.ok) throw await proxyError(r);
    return r.text();
  }
}
