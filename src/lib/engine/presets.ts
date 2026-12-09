/**
 * Construtores de argumentos reutilizados pelas ferramentas (camada de "operações").
 * Cada função devolve apenas fragmentos de argumentos FFmpeg montados a partir de
 * valores validados — nunca texto livre do usuário — evitando injeção de comandos.
 */

export type VideoFormat = "mp4" | "webm" | "mkv" | "mov" | "avi" | "gif" | "flv" | "3gp" | "ts" | "ogv";
export type AudioFormat = "mp3" | "wav" | "aac" | "m4a" | "flac" | "ogg" | "opus" | "aiff" | "m4r" | "ac3" | "wma";

export const videoFormats: { value: VideoFormat; label: string }[] = [
  { value: "mp4", label: "MP4 (H.264 + AAC)" },
  { value: "webm", label: "WebM (VP8 + Opus)" },
  { value: "mkv", label: "MKV (H.264 + AAC)" },
  { value: "mov", label: "MOV (H.264 + AAC)" },
  { value: "avi", label: "AVI (MPEG-4 + MP3)" },
  { value: "flv", label: "FLV (H.264 + AAC)" },
  { value: "ts", label: "MPEG-TS (H.264 + AAC)" },
  { value: "3gp", label: "3GP (H.264 + AAC, celulares antigos)" },
  { value: "ogv", label: "OGV (Theora + Vorbis)" },
];

export const audioFormats: { value: AudioFormat; label: string }[] = [
  { value: "mp3", label: "MP3" },
  { value: "m4a", label: "M4A (AAC)" },
  { value: "aac", label: "AAC (ADTS)" },
  { value: "wav", label: "WAV (sem perdas, PCM)" },
  { value: "flac", label: "FLAC (sem perdas)" },
  { value: "ogg", label: "OGG (Vorbis)" },
  { value: "opus", label: "Opus" },
  { value: "aiff", label: "AIFF" },
  { value: "ac3", label: "AC3 (Dolby Digital)" },
  { value: "wma", label: "WMA" },
];

export const losslessAudio = new Set<AudioFormat>(["wav", "flac", "aiff"]);

/** Codecs de vídeo/áudio para cada container de saída */
export function videoCodecFor(fmt: VideoFormat): { v: string; a: string } {
  switch (fmt) {
    // Observação: no núcleo @ffmpeg/core 0.12.x, libvpx-vp9 e libopus falham com
    // "memory access out of bounds" (verificado no Chromium). Usamos VP8 (libvpx)
    // e o codificador Opus nativo do FFmpeg, que funcionam corretamente.
    case "webm": return { v: "libvpx", a: "opus" };
    case "avi": return { v: "mpeg4", a: "libmp3lame" };
    case "ogv": return { v: "libtheora", a: "libvorbis" };
    case "gif": return { v: "gif", a: "" };
    default: return { v: "libx264", a: "aac" };
  }
}

/** Codecs que cada container aceita por cópia direta (sem recodificar) */
const copyable: Record<string, { v: string[]; a: string[] }> = {
  mp4: { v: ["h264", "hevc", "av1", "mpeg4", "vp9"], a: ["aac", "mp3", "opus", "ac3", "eac3", "alac", "flac"] },
  mov: { v: ["h264", "hevc", "mpeg4", "prores", "mjpeg"], a: ["aac", "mp3", "alac", "pcm_s16le", "pcm_s24le", "ac3"] },
  mkv: { v: ["h264", "hevc", "vp8", "vp9", "av1", "mpeg4", "mpeg2video", "theora", "prores", "mjpeg"], a: ["aac", "mp3", "opus", "vorbis", "flac", "ac3", "eac3", "dts", "alac", "pcm_s16le", "pcm_s24le"] },
  webm: { v: ["vp8", "vp9", "av1"], a: ["opus", "vorbis"] },
  ts: { v: ["h264", "hevc", "mpeg2video"], a: ["aac", "mp3", "ac3"] },
  flv: { v: ["h264"], a: ["aac", "mp3"] },
  avi: { v: ["mpeg4", "h264", "mjpeg"], a: ["mp3", "ac3", "pcm_s16le"] },
  "3gp": { v: ["h264"], a: ["aac"] },
  ogv: { v: ["theora"], a: ["vorbis"] },
};

export function canCopy(fmt: VideoFormat, vcodec?: string, acodec?: string): boolean {
  const c = copyable[fmt];
  if (!c) return false;
  const vOk = !vcodec || c.v.includes(vcodec);
  const aOk = !acodec || c.a.includes(acodec);
  return vOk && aOk;
}

export type Quality = "high" | "medium" | "low";

/** Argumentos de codificação de vídeo por qualidade. `crfOffset` permite ajuste fino. */
export function videoEncodeArgs(fmt: VideoFormat, q: Quality, opts: { bitrateK?: number; fast?: boolean } = {}): string[] {
  const { v } = videoCodecFor(fmt);
  const crf264 = { high: 20, medium: 24, low: 30 }[q];
  const vp8 = { high: { crf: 6, b: 4000 }, medium: { crf: 12, b: 2000 }, low: { crf: 24, b: 800 } }[q];
  const qMpeg4 = { high: 3, medium: 6, low: 11 }[q];
  const qTheora = { high: 8, medium: 6, low: 4 }[q];
  if (v === "libx264") {
    const base = ["-c:v", "libx264", "-preset", opts.fast === false ? "medium" : "veryfast", "-pix_fmt", "yuv420p"];
    if (opts.bitrateK) return [...base, "-b:v", `${opts.bitrateK}k`, "-maxrate", `${Math.round(opts.bitrateK * 1.5)}k`, "-bufsize", `${opts.bitrateK * 2}k`];
    return [...base, "-crf", String(crf264)];
  }
  if (v === "libvpx") {
    const base = ["-c:v", "libvpx", "-deadline", "realtime", "-cpu-used", "8", "-pix_fmt", "yuv420p", "-auto-alt-ref", "0"];
    if (opts.bitrateK) return [...base, "-b:v", `${opts.bitrateK}k`, "-maxrate", `${Math.round(opts.bitrateK * 1.5)}k`, "-bufsize", `${opts.bitrateK * 2}k`];
    // Qualidade constrangida: CRF com teto de bitrate (VP8 exige -b:v junto do -crf)
    return [...base, "-crf", String(vp8.crf), "-b:v", `${vp8.b}k`];
  }
  if (v === "mpeg4") return ["-c:v", "mpeg4", ...(opts.bitrateK ? ["-b:v", `${opts.bitrateK}k`] : ["-q:v", String(qMpeg4)])];
  if (v === "libtheora") return ["-c:v", "libtheora", ...(opts.bitrateK ? ["-b:v", `${opts.bitrateK}k`] : ["-q:v", String(qTheora)])];
  return ["-c:v", v];
}

export function audioEncodeArgsForVideo(fmt: VideoFormat, bitrateK = 128): string[] {
  const { a } = videoCodecFor(fmt);
  if (!a) return ["-an"];
  if (a === "libvorbis") return ["-c:a", "libvorbis", "-q:a", "4"];
  if (a === "opus") return opusArgs(bitrateK);
  return ["-c:a", a, "-b:a", `${bitrateK}k`];
}

/** Opus nativo do FFmpeg (o libopus do núcleo WASM é instável): sempre 48 kHz, até estéreo. */
function opusArgs(bitrateK: number): string[] {
  return ["-c:a", "opus", "-strict", "-2", "-b:a", `${Math.min(Math.max(bitrateK, 32), 256)}k`, "-ar", "48000"];
}

/** Argumentos de codificação de áudio para arquivos de áudio. */
export function audioEncodeArgs(fmt: AudioFormat, bitrateK = 192, sampleRate?: number): string[] {
  const sr = sampleRate ? ["-ar", String(sampleRate)] : [];
  switch (fmt) {
    case "mp3": return ["-c:a", "libmp3lame", "-b:a", `${bitrateK}k`, ...sr];
    case "aac": return ["-c:a", "aac", "-b:a", `${bitrateK}k`, "-f", "adts", ...sr];
    case "m4a": case "m4r": return ["-c:a", "aac", "-b:a", `${bitrateK}k`, ...(fmt === "m4r" ? ["-f", "ipod"] : []), ...sr];
    case "wav": return ["-c:a", "pcm_s16le", ...sr];
    case "aiff": return ["-c:a", "pcm_s16be", ...sr];
    case "flac": return ["-c:a", "flac", "-compression_level", "5", ...sr];
    case "ogg": return ["-c:a", "libvorbis", "-b:a", `${bitrateK}k`, ...sr];
    case "opus": return opusArgs(bitrateK);
    case "ac3": return ["-c:a", "ac3", "-b:a", `${Math.max(bitrateK, 96)}k`, ...sr];
    case "wma": return ["-c:a", "wmav2", "-b:a", `${bitrateK}k`, ...sr];
  }
}

export const audioExt: Record<AudioFormat, string> = {
  mp3: "mp3", wav: "wav", aac: "aac", m4a: "m4a", flac: "flac", ogg: "ogg", opus: "opus", aiff: "aiff", m4r: "m4r", ac3: "ac3", wma: "wma",
};

/** Filtro de escala que mantém dimensões pares (exigência do H.264/yuv420p). */
export function scaleFilter(w: number | -1, h: number | -1): string {
  const W = w === -1 ? "-2" : String(even(w));
  const H = h === -1 ? "-2" : String(even(h));
  return `scale=${W}:${H}:flags=lanczos`;
}

export const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/** Garante que os argumentos de tempo sejam números válidos e formatados. */
export const ts = (sec: number) => Math.max(0, sec).toFixed(3);

export function containerFlags(fmt: string): string[] {
  return fmt === "mp4" || fmt === "mov" || fmt === "m4a" ? ["-movflags", "+faststart"] : [];
}
