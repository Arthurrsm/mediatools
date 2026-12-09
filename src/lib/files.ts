import { limits } from "@/config/limits";
import { AppError } from "@/lib/errors";
import { extOf, formatBytes } from "@/lib/format";

export type AcceptKind = "video" | "audio" | "media" | "image" | "subtitle" | "any";

export const acceptMap: Record<AcceptKind, { exts: string[]; mime: string[]; label: string }> = {
  video: { exts: ["mp4", "m4v", "mov", "mkv", "webm", "avi", "flv", "wmv", "mpeg", "mpg", "ts", "mts", "m2ts", "3gp", "ogv", "gif"], mime: ["video/"], label: "MP4, MOV, MKV, WebM, AVI, FLV, WMV, TS, 3GP…" },
  audio: { exts: ["mp3", "wav", "aac", "m4a", "flac", "ogg", "oga", "opus", "wma", "aiff", "aif", "ac3", "amr", "m4r", "caf", "weba"], mime: ["audio/"], label: "MP3, WAV, AAC, M4A, FLAC, OGG, Opus, WMA, AIFF…" },
  media: { exts: [], mime: ["video/", "audio/"], label: "Qualquer vídeo ou áudio" },
  image: { exts: ["png", "jpg", "jpeg", "webp", "gif", "bmp", "avif", "ico", "tif", "tiff", "svg"], mime: ["image/"], label: "PNG, JPG, WebP, AVIF, GIF, BMP, TIFF, SVG…" },
  subtitle: { exts: ["srt", "vtt", "ass", "ssa", "sbv", "sub", "lrc", "txt", "json"], mime: ["text/", "application/x-subrip"], label: "SRT, VTT, ASS/SSA, SBV, LRC, TXT, JSON" },
  any: { exts: [], mime: [], label: "Qualquer arquivo" },
};
acceptMap.media.exts = [...acceptMap.video.exts, ...acceptMap.audio.exts];

export function acceptAttr(kind: AcceptKind): string | undefined {
  if (kind === "any") return undefined;
  const a = acceptMap[kind];
  return [...a.mime.map((m) => (m.endsWith("/") ? `${m}*` : m)), ...a.exts.map((e) => `.${e}`)].join(",");
}

export function isLowMemoryDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const mem = (navigator as any).deviceMemory as number | undefined;
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  return mobile || (mem !== undefined && mem <= 4);
}

export function maxFileMB(kind: AcceptKind): number {
  if (kind === "image") return limits.maxImageMB;
  if (kind === "subtitle") return limits.maxSubtitleMB;
  return isLowMemoryDevice() ? limits.maxFileMBMobile : limits.maxFileMBDesktop;
}

/** Valida tipo (extensão/MIME) e tamanho. Lança AppError com mensagem clara. */
export function validateFile(file: File, kind: AcceptKind): void {
  if (file.size === 0) throw new AppError(`"${file.name}" está vazio.`);
  const max = maxFileMB(kind) * 1024 * 1024;
  if (file.size > max) {
    throw new AppError(`"${file.name}" tem ${formatBytes(file.size)}; o limite neste dispositivo é ${formatBytes(max)} para processamento no navegador.`);
  }
  if (kind === "any") return;
  const a = acceptMap[kind];
  const ext = extOf(file.name);
  const okExt = a.exts.includes(ext);
  const okMime = file.type ? a.mime.some((m) => file.type.startsWith(m)) : false;
  if (!okExt && !okMime) throw new AppError(`Formato não suportado: "${file.name}". Aceitos: ${a.label}.`);
}

/** Verificação leve de assinatura binária para evitar arquivos disfarçados (ex.: executáveis). */
export async function sniffDangerous(file: File): Promise<boolean> {
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  const sig = Array.from(head).map((b) => b.toString(16).padStart(2, "0")).join("");
  // MZ (exe/dll), ELF, Mach-O, script shebang
  return sig.startsWith("4d5a") || sig === "7f454c46" || sig.startsWith("cffaedfe") || sig.startsWith("feedfacf") || sig.startsWith("2321");
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
