import { FFT } from "./fft";

export interface SeparateOptions {
  sampleRate: number;
  /** 0..1 — quanto mais alto, mais agressiva a extração do centro */
  strength: number;
  lowHz: number;
  highHz: number;
}

/**
 * Separação de voz por similaridade de panorama (Avendano & Jot): em cada bin
 * do espectrograma, o conteúdo idêntico nos dois canais (centralizado — onde a
 * voz costuma estar) é estimado e subtraído. Graves abaixo de `lowHz` e agudos
 * acima de `highHz` ficam no instrumental (bumbo, baixo, pratos).
 */
export function separateVocals(L: Float32Array, R: Float32Array, o: SeparateOptions, onProgress?: (p: number) => void) {
  const N = 4096, hop = 1024;
  const fft = new FFT(N);
  const win = new Float32Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
  const len = L.length;
  const vox = new Float32Array(len + N);
  const instL = new Float32Array(len + N);
  const instR = new Float32Array(len + N);
  const lr = new Float32Array(N), li = new Float32Array(N), rr = new Float32Array(N), ri = new Float32Array(N);
  const vr = new Float32Array(N), vi = new Float32Array(N);
  const binHz = o.sampleRate / N;
  const kLow = Math.floor(o.lowHz / binHz), kHigh = Math.ceil(o.highHz / binHz);
  const thr = 0.95 - 0.35 * o.strength; // limiar de similaridade
  const frames = Math.ceil(len / hop) + 1;
  const norm = 1 / 1.5; // soma de hann² com hop N/4

  for (let f = 0; f < frames; f++) {
    const off = f * hop - N / 2;
    for (let i = 0; i < N; i++) {
      const idx = off + i;
      const w = win[i];
      lr[i] = idx >= 0 && idx < len ? L[idx] * w : 0; li[i] = 0;
      rr[i] = idx >= 0 && idx < len ? R[idx] * w : 0; ri[i] = 0;
    }
    fft.transform(lr, li);
    fft.transform(rr, ri);
    for (let k = 0; k <= N / 2; k++) {
      let mask = 0;
      if (k >= kLow && k <= kHigh) {
        const pl = lr[k] * lr[k] + li[k] * li[k];
        const pr = rr[k] * rr[k] + ri[k] * ri[k];
        const cross = lr[k] * rr[k] + li[k] * ri[k]; // Re(L·R*)
        const sim = pl + pr > 1e-12 ? (2 * cross) / (pl + pr) : 0;
        if (sim > thr) mask = Math.min(1, (sim - thr) / (1 - thr));
        // suaviza as bordas da faixa de frequência
        const edge = Math.min(k - kLow, kHigh - k);
        if (edge < 8) mask *= edge / 8;
      }
      const mr = 0.5 * (lr[k] + rr[k]), mi = 0.5 * (li[k] + ri[k]);
      vr[k] = mr * mask; vi[k] = mi * mask;
      if (k > 0 && k < N / 2) { vr[N - k] = vr[k]; vi[N - k] = -vi[k]; }
      // instrumental = canal - centro estimado
      lr[k] -= vr[k]; li[k] -= vi[k]; rr[k] -= vr[k]; ri[k] -= vi[k];
      if (k > 0 && k < N / 2) {
        lr[N - k] = lr[k]; li[N - k] = -li[k];
        rr[N - k] = rr[k]; ri[N - k] = -ri[k];
      }
    }
    fft.transform(vr, vi, true);
    fft.transform(lr, li, true);
    fft.transform(rr, ri, true);
    for (let i = 0; i < N; i++) {
      const idx = off + i;
      if (idx < 0 || idx >= len) continue;
      const w = win[i] * norm;
      vox[idx] += vr[i] * w;
      instL[idx] += lr[i] * w;
      instR[idx] += rr[i] * w;
    }
    if (onProgress && f % 200 === 0) onProgress(f / frames);
  }
  return { vocals: vox.subarray(0, len), instL: instL.subarray(0, len), instR: instR.subarray(0, len) };
}
