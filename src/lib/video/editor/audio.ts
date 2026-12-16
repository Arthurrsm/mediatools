/**
 * Áudio do editor: decodificação, preparação por clipe (inverter, isolar voz,
 * reduzir ruído, velocidade sem mudar o tom, tom, normalizar) e o grafo Web
 * Audio usado igualzinho na prévia (AudioContext) e na exportação
 * (OfflineAudioContext).
 */
import { extractPcm } from "@/lib/audio/pcm";
import { separateVocals } from "@/lib/audio/separate";
import { encodeWav } from "@/lib/audio/wav";
import { engine } from "@/lib/engine/engine";
import { clipEnd, evalKf, type AudioFx, type Clip, type MediaItem, type Sequence } from "./model";

export const SR = 48000;

// ── Decodificação ───────────────────────────────────────────────────────────
export async function decodeAudio(file: Blob, name: string, duration: number): Promise<AudioBuffer | null> {
  try {
    const ctx = new OfflineAudioContext(2, 1, SR);
    return await ctx.decodeAudioData(await file.arrayBuffer());
  } catch { /* formato que o navegador não lê: usa FFmpeg */ }
  try {
    const pcm = await extractPcm(file, name, { sampleRate: SR, channels: 2, duration });
    const n = pcm.length / 2; if (!n) return null;
    const buf = new AudioBuffer({ length: n, numberOfChannels: 2, sampleRate: SR });
    const L = buf.getChannelData(0), R = buf.getChannelData(1);
    for (let i = 0; i < n; i++) { L[i] = pcm[2 * i]; R[i] = pcm[2 * i + 1]; }
    return buf;
  } catch { return null; }
}

export function bufferToWav(b: AudioBuffer): Blob {
  const chs = Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i));
  return encodeWav(chs, b.sampleRate);
}

// ── Processamento offline ───────────────────────────────────────────────────
/** WSOLA: muda a duração sem mudar o tom. rate > 1 acelera. */
export function timeStretch(chs: Float32Array[], rate: number): Float32Array[] {
  if (Math.abs(rate - 1) < 1e-3) return chs;
  const N = 2048, Hs = N / 2, tol = 512, dec = 4;
  const len = chs[0].length, outLen = Math.max(1, Math.floor(len / rate));
  const win = new Float32Array(N); for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
  const out = chs.map(() => new Float32Array(outLen + N));
  const norm = new Float32Array(outLen + N);
  const mono = new Float32Array(len); for (const c of chs) for (let i = 0; i < len; i++) mono[i] += c[i] / chs.length;
  let prev = 0;
  for (let k = 0; k * Hs < outLen; k++) {
    const ideal = Math.round(k * Hs * rate);
    let best = Math.min(Math.max(0, ideal), Math.max(0, len - N));
    if (k > 0) {
      const nat = prev + Hs; let bestC = -Infinity;
      for (let d = -tol; d <= tol; d += dec) {
        const p = ideal + d; if (p < 0 || p + N > len) continue;
        let c = 0; for (let i = 0; i < N; i += dec) c += mono[p + i] * (nat + i < len ? mono[nat + i] : 0);
        if (c > bestC) { bestC = c; best = p; }
      }
    }
    prev = best;
    const o = k * Hs;
    for (let ch = 0; ch < chs.length; ch++) { const s = chs[ch], d = out[ch]; for (let i = 0; i < N && best + i < len; i++) d[o + i] += s[best + i] * win[i]; }
    for (let i = 0; i < N; i++) norm[o + i] += win[i];
  }
  return out.map((d) => { const r = new Float32Array(outLen); for (let i = 0; i < outLen; i++) r[i] = norm[i] > 1e-3 ? d[i] / norm[i] : d[i]; return r; });
}
function resample(chs: Float32Array[], factor: number): Float32Array[] {
  // factor > 1 encurta (sobe o tom)
  return chs.map((s) => {
    const n = Math.max(1, Math.floor(s.length / factor)); const o = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = i * factor, i0 = Math.floor(x), f = x - i0; o[i] = (s[i0] ?? 0) * (1 - f) + (s[i0 + 1] ?? 0) * f; }
    return o;
  });
}

async function ffmpegFilter(chs: Float32Array[], filter: string): Promise<Float32Array[]> {
  const wav = encodeWav(chs, SR);
  const { files } = await engine.run({
    label: "Processando áudio do clipe", inputs: [{ data: wav, name: "in.wav" }], outputs: ["o.raw"],
    args: ({ inputs, out }) => ["-i", inputs[0], "-af", filter, "-ac", String(chs.length), "-ar", String(SR), "-f", "f32le", "-acodec", "pcm_f32le", `${out}/o.raw`],
  });
  const pcm = new Float32Array(await files[0].blob.arrayBuffer());
  const n = Math.floor(pcm.length / chs.length);
  return chs.map((_, c) => { const o = new Float32Array(chs[0].length); for (let i = 0; i < Math.min(n, o.length); i++) o[i] = pcm[i * chs.length + c]; return o; });
}

export const PREP_FX = new Set(["isolate", "removevoice", "denoise"]);

const prepCache = new Map<string, Promise<AudioBuffer>>();
export function prepKey(c: Clip) {
  const fx = c.afx.filter((f) => f.on && PREP_FX.has(f.type)).map((f) => `${f.type}:${f.amount}`).join(",");
  return `${c.media}|${c.in.toFixed(4)}|${c.dur.toFixed(4)}|${c.speed}|${c.reverse}|${c.pitch}|${c.normalize}|${fx}`;
}

/** Buffer pronto do clipe, alinhado ao tempo local (amostra 0 = início do clipe). */
export function clipBuffer(c: Clip, src: AudioBuffer): Promise<AudioBuffer> {
  const key = prepKey(c);
  let p = prepCache.get(key);
  if (!p) {
    p = prepare(c, src);
    prepCache.set(key, p);
    p.catch(() => prepCache.delete(key));
    if (prepCache.size > 120) prepCache.delete(prepCache.keys().next().value as string);
  }
  return p;
}
export function isPrepared(c: Clip) { return prepCache.has(prepKey(c)); }

async function prepare(c: Clip, src: AudioBuffer): Promise<AudioBuffer> {
  const sr = src.sampleRate;
  const a = Math.max(0, Math.floor(c.in * sr)), b = Math.min(src.length, Math.ceil((c.in + c.dur * c.speed) * sr));
  let chs: Float32Array[] = Array.from({ length: Math.min(2, src.numberOfChannels) }, (_, i) => src.getChannelData(i).slice(a, Math.max(a + 1, b)));
  if (sr !== SR) chs = resample(chs, sr / SR);
  if (chs.length === 1) chs = [chs[0], chs[0].slice()];
  if (c.reverse) chs = chs.map((x) => x.slice().reverse());
  for (const f of c.afx) {
    if (!f.on) continue;
    if (f.type === "isolate" || f.type === "removevoice") {
      const res = separateVocals(chs[0], chs[1], { sampleRate: SR, strength: 0.7, lowHz: 120, highHz: 8000 });
      const k = f.amount / 100;
      if (f.type === "isolate") chs = [mixArr(chs[0], res.vocals, k), mixArr(chs[1], res.vocals, k)];
      else chs = [mixArr(chs[0], res.instL, k), mixArr(chs[1], res.instR, k)];
    } else if (f.type === "denoise") {
      try { chs = await ffmpegFilter(chs, `afftdn=nr=${Math.round(6 + f.amount * 0.3)}:nf=-35:tn=1`); } catch { /* segue sem */ }
    }
  }
  const r = Math.pow(2, c.pitch / 12);
  if (Math.abs(c.speed - 1) > 1e-3 || c.pitch) {
    chs = timeStretch(chs, c.speed / r);
    if (c.pitch) chs = resample(chs, r);
  }
  if (c.normalize) {
    let peak = 0, sum = 0, n = 0;
    for (const x of chs) for (let i = 0; i < x.length; i += 4) { const v = Math.abs(x[i]); if (v > peak) peak = v; sum += v * v; n++; }
    const rms = Math.sqrt(sum / Math.max(1, n));
    if (rms > 1e-5) { const g = Math.min(0.2 / rms, 0.97 / Math.max(peak, 1e-5)); for (const x of chs) for (let i = 0; i < x.length; i++) x[i] *= g; }
  }
  const len = Math.max(1, Math.round(c.dur * SR));
  const out = new AudioBuffer({ length: len, numberOfChannels: 2, sampleRate: SR });
  for (let ch = 0; ch < 2; ch++) out.copyToChannel(chs[ch].subarray(0, len) as Float32Array<ArrayBuffer>, ch);
  return out;
}
function mixArr(a: Float32Array, b: Float32Array, k: number) { const o = new Float32Array(a.length); for (let i = 0; i < a.length; i++) o[i] = a[i] * (1 - k) + (b[i] ?? 0) * k; return o; }

// ── Efeitos em tempo real ───────────────────────────────────────────────────
export const AFX: { type: string; label: string; prep?: boolean }[] = [
  { type: "isolate", label: "Isolar voz (tira música/fundo)", prep: true },
  { type: "removevoice", label: "Remover voz (fica a música)", prep: true },
  { type: "denoise", label: "Reduzir ruído", prep: true },
  { type: "voice", label: "Realçar voz" },
  { type: "leveler", label: "Nivelar volume (compressor)" },
  { type: "bass", label: "Mais graves" },
  { type: "treble", label: "Mais agudos" },
  { type: "telephone", label: "Telefone" },
  { type: "radio", label: "Rádio antigo" },
  { type: "megaphone", label: "Megafone" },
  { type: "robot", label: "Robô" },
  { type: "underwater", label: "Debaixo d'água (abafado)" },
  { type: "echo", label: "Eco" },
  { type: "reverb", label: "Reverberação (sala)" },
  { type: "hall", label: "Catedral" },
  { type: "distortion", label: "Distorção" },
];
export const VOICE_PRESETS = [
  { id: "chipmunk", label: "Esquilo", pitch: 7 }, { id: "deep", label: "Voz grave", pitch: -5 }, { id: "monster", label: "Monstro", pitch: -9 },
  { id: "child", label: "Criança", pitch: 4 }, { id: "helium", label: "Hélio", pitch: 11 },
];

const irCache = new Map<string, AudioBuffer>();
function impulse(ctx: BaseAudioContext, seconds: number, decay: number) {
  const key = `${ctx.sampleRate}|${seconds}|${decay}`; const hit = irCache.get(key); if (hit && hit.sampleRate === ctx.sampleRate) return hit;
  const n = Math.floor(ctx.sampleRate * seconds); const b = ctx.createBuffer(2, n, ctx.sampleRate);
  let s = 12345;
  for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); for (let i = 0; i < n; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; d[i] = ((s / 0x7fffffff) * 2 - 1) * Math.pow(1 - i / n, decay); } }
  irCache.set(key, b); return b;
}
function curve(amount: number) { const k = amount, n = 1024, c = new Float32Array(n); for (let i = 0; i < n; i++) { const x = (i * 2) / n - 1; c[i] = ((3 + k) * x * 20 * (Math.PI / 180)) / (Math.PI + k * Math.abs(x)); } return c; }

/** Monta a cadeia de efeitos; devolve [entrada, saída]. */
function chain(ctx: BaseAudioContext, afx: AudioFx[], when: number): [AudioNode, AudioNode] {
  const input = ctx.createGain(); let last: AudioNode = input;
  const push = (n: AudioNode) => { last.connect(n); last = n; };
  const wetDry = (make: (inp: AudioNode) => AudioNode, k: number) => {
    const dry = ctx.createGain(), wet = ctx.createGain(), sum = ctx.createGain(); dry.gain.value = 1 - k * 0.5; wet.gain.value = k;
    last.connect(dry); dry.connect(sum); const w = make(last); w.connect(wet); wet.connect(sum); last = sum;
  };
  for (const f of afx) {
    if (!f.on || PREP_FX.has(f.type)) continue;
    const k = f.amount / 100;
    const bq = (type: BiquadFilterType, freq: number, gain = 0, Q = 0.7) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = freq; b.gain.value = gain; b.Q.value = Q; return b; };
    switch (f.type) {
      case "voice": push(bq("highpass", 90)); push(bq("peaking", 3000, 6 * k, 1)); push(bq("peaking", 250, -3 * k, 1)); { const c = ctx.createDynamicsCompressor(); c.threshold.value = -24; c.ratio.value = 3; push(c); } break;
      case "leveler": { const c = ctx.createDynamicsCompressor(); c.threshold.value = -30 * k - 10; c.ratio.value = 4 + 8 * k; c.attack.value = 0.005; c.release.value = 0.2; push(c); const g = ctx.createGain(); g.gain.value = 1 + k; push(g); break; }
      case "bass": push(bq("lowshelf", 200, 12 * k)); break;
      case "treble": push(bq("highshelf", 4000, 12 * k)); break;
      case "telephone": push(bq("highpass", 400, 0, 1)); push(bq("lowpass", 3000, 0, 1)); push(bq("peaking", 1500, 6 * k, 1)); break;
      case "radio": push(bq("bandpass", 1600, 0, 0.6)); { const w = ctx.createWaveShaper(); w.curve = curve(30 * k); push(w); } break;
      case "megaphone": push(bq("highpass", 700)); push(bq("lowpass", 4000)); { const w = ctx.createWaveShaper(); w.curve = curve(80 * k + 10); push(w); } break;
      case "robot": {
        const g = ctx.createGain(); g.gain.value = 0; const osc = ctx.createOscillator(); osc.frequency.value = 30 + 70 * k; osc.type = "square";
        osc.connect(g.gain); osc.start(when); push(g); break;
      }
      case "underwater": push(bq("lowpass", 1200 - 900 * k, 0, 2)); break;
      case "echo": wetDry((inp) => { const d = ctx.createDelay(2); d.delayTime.value = 0.3; const fb = ctx.createGain(); fb.gain.value = 0.35 + 0.3 * k; inp.connect(d); d.connect(fb); fb.connect(d); return d; }, 0.6); break;
      case "reverb": wetDry((inp) => { const cv = ctx.createConvolver(); cv.buffer = impulse(ctx, 1.4, 3); inp.connect(cv); return cv; }, k); break;
      case "hall": wetDry((inp) => { const cv = ctx.createConvolver(); cv.buffer = impulse(ctx, 4, 2); inp.connect(cv); return cv; }, k); break;
      case "distortion": { const w = ctx.createWaveShaper(); w.curve = curve(200 * k); w.oversample = "4x"; push(w); const g = ctx.createGain(); g.gain.value = 0.6; push(g); break; }
    }
  }
  return [input, last];
}

/** Curva de ganho (volume com quadros-chave, entrada/saída gradual) amostrada a 50 Hz. */
export function gainCurve(c: Clip, from: number): Float32Array {
  const rate = 50, len = Math.max(2, Math.ceil((c.dur - from) * rate) + 1);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const l = Math.min(c.dur, from + i / rate);
    let v = evalKf(c.kf.volume, l, c.volume);
    if (c.fadeIn > 0 && l < c.fadeIn) v *= l / c.fadeIn;
    if (c.fadeOut > 0 && l > c.dur - c.fadeOut) v *= Math.max(0, (c.dur - l) / c.fadeOut);
    out[i] = Math.max(0, v);
  }
  return out;
}

export interface AudioSources { buffers: Map<string, AudioBuffer> }

export function audibleClips(seq: Sequence, media: Map<string, MediaItem>): Clip[] {
  const tracks = new Map(seq.tracks.map((t) => [t.id, t]));
  return seq.clips.filter((c) => {
    const tr = tracks.get(c.track); if (!tr || tr.muted || c.mute || !c.media) return false;
    if (c.kind === "audio") return true;
    if (c.kind === "video") return !!media.get(c.media)?.hasAudio && !tr.hidden;
    return false;
  });
}

/**
 * Agenda todos os clipes com áudio a partir do instante `from` da linha do
 * tempo. Devolve uma função que para tudo (prévia).
 */
export async function scheduleAudio(ctx: BaseAudioContext, dest: AudioNode, seq: Sequence, media: Map<string, MediaItem>, buffers: Map<string, AudioBuffer>, from: number, ctxStart: number, to = Infinity): Promise<() => void> {
  const nodes: AudioScheduledSourceNode[] = [];
  for (const c of audibleClips(seq, media)) {
    if (clipEnd(c) <= from || c.start >= to) continue;
    const src = buffers.get(c.media!); if (!src) continue;
    const buf = await clipBuffer(c, src);
    const off = Math.max(0, from - c.start);
    const when = ctxStart + Math.max(0, c.start - from);
    const n = ctx.createBufferSource(); n.buffer = buf;
    const g = ctx.createGain();
    const cv = gainCurve(c, off);
    const dur = c.dur - off;
    if (dur <= 0.001) continue;
    g.gain.setValueAtTime(cv[0], when);
    g.gain.setValueCurveAtTime(cv, when, Math.max(0.01, dur));
    const [inp, out] = chain(ctx, c.afx, when);
    n.connect(inp); out.connect(g); g.connect(dest);
    n.start(when, off, dur);
    nodes.push(n);
  }
  return () => { for (const n of nodes) { try { n.stop(); } catch { /* já parou */ } n.disconnect(); } };
}

/** Mixagem final para exportação. */
export async function mixdown(seq: Sequence, media: Map<string, MediaItem>, buffers: Map<string, AudioBuffer>, from: number, to: number): Promise<AudioBuffer> {
  const len = Math.max(1, Math.ceil((to - from) * SR));
  const ctx = new OfflineAudioContext(2, len, SR);
  const master = ctx.createDynamicsCompressor(); // limitador suave para não estourar
  master.threshold.value = -1; master.knee.value = 0; master.ratio.value = 20; master.attack.value = 0.002; master.release.value = 0.1;
  master.connect(ctx.destination);
  await scheduleAudio(ctx, master, seq, media, buffers, from, 0, to);
  return ctx.startRendering();
}

// ── Efeitos sonoros sintetizados ────────────────────────────────────────────
type Synth = (ctx: OfflineAudioContext) => void;
function env(ctx: BaseAudioContext, node: AudioNode, a: number, d: number, peak = 1, t0 = 0) {
  const g = ctx.createGain(); g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(peak, t0 + a); g.gain.exponentialRampToValueAtTime(0.0001, t0 + a + d); node.connect(g); return g;
}
function osc(ctx: BaseAudioContext, type: OscillatorType, f0: number, f1: number, dur: number, t0 = 0) {
  const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t0); o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t0 + dur); o.start(t0); o.stop(t0 + dur + 0.05); return o;
}
function noise(ctx: BaseAudioContext, dur: number, t0 = 0) {
  const b = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate); const d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const s = ctx.createBufferSource(); s.buffer = b; s.start(t0); return s;
}
function filt(ctx: BaseAudioContext, n: AudioNode, type: BiquadFilterType, f0: number, f1: number, dur: number, Q = 1, t0 = 0) {
  const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = Q; f.frequency.setValueAtTime(f0, t0); f.frequency.exponentialRampToValueAtTime(f1, t0 + dur); n.connect(f); return f;
}
const out = (ctx: OfflineAudioContext, n: AudioNode, v = 0.8) => { const g = ctx.createGain(); g.gain.value = v; n.connect(g); g.connect(ctx.destination); };

export const SFX: { id: string; label: string; dur: number; make: Synth }[] = [
  { id: "whoosh", label: "Whoosh", dur: 0.8, make: (c) => out(c, env(c, filt(c, noise(c, 0.8), "bandpass", 300, 3000, 0.7, 1.5), 0.3, 0.45)) },
  { id: "swoosh", label: "Swoosh rápido", dur: 0.4, make: (c) => out(c, env(c, filt(c, noise(c, 0.4), "bandpass", 3000, 500, 0.35, 2), 0.05, 0.3)) },
  { id: "pop", label: "Pop", dur: 0.2, make: (c) => out(c, env(c, osc(c, "sine", 900, 200, 0.12), 0.002, 0.12)) },
  { id: "click", label: "Clique", dur: 0.08, make: (c) => out(c, env(c, filt(c, noise(c, 0.05), "highpass", 2000, 2000, 0.05), 0.001, 0.03)) },
  { id: "ding", label: "Ding", dur: 1.5, make: (c) => { out(c, env(c, osc(c, "sine", 1320, 1320, 1.4), 0.005, 1.3), 0.5); out(c, env(c, osc(c, "sine", 2640, 2640, 1), 0.005, 0.8), 0.15); } },
  { id: "bell", label: "Sino", dur: 2.5, make: (c) => [1, 2.76, 5.4, 8.93].forEach((h, i) => out(c, env(c, osc(c, "sine", 520 * h, 520 * h, 2.4), 0.003, 2.3 / (i + 1)), 0.35 / (i + 1))) },
  { id: "beep", label: "Bipe", dur: 0.3, make: (c) => out(c, env(c, osc(c, "square", 1000, 1000, 0.25), 0.005, 0.22), 0.25) },
  { id: "censor", label: "Bipe de censura", dur: 0.8, make: (c) => out(c, env(c, osc(c, "sine", 1000, 1000, 0.8), 0.005, 0.75, 1), 0.4) },
  { id: "laser", label: "Laser", dur: 0.4, make: (c) => out(c, env(c, osc(c, "sawtooth", 1800, 120, 0.35), 0.002, 0.35), 0.35) },
  { id: "coin", label: "Moeda", dur: 0.5, make: (c) => { out(c, env(c, osc(c, "square", 988, 988, 0.08), 0.002, 0.08), 0.25); out(c, env(c, osc(c, "square", 1319, 1319, 0.4, 0.08), 0.002, 0.35, 1, 0.08), 0.25); } },
  { id: "jump", label: "Pulo", dur: 0.35, make: (c) => out(c, env(c, osc(c, "square", 200, 800, 0.3), 0.005, 0.28), 0.25) },
  { id: "boom", label: "Explosão", dur: 2, make: (c) => { out(c, env(c, filt(c, noise(c, 2), "lowpass", 1200, 60, 1.8), 0.005, 1.8), 1); out(c, env(c, osc(c, "sine", 90, 30, 1), 0.005, 0.9), 0.9); } },
  { id: "impact", label: "Impacto", dur: 1, make: (c) => { out(c, env(c, osc(c, "sine", 150, 40, 0.6), 0.002, 0.6), 1); out(c, env(c, filt(c, noise(c, 0.3), "lowpass", 3000, 200, 0.3), 0.001, 0.25), 0.6); } },
  { id: "riser", label: "Subida (riser)", dur: 3, make: (c) => { out(c, env(c, filt(c, noise(c, 3), "bandpass", 200, 6000, 2.9, 3), 2.8, 0.15), 0.7); out(c, env(c, osc(c, "sawtooth", 100, 800, 2.9), 2.8, 0.15), 0.12); } },
  { id: "drop", label: "Queda (drop)", dur: 1.5, make: (c) => out(c, env(c, osc(c, "sine", 400, 35, 1.4), 0.01, 1.4), 0.9) },
  { id: "kick", label: "Bumbo", dur: 0.5, make: (c) => out(c, env(c, osc(c, "sine", 160, 45, 0.4), 0.001, 0.45), 1) },
  { id: "snare", label: "Caixa", dur: 0.3, make: (c) => { out(c, env(c, filt(c, noise(c, 0.25), "highpass", 1500, 1500, 0.2), 0.001, 0.2), 0.6); out(c, env(c, osc(c, "triangle", 220, 160, 0.1), 0.001, 0.1), 0.4); } },
  { id: "clap", label: "Palma", dur: 0.4, make: (c) => [0, 0.012, 0.025].forEach((t) => out(c, env(c, filt(c, noise(c, 0.2, t), "bandpass", 1500, 1500, 0.2, 1, t), 0.001, 0.15, 1, t), 0.5)) },
  { id: "cymbal", label: "Prato", dur: 2, make: (c) => out(c, env(c, filt(c, noise(c, 2), "highpass", 6000, 6000, 2), 0.002, 1.8), 0.35) },
  { id: "glitch", label: "Glitch", dur: 0.6, make: (c) => { for (let i = 0; i < 8; i++) { const t = i * 0.07; out(c, env(c, osc(c, "square", 200 + Math.random() * 2000, 100 + Math.random() * 3000, 0.05, t), 0.001, 0.05, 1, t), 0.15); } } },
  { id: "type", label: "Tecla de máquina de escrever", dur: 0.15, make: (c) => { out(c, env(c, filt(c, noise(c, 0.1), "bandpass", 3000, 2000, 0.1, 3), 0.001, 0.06), 0.8); out(c, env(c, osc(c, "sine", 1800, 1800, 0.05), 0.001, 0.04), 0.1); } },
  { id: "shutter", label: "Câmera (obturador)", dur: 0.35, make: (c) => { out(c, env(c, filt(c, noise(c, 0.1), "bandpass", 2500, 2500, 0.1), 0.001, 0.06), 0.7); out(c, env(c, filt(c, noise(c, 0.1, 0.12), "bandpass", 1800, 1800, 0.1, 1, 0.12), 0.001, 0.08, 1, 0.12), 0.6); } },
  { id: "notify", label: "Notificação", dur: 0.7, make: (c) => { out(c, env(c, osc(c, "sine", 880, 880, 0.2), 0.005, 0.18), 0.4); out(c, env(c, osc(c, "sine", 1175, 1175, 0.4, 0.15), 0.005, 0.4, 1, 0.15), 0.4); } },
  { id: "error", label: "Erro", dur: 0.6, make: (c) => { out(c, env(c, osc(c, "sawtooth", 140, 140, 0.25), 0.005, 0.22), 0.25); out(c, env(c, osc(c, "sawtooth", 110, 110, 0.3, 0.28), 0.005, 0.28, 1, 0.28), 0.25); } },
  { id: "success", label: "Sucesso", dur: 1, make: (c) => [523, 659, 784, 1047].forEach((f, i) => out(c, env(c, osc(c, "triangle", f, f, 0.5, i * 0.09), 0.005, 0.45, 1, i * 0.09), 0.3)) },
  { id: "heartbeat", label: "Batimento cardíaco", dur: 1.2, make: (c) => [0, 0.25].forEach((t) => out(c, env(c, osc(c, "sine", 70, 40, 0.2, t), 0.005, 0.2, 1, t), 1)) },
  { id: "tick", label: "Tique-taque", dur: 1, make: (c) => [0, 0.5].forEach((t, i) => out(c, env(c, filt(c, noise(c, 0.03, t), "bandpass", i ? 2200 : 3200, 3000, 0.03, 8, t), 0.001, 0.03, 1, t), 1)) },
  { id: "wind", label: "Vento", dur: 4, make: (c) => out(c, env(c, filt(c, noise(c, 4), "bandpass", 400, 900, 3.9, 0.8), 1.5, 2.4), 0.6) },
];

export async function renderSfx(id: string): Promise<File> {
  const s = SFX.find((x) => x.id === id)!;
  const ctx = new OfflineAudioContext(2, Math.ceil(SR * s.dur), SR);
  s.make(ctx);
  const buf = await ctx.startRendering();
  return new File([bufferToWav(buf)], `${s.label}.wav`, { type: "audio/wav" });
}
