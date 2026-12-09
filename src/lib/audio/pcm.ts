import { engine } from "@/lib/engine/engine";
import { AppError } from "@/lib/errors";

/**
 * Extrai PCM float32 intercalado via FFmpeg.wasm (funciona com qualquer formato
 * suportado, inclusive faixas de áudio dentro de vídeos).
 */
export async function extractPcm(file: Blob, name: string, opts: { sampleRate: number; channels: 1 | 2; duration?: number; start?: number; length?: number },
  hooks?: { onProgress?: (p: number) => void }): Promise<Float32Array> {
  const { files } = await engine.run({
    label: "Decodificando áudio",
    inputs: [{ data: file, name }],
    outputs: ["pcm.raw"],
    duration: opts.length ?? opts.duration,
    args: ({ inputs, out }) => [
      ...(opts.start ? ["-ss", String(opts.start)] : []),
      "-i", inputs[0],
      ...(opts.length ? ["-t", String(opts.length)] : []),
      "-vn", "-sn", "-dn", "-ac", String(opts.channels), "-ar", String(opts.sampleRate), "-f", "f32le", "-acodec", "pcm_f32le", `${out}/pcm.raw`,
    ],
  }, { onProgress: hooks?.onProgress });
  if (!files[0]) throw new AppError("O arquivo não possui áudio.");
  return new Float32Array(await files[0].blob.arrayBuffer());
}

/** Calcula picos (0..1) para desenhar a forma de onda. */
export function computePeaks(samples: Float32Array, buckets = 2000): Float32Array {
  const out = new Float32Array(buckets);
  const size = Math.max(1, Math.floor(samples.length / buckets));
  let max = 0;
  for (let b = 0; b < buckets; b++) {
    let m = 0;
    const s0 = b * size, s1 = Math.min(samples.length, s0 + size);
    for (let i = s0; i < s1; i++) { const v = Math.abs(samples[i]); if (v > m) m = v; }
    out[b] = m;
    if (m > max) max = m;
  }
  if (max > 0) for (let b = 0; b < buckets; b++) out[b] /= max;
  return out;
}

/** Forma de onda: tenta Web Audio (rápido) e cai para FFmpeg (universal). */
export async function waveformPeaks(file: File, duration: number): Promise<Float32Array> {
  if (file.size < 150 * 1024 * 1024) {
    try {
      const Ctx = window.OfflineAudioContext || (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext }).webkitOfflineAudioContext;
      const ctx = new Ctx(1, 1, 8000);
      const buf = await ctx.decodeAudioData(await file.arrayBuffer());
      return computePeaks(buf.getChannelData(0));
    } catch { /* formato não suportado pelo navegador — usa FFmpeg */ }
  }
  const rate = duration > 1200 ? 500 : 2000;
  return computePeaks(await extractPcm(file, file.name, { sampleRate: rate, channels: 1, duration }));
}
