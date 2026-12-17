/**
 * Modelo do editor de vídeo: projeto → sequências (linhas do tempo) → faixas → clipes.
 * Coordenadas visuais são normalizadas (0..1 da tela) para o projeto valer em
 * qualquer resolução; tempos em segundos.
 */

export type MediaKind = "video" | "image" | "audio";
export interface MediaItem {
  id: string;
  name: string;
  kind: MediaKind;
  duration: number; // s (imagens: 0)
  width: number;
  height: number;
  hasAudio: boolean;
  size: number;
  mime: string;
}

export type TrackKind = "visual" | "audio";
export interface Track { id: string; kind: TrackKind; name: string; muted: boolean; hidden: boolean; locked: boolean }

export type ClipKind = "video" | "image" | "audio" | "text" | "shape" | "color" | "adjust";

export type Ease = "linear" | "in" | "out" | "inout" | "hold" | "back" | "elastic";
export interface Keyframe { t: number; v: number; ease: Ease }

export interface Effect { id: string; type: string; on: boolean; p: Record<string, number | string> }

export type MaskShape = "rect" | "ellipse" | "linear" | "band" | "star" | "heart";
export interface Mask {
  id: string; shape: MaskShape; on: boolean;
  mode: "add" | "subtract" | "intersect";
  x: number; y: number; w: number; h: number; rot: number; // relativos ao clipe (0..1)
  feather: number; // 0..1
  invert: boolean;
  radius: number;
}

export interface Anim { type: string; dur: number }

export interface TextStyle {
  text: string; font: string; size: number; // size: fração da altura da tela
  weight: number; italic: boolean; underline: boolean;
  color: string; align: "left" | "center" | "right"; lineHeight: number; letter: number;
  stroke: number; strokeColor: string; // stroke: fração do tamanho da fonte
  shadow: boolean; shadowColor: string; shadowBlur: number; shadowX: number; shadowY: number;
  plate: boolean; plateColor: string; plateOpacity: number; platePad: number; plateRadius: number;
  gradient: boolean; color2: string;
  typewriter: boolean; caption?: boolean;
  maxWidth: number; // fração da largura da tela
}

export type ShapeType = "rect" | "ellipse" | "triangle" | "star" | "polygon" | "arrow" | "line" | "heart" | "bubble";
export interface ShapeStyle {
  type: ShapeType; w: number; h: number; // fração da altura da tela
  fill: boolean; color: string; gradient: "none" | "linear" | "radial"; color2: string; gradAngle: number;
  stroke: number; strokeColor: string; radius: number; points: number; inner: number;
  shadow: boolean; shadowColor: string; shadowBlur: number; shadowX: number; shadowY: number;
}

export interface AudioFx { id: string; type: string; on: boolean; amount: number }

export interface Clip {
  id: string; track: string; kind: ClipKind;
  start: number; dur: number; // na linha do tempo
  media?: string; in: number; // ponto de entrada na mídia (s)
  speed: number; reverse: boolean;
  name: string;
  // visual
  x: number; y: number; scale: number; sx: number; sy: number; rot: number; opacity: number;
  flipH: boolean; flipV: boolean;
  crop: { l: number; t: number; r: number; b: number };
  blend: string;
  fit: "contain" | "cover" | "fill";
  fx: Effect[];
  masks: Mask[];
  anim: { in: Anim | null; out: Anim | null; loop: Anim | null };
  kf: Record<string, Keyframe[]>;
  chroma: { on: boolean; color: string; sim: number; smooth: number; spill: number };
  bgRemoved?: string; // id da mídia com o fundo removido (imagens)
  // áudio
  volume: number; mute: boolean; fadeIn: number; fadeOut: number; pitch: number; normalize: boolean;
  afx: AudioFx[];
  // tipos específicos
  text?: TextStyle;
  shape?: ShapeStyle;
  color?: string;
  linked?: string; // id do grupo de vínculo (legendas/sobreposições ligadas a um clipe)
}

/** Transição no corte entre o clipe `after` e o clipe que começa onde ele termina (mesma faixa). */
export interface Transition { id: string; track: string; after: string; dur: number; type: string }

export interface Sequence {
  id: string; name: string;
  w: number; h: number; fps: number; bg: string;
  /** Fundo transparente (canal alfa): a prévia mostra um xadrez e o WebM sai com transparência. */
  transparent?: boolean;
  tracks: Track[]; // ordem de exibição de cima para baixo; visuais de cima ficam na frente
  clips: Clip[];
  transitions: Transition[];
  markers: number[];
}

export interface Project { id: string; name: string; media: MediaItem[]; seqs: Sequence[]; active: string; updated: number; magnetic: boolean; snap: boolean }

export const uid = () => Math.random().toString(36).slice(2, 10);

export const ASPECTS = [
  { id: "16:9", label: "16:9 — YouTube", w: 1920, h: 1080 },
  { id: "9:16", label: "9:16 — TikTok, Reels, Shorts", w: 1080, h: 1920 },
  { id: "1:1", label: "1:1 — Quadrado", w: 1080, h: 1080 },
  { id: "4:5", label: "4:5 — Feed do Instagram", w: 1080, h: 1350 },
  { id: "4:3", label: "4:3 — Clássico", w: 1440, h: 1080 },
  { id: "21:9", label: "21:9 — Cinema", w: 2560, h: 1080 },
] as const;

export const BLENDS: { value: string; label: string }[] = [
  { value: "source-over", label: "Normal" }, { value: "multiply", label: "Multiplicar" }, { value: "screen", label: "Divisão (Screen)" },
  { value: "overlay", label: "Sobrepor" }, { value: "darken", label: "Escurecer" }, { value: "lighten", label: "Clarear" },
  { value: "color-dodge", label: "Subexposição de cor" }, { value: "color-burn", label: "Superexposição de cor" },
  { value: "hard-light", label: "Luz forte" }, { value: "soft-light", label: "Luz suave" }, { value: "difference", label: "Diferença" },
  { value: "exclusion", label: "Exclusão" }, { value: "hue", label: "Matiz" }, { value: "saturation", label: "Saturação" },
  { value: "color", label: "Cor" }, { value: "luminosity", label: "Luminosidade" }, { value: "lighter", label: "Adicionar" },
];

export const FONTS = [
  "Inter", "Arial", "Helvetica", "Georgia", "Times New Roman", "Courier New", "Verdana", "Trebuchet MS", "Impact",
  "Comic Sans MS", "Segoe UI", "Tahoma", "Palatino Linotype", "Garamond", "Brush Script MT", "Lucida Console",
  // pré-ajustes para outras escritas (usam a fonte do sistema)
  "Noto Sans Arabic", "Noto Sans SC", "Noto Sans JP", "Noto Sans KR", "Noto Sans Devanagari", "Noto Sans Thai", "Noto Sans Hebrew",
];

export function defaultText(): TextStyle {
  return {
    text: "Seu texto aqui", font: "Inter", size: 0.08, weight: 800, italic: false, underline: false,
    color: "#ffffff", align: "center", lineHeight: 1.15, letter: 0,
    stroke: 0, strokeColor: "#000000",
    shadow: true, shadowColor: "#000000", shadowBlur: 0.15, shadowX: 0.03, shadowY: 0.05,
    plate: false, plateColor: "#000000", plateOpacity: 0.6, platePad: 0.25, plateRadius: 0.2,
    gradient: false, color2: "#ffd400", typewriter: false, maxWidth: 0.9,
  };
}
export function defaultShape(type: ShapeType = "rect"): ShapeStyle {
  return {
    type, w: 0.35, h: 0.35, fill: true, color: "#3b82f6", gradient: "none", color2: "#a855f7", gradAngle: 45,
    stroke: 0, strokeColor: "#ffffff", radius: type === "rect" ? 0.1 : 0, points: type === "star" ? 5 : 6, inner: 0.45,
    shadow: false, shadowColor: "#000000", shadowBlur: 0.1, shadowX: 0.02, shadowY: 0.03,
  };
}

export function newClip(kind: ClipKind, track: string, start: number, dur: number, extra: Partial<Clip> = {}): Clip {
  return {
    id: uid(), track, kind, start, dur, in: 0, speed: 1, reverse: false, name: "",
    x: 0.5, y: 0.5, scale: 1, sx: 1, sy: 1, rot: 0, opacity: 1, flipH: false, flipV: false,
    crop: { l: 0, t: 0, r: 0, b: 0 }, blend: "source-over", fit: "contain",
    fx: [], masks: [], anim: { in: null, out: null, loop: null }, kf: {},
    chroma: { on: false, color: "#00ff00", sim: 0.35, smooth: 0.1, spill: 0.5 },
    volume: 1, mute: false, fadeIn: 0, fadeOut: 0, pitch: 0, normalize: false, afx: [],
    ...extra,
  };
}

export function newSequence(name = "Linha do tempo 1", w = 1920, h = 1080, fps = 30): Sequence {
  return {
    id: uid(), name, w, h, fps, bg: "#000000",
    tracks: [
      { id: uid(), kind: "visual", name: "Sobreposição", muted: false, hidden: false, locked: false },
      { id: uid(), kind: "visual", name: "Vídeo", muted: false, hidden: false, locked: false },
      { id: uid(), kind: "audio", name: "Áudio", muted: false, hidden: false, locked: false },
      { id: uid(), kind: "audio", name: "Música", muted: false, hidden: false, locked: false },
    ],
    clips: [], transitions: [], markers: [],
  };
}

export function newProject(): Project {
  const s = newSequence();
  return { id: uid(), name: "Meu projeto", media: [], seqs: [s], active: s.id, updated: Date.now(), magnetic: false, snap: true };
}

// ── Tempo ───────────────────────────────────────────────────────────────────
export const clipEnd = (c: { start: number; dur: number }) => c.start + c.dur;
export const seqDuration = (s: Sequence) => s.clips.reduce((m, c) => Math.max(m, clipEnd(c)), 0);
export const snapFrame = (t: number, fps: number) => Math.round(t * fps) / fps;
export const hasSource = (c: Clip) => c.kind === "video" || c.kind === "audio";

/** Tempo na mídia para um instante local do clipe (pode passar dos limites em transições). */
export function sourceTime(c: Clip, local: number, mediaDur: number): number {
  const span = c.dur * c.speed;
  const off = c.reverse ? span - local * c.speed : local * c.speed;
  return Math.max(0, Math.min(Math.max(0, mediaDur - 0.001), c.in + off));
}
/** Quanto da mídia o clipe consome. */
export const sourceSpan = (c: Clip) => c.dur * c.speed;

// ── Quadros-chave ───────────────────────────────────────────────────────────
export function easeFn(e: Ease, x: number): number {
  switch (e) {
    case "in": return x * x * x;
    case "out": return 1 - Math.pow(1 - x, 3);
    case "inout": return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
    case "hold": return 0;
    case "back": { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); }
    case "elastic": return x === 0 || x === 1 ? x : Math.pow(2, -10 * x) * Math.sin((x * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1;
    default: return x;
  }
}
export function evalKf(kfs: Keyframe[] | undefined, local: number, base: number): number {
  if (!kfs || !kfs.length) return base;
  if (local <= kfs[0].t) return kfs[0].v;
  const last = kfs[kfs.length - 1];
  if (local >= last.t) return last.v;
  for (let i = 0; i < kfs.length - 1; i++) {
    const a = kfs[i], b = kfs[i + 1];
    if (local >= a.t && local <= b.t) {
      const x = (local - a.t) / Math.max(1e-6, b.t - a.t);
      return a.v + (b.v - a.v) * easeFn(a.ease, x);
    }
  }
  return base;
}
/** Valor de uma propriedade numérica, respeitando quadros-chave. */
export function prop(c: Clip, key: string, local: number): number {
  const base = getPath(c, key);
  return evalKf(c.kf[key], local, typeof base === "number" ? base : 0);
}
export function getPath(obj: unknown, path: string): unknown {
  let o: unknown = obj;
  for (const k of path.split(".")) {
    if (o == null) return undefined;
    if (Array.isArray(o)) o = o.find((e: { id?: string }) => e.id === k) ?? o[Number(k)];
    else o = (o as Record<string, unknown>)[k];
  }
  return o;
}
export function setPath<T>(obj: T, path: string, v: unknown): T {
  const keys = path.split(".");
  const rec = (o: unknown, i: number): unknown => {
    if (i === keys.length) return v;
    const k = keys[i];
    if (Array.isArray(o)) return o.map((e: { id?: string }, j) => (e.id === k || String(j) === k ? rec(e, i + 1) : e));
    const oo = (o ?? {}) as Record<string, unknown>;
    return { ...oo, [k]: rec(oo[k], i + 1) };
  };
  return rec(obj, 0) as T;
}
export function setKeyframe(kfs: Keyframe[] | undefined, t: number, v: number, ease: Ease = "inout"): Keyframe[] {
  const list = (kfs ?? []).filter((k) => Math.abs(k.t - t) > 1e-3);
  const old = kfs?.find((k) => Math.abs(k.t - t) <= 1e-3);
  list.push({ t, v, ease: old?.ease ?? ease });
  return list.sort((a, b) => a.t - b.t);
}

// ── Edição ─────────────────────────────────────────────────────────────────
/** Divide um clipe no instante t da linha do tempo. */
export function splitClip(c: Clip, t: number, fps: number): [Clip, Clip] | null {
  const at = snapFrame(t, fps);
  if (at <= c.start + 1 / fps / 2 || at >= clipEnd(c) - 1 / fps / 2) return null;
  const leftDur = at - c.start;
  const a: Clip = { ...c, dur: leftDur, anim: { ...c.anim, out: null }, fadeOut: 0, kf: shiftKf(c.kf, 0, leftDur) };
  const consumed = leftDur * c.speed;
  const b: Clip = {
    ...c, id: uid(), start: at, dur: c.dur - leftDur,
    in: c.reverse ? c.in : c.in + consumed,
    anim: { ...c.anim, in: null }, fadeIn: 0, kf: shiftKf(c.kf, -leftDur, c.dur - leftDur),
  };
  if (c.reverse) a.in = c.in + (c.dur - leftDur) * c.speed;
  return [a, b];
}
function shiftKf(kf: Record<string, Keyframe[]>, by: number, len: number): Record<string, Keyframe[]> {
  const out: Record<string, Keyframe[]> = {};
  for (const [k, list] of Object.entries(kf)) {
    const l = list.map((x) => ({ ...x, t: x.t + by })).filter((x) => x.t >= -1e-6 && x.t <= len + 1e-6);
    if (l.length) out[k] = l;
  }
  return out;
}

/** Remove um intervalo de uma faixa e puxa o resto para trás (ripple). */
export function rippleAfter(clips: Clip[], track: string, from: number, by: number): Clip[] {
  return clips.map((c) => (c.track === track && c.start >= from - 1e-6 ? { ...c, start: Math.max(0, c.start - by) } : c));
}

/** Pontos de encaixe: bordas de clipes, cursor e marcadores. */
export function snapPoints(s: Sequence, exclude: Set<string>, playhead: number): number[] {
  const pts = [0, playhead, ...s.markers];
  for (const c of s.clips) if (!exclude.has(c.id)) pts.push(c.start, clipEnd(c));
  return pts;
}
export function snapTo(t: number, pts: number[], tol: number): number | null {
  let best: number | null = null, bd = tol;
  for (const p of pts) { const d = Math.abs(p - t); if (d < bd) { bd = d; best = p; } }
  return best;
}

/** Verifica se um intervalo está livre numa faixa. */
export function isFree(s: Sequence, track: string, start: number, dur: number, ignore: Set<string>): boolean {
  return !s.clips.some((c) => c.track === track && !ignore.has(c.id) && c.start < start + dur - 1e-4 && clipEnd(c) > start + 1e-4);
}

/** Cortes (dois clipes encostados) de uma faixa, para transições. */
export function cutsOf(s: Sequence, track: string): { a: Clip; b: Clip; at: number }[] {
  const cl = s.clips.filter((c) => c.track === track).sort((a, b) => a.start - b.start);
  const cuts: { a: Clip; b: Clip; at: number }[] = [];
  for (let i = 0; i < cl.length - 1; i++) if (Math.abs(clipEnd(cl[i]) - cl[i + 1].start) < 1e-3) cuts.push({ a: cl[i], b: cl[i + 1], at: cl[i + 1].start });
  return cuts;
}
/** Resolve os dois clipes de uma transição (ou null se o corte deixou de existir). */
export function transPair(s: Sequence, tr: Transition): { a: Clip; b: Clip; at: number } | null {
  const a = s.clips.find((c) => c.id === tr.after); if (!a || a.track !== tr.track) return null;
  const at = clipEnd(a);
  const b = s.clips.find((c) => c.track === tr.track && c !== a && Math.abs(c.start - at) < 1e-3);
  return b ? { a, b, at } : null;
}
/** Remove transições órfãs e limita a duração ao tamanho dos clipes. */
export function fixTransitions(s: Sequence): Sequence {
  const list: Transition[] = [];
  for (const tr of s.transitions) {
    const p = transPair(s, tr); if (!p) continue;
    const max = Math.min(p.a.dur, p.b.dur) * 1.8;
    list.push(tr.dur > max ? { ...tr, dur: Math.max(0.1, max) } : tr);
  }
  return list.length === s.transitions.length && list.every((x, i) => x === s.transitions[i]) ? s : { ...s, transitions: list };
}
/** Faixa principal magnética: clipes encostados, sem buracos, a partir do zero. */
export function packTrack(s: Sequence, track: string): Sequence {
  const cl = s.clips.filter((c) => c.track === track).sort((a, b) => a.start - b.start);
  let t = 0; const moved = new Map<string, number>();
  for (const c of cl) { if (Math.abs(c.start - t) > 1e-6) moved.set(c.id, t); t += c.dur; }
  if (!moved.size) return s;
  return { ...s, clips: s.clips.map((c) => (moved.has(c.id) ? { ...c, start: moved.get(c.id)! } : c)) };
}
export const mainTrack = (s: Sequence) => [...s.tracks].reverse().find((t) => t.kind === "visual");

export const KIND_LABEL: Record<ClipKind, string> = {
  video: "Vídeo", image: "Imagem", audio: "Áudio", text: "Título", shape: "Forma", color: "Cor sólida", adjust: "Camada de ajuste",
};

export function clipLabel(c: Clip, media?: MediaItem): string {
  if (c.name) return c.name;
  if (c.kind === "text") return c.text?.text.split("\n")[0] || "Título";
  if (media) return media.name;
  return KIND_LABEL[c.kind];
}
