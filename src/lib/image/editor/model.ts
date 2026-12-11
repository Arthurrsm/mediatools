/**
 * Modelo do editor de imagens em camadas: tipos, desenho no canvas, geometria e testes de clique.
 * Todas as coordenadas estão em pixels do documento. Cada camada é uma caixa (x, y, w, h)
 * com rotação em torno do centro; formas, texto e imagens são desenhados dentro dela.
 */

export const ADJ = [
  { key: "brightness", label: "Brilho", min: 0, max: 200, def: 100, unit: "%" },
  { key: "contrast", label: "Contraste", min: 0, max: 200, def: 100, unit: "%" },
  { key: "saturate", label: "Saturação", min: 0, max: 300, def: 100, unit: "%" },
  { key: "blur", label: "Desfoque", min: 0, max: 20, def: 0, unit: "px" },
  { key: "grayscale", label: "Preto e branco", min: 0, max: 100, def: 0, unit: "%" },
  { key: "sepia", label: "Sépia", min: 0, max: 100, def: 0, unit: "%" },
] as const;
export type AdjKey = (typeof ADJ)[number]["key"];
export type Adjust = Record<AdjKey, number>;
export const DEFAULT_ADJ = Object.fromEntries(ADJ.map((a) => [a.key, a.def])) as Adjust;
export const filterString = (a: Adjust) =>
  ADJ.filter((d) => a[d.key] !== d.def).map((d) => (d.key === "blur" ? `blur(${a.blur}px)` : `${d.key}(${a[d.key]}%)`)).join(" ");

export const FONTS = [
  { value: "Impact, 'Arial Black', sans-serif", label: "Impact" },
  { value: "Arial, Helvetica, sans-serif", label: "Arial" },
  { value: "'Segoe UI', Roboto, sans-serif", label: "Sans" },
  { value: "Georgia, 'Times New Roman', serif", label: "Georgia" },
  { value: "'Courier New', monospace", label: "Courier" },
];

export type ShapeKind = "rect" | "ellipse" | "line" | "arrow";
export type LayerKind = ShapeKind | "text" | "image";

interface LayerBase {
  id: string;
  name: string;
  kind: LayerKind;
  x: number; y: number; w: number; h: number;
  rotation: number; // graus, em torno do centro
  flipX: boolean; flipY: boolean;
  opacity: number; // 0–100
  visible: boolean;
  locked: boolean;
  /** Máscara de recorte: a camada só aparece onde a camada de baixo (base do grupo) tem pixels. */
  clip: boolean;
  fill: string; fillOn: boolean;
  stroke: string; strokeOn: boolean; strokeW: number;
}
export interface ShapeLayer extends LayerBase { kind: ShapeKind; radius: number }
export interface TextLayer extends LayerBase { kind: "text"; text: string; font: string; size: number; bold: boolean; italic: boolean; align: CanvasTextAlign }
export interface ImageLayer extends LayerBase { kind: "image"; src: HTMLCanvasElement; adj: Adjust }
export type Layer = ShapeLayer | TextLayer | ImageLayer;

export interface Doc { w: number; h: number; bg: string | null; layers: Layer[] }

let seq = 0;
export const uid = () => `l${Date.now().toString(36)}${(seq++).toString(36)}`;

export const KIND_LABEL: Record<LayerKind, string> = { rect: "Retângulo", ellipse: "Elipse", line: "Linha", arrow: "Seta", text: "Texto", image: "Imagem" };

const base = (kind: LayerKind, name: string, x: number, y: number, w: number, h: number): LayerBase => ({
  id: uid(), name, kind, x, y, w, h, rotation: 0, flipX: false, flipY: false, opacity: 100, visible: true, locked: false, clip: false,
  fill: "#3b82f6", fillOn: true, stroke: "#ef4444", strokeOn: false, strokeW: 4,
});

export function newShape(kind: ShapeKind, x: number, y: number, w: number, h: number, style?: Partial<LayerBase>): ShapeLayer {
  const line = kind === "line" || kind === "arrow";
  return { ...base(kind, KIND_LABEL[kind], x, y, w, h), radius: 0, ...(line ? { fillOn: false, strokeOn: true, strokeW: 6 } : {}), ...style, kind } as ShapeLayer;
}

export function newImage(src: HTMLCanvasElement, name: string, x: number, y: number, w: number, h: number): ImageLayer {
  return { ...base("image", name, x, y, w, h), fillOn: false, kind: "image", src, adj: { ...DEFAULT_ADJ } };
}

export function newText(text: string, x: number, y: number, size: number): TextLayer {
  const t: TextLayer = { ...base("text", "Texto", x, y, 1, 1), kind: "text", text, font: FONTS[0].value, size, bold: true, italic: false, align: "center",
    fill: "#ffffff", fillOn: true, stroke: "#000000", strokeOn: true, strokeW: Math.max(1, Math.round(size / 16)) };
  return fitText(t, true);
}

// ── Texto ────────────────────────────────────────────────────────────────────
let measureCtx: CanvasRenderingContext2D | null = null;
const fontOf = (t: TextLayer) => `${t.italic ? "italic " : ""}${t.bold ? "700" : "400"} ${t.size}px ${t.font}`;
const LINE = 1.2;
/** Ajusta a caixa da camada de texto ao conteúdo (mantendo o centro). */
export function fitText(t: TextLayer, keepTopLeft = false): TextLayer {
  measureCtx ??= document.createElement("canvas").getContext("2d");
  const c = measureCtx!;
  c.font = fontOf(t);
  const lines = (t.text || " ").split("\n");
  const w = Math.max(...lines.map((l) => c.measureText(l || " ").width)) + (t.strokeOn ? t.strokeW * 2 : 0) + 4;
  const h = lines.length * t.size * LINE + (t.strokeOn ? t.strokeW * 2 : 0);
  if (keepTopLeft) return { ...t, w, h };
  return { ...t, x: t.x + (t.w - w) / 2, y: t.y + (t.h - h) / 2, w, h };
}

// ── Desenho ──────────────────────────────────────────────────────────────────
function shapePath(ctx: CanvasRenderingContext2D, l: Layer) {
  const { w, h } = l;
  ctx.beginPath();
  if (l.kind === "ellipse") ctx.ellipse(0, 0, Math.abs(w) / 2, Math.abs(h) / 2, 0, 0, Math.PI * 2);
  else if (l.kind === "rect") {
    const r = Math.min((l as ShapeLayer).radius, Math.abs(w) / 2, Math.abs(h) / 2);
    if (r > 0) ctx.roundRect(-w / 2, -h / 2, w, h, r); else ctx.rect(-w / 2, -h / 2, w, h);
  }
}

function drawLayer(ctx: CanvasRenderingContext2D, l: Layer) {
  if (!l.visible) return;
  ctx.save();
  ctx.globalAlpha *= l.opacity / 100;
  ctx.translate(l.x + l.w / 2, l.y + l.h / 2);
  ctx.rotate((l.rotation * Math.PI) / 180);
  ctx.scale(l.flipX ? -1 : 1, l.flipY ? -1 : 1);
  ctx.lineJoin = "round"; ctx.lineCap = "round";
  if (l.kind === "image") {
    const f = filterString(l.adj);
    if (f) ctx.filter = f;
    ctx.drawImage(l.src, -l.w / 2, -l.h / 2, l.w, l.h);
    ctx.filter = "none";
    if (l.strokeOn && l.strokeW > 0) { ctx.strokeStyle = l.stroke; ctx.lineWidth = l.strokeW; ctx.strokeRect(-l.w / 2, -l.h / 2, l.w, l.h); }
  } else if (l.kind === "text") {
    ctx.font = fontOf(l);
    ctx.textBaseline = "middle";
    ctx.textAlign = l.align;
    const lines = l.text.split("\n");
    const pad = l.strokeOn ? l.strokeW : 0;
    const x = l.align === "left" ? -l.w / 2 + pad + 2 : l.align === "right" ? l.w / 2 - pad - 2 : 0;
    lines.forEach((line, i) => {
      const y = -l.h / 2 + pad + l.size * LINE * (i + 0.5);
      if (l.strokeOn && l.strokeW > 0) { ctx.strokeStyle = l.stroke; ctx.lineWidth = l.strokeW * 2; ctx.strokeText(line, x, y); }
      if (l.fillOn) { ctx.fillStyle = l.fill; ctx.fillText(line, x, y); }
    });
  } else if (l.kind === "line" || l.kind === "arrow") {
    const x1 = -l.w / 2, y1 = -l.h / 2, x2 = l.w / 2, y2 = l.h / 2;
    const sw = Math.max(1, l.strokeW);
    ctx.strokeStyle = l.stroke; ctx.fillStyle = l.stroke; ctx.lineWidth = sw;
    const ang = Math.atan2(y2 - y1, x2 - x1), head = Math.max(10, sw * 3.5);
    const ex = l.kind === "arrow" ? x2 - Math.cos(ang) * head * 0.8 : x2, ey = l.kind === "arrow" ? y2 - Math.sin(ang) * head * 0.8 : y2;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(ex, ey); ctx.stroke();
    if (l.kind === "arrow") {
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - Math.cos(ang - 0.45) * head, y2 - Math.sin(ang - 0.45) * head);
      ctx.lineTo(x2 - Math.cos(ang + 0.45) * head, y2 - Math.sin(ang + 0.45) * head);
      ctx.closePath(); ctx.fill();
    }
  } else {
    shapePath(ctx, l);
    if (l.fillOn) { ctx.fillStyle = l.fill; ctx.fill(); }
    if (l.strokeOn && l.strokeW > 0) { ctx.strokeStyle = l.stroke; ctx.lineWidth = l.strokeW; ctx.stroke(); }
  }
  ctx.restore();
}

/** Grupos de máscara: uma camada base seguida das camadas marcadas como "clip" logo acima dela. */
export function groups(layers: Layer[]): Layer[][] {
  const out: Layer[][] = [];
  for (const l of layers) {
    if (l.clip && out.length) out[out.length - 1].push(l);
    else out.push([l]);
  }
  return out;
}

let scratch: HTMLCanvasElement | null = null;
/** Desenha o documento inteiro (fundo + camadas com máscaras) em ctx, já na escala do documento. */
export function renderDoc(ctx: CanvasRenderingContext2D, doc: Doc, opts: { bgFallback?: string } = {}) {
  ctx.save();
  ctx.clearRect(0, 0, doc.w, doc.h);
  const bg = doc.bg ?? opts.bgFallback;
  if (bg) { ctx.fillStyle = bg; ctx.fillRect(0, 0, doc.w, doc.h); }
  for (const g of groups(doc.layers)) {
    if (g.length === 1) { drawLayer(ctx, g[0]); continue; }
    if (!g[0].visible) continue;
    scratch ??= document.createElement("canvas");
    if (scratch.width !== doc.w || scratch.height !== doc.h) { scratch.width = doc.w; scratch.height = doc.h; }
    const s = scratch.getContext("2d")!;
    s.save(); s.setTransform(1, 0, 0, 1, 0, 0); s.globalCompositeOperation = "source-over"; s.clearRect(0, 0, doc.w, doc.h);
    drawLayer(s, g[0]);
    s.globalCompositeOperation = "source-atop";
    for (const l of g.slice(1)) drawLayer(s, l);
    s.restore();
    ctx.drawImage(scratch, 0, 0);
  }
  ctx.restore();
}

export function renderToCanvas(doc: Doc, bgFallback?: string): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = doc.w; c.height = doc.h;
  renderDoc(c.getContext("2d")!, doc, { bgFallback });
  return c;
}

// ── Geometria ────────────────────────────────────────────────────────────────
export interface Pt { x: number; y: number }
export const center = (l: Pick<Layer, "x" | "y" | "w" | "h">): Pt => ({ x: l.x + l.w / 2, y: l.y + l.h / 2 });
export const rotatePt = (p: Pt, deg: number): Pt => {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
};
/** Ponto do documento → coordenadas locais da camada (origem no centro, sem rotação/espelho). */
export function toLocal(l: Layer, p: Pt): Pt {
  const c = center(l);
  const r = rotatePt({ x: p.x - c.x, y: p.y - c.y }, -l.rotation);
  return { x: l.flipX ? -r.x : r.x, y: l.flipY ? -r.y : r.y };
}

function distToSegment(p: Pt, a: Pt, b: Pt) {
  const dx = b.x - a.x, dy = b.y - a.y, len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** A camada visível e destravada mais acima no ponto p (tol = tolerância em px do documento). */
export function hitTest(layers: Layer[], p: Pt, tol: number): Layer | null {
  for (let i = layers.length - 1; i >= 0; i--) {
    const l = layers[i];
    if (!l.visible || l.locked) continue;
    const q = toLocal(l, p);
    if (l.kind === "line" || l.kind === "arrow") {
      if (distToSegment(q, { x: -l.w / 2, y: -l.h / 2 }, { x: l.w / 2, y: l.h / 2 }) <= Math.max(l.strokeW / 2, 0) + tol) return l;
      continue;
    }
    if (Math.abs(q.x) <= Math.abs(l.w) / 2 + tol && Math.abs(q.y) <= Math.abs(l.h) / 2 + tol) return l;
  }
  return null;
}

/** Caixa alinhada aos eixos que contém a camada (para encaixe nas guias). */
export function bounds(l: Layer) {
  const c = center(l);
  const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => rotatePt({ x: (sx * l.w) / 2, y: (sy * l.h) / 2 }, l.rotation));
  const xs = pts.map((p) => p.x + c.x), ys = pts.map((p) => p.y + c.y);
  return { x1: Math.min(...xs), y1: Math.min(...ys), x2: Math.max(...xs), y2: Math.max(...ys) };
}

// ── Transformações do documento inteiro ──────────────────────────────────────
const scaleLayer = (l: Layer, sx: number, sy: number): Layer => {
  const s = Math.sqrt(sx * sy);
  const out = { ...l, x: l.x * sx, y: l.y * sy, w: l.w * sx, h: l.h * sy, strokeW: Math.max(0, Math.round(l.strokeW * s * 10) / 10) } as Layer;
  if (out.kind === "text") { out.size = Math.max(4, Math.round(out.size * s)); return out; }
  if (out.kind === "rect") out.radius = Math.round(out.radius * s);
  return out;
};
export const scaleDoc = (d: Doc, w: number, h: number): Doc => ({ ...d, w, h, layers: d.layers.map((l) => scaleLayer(l, w / d.w, h / d.h)) });

export function rotateDoc(d: Doc, dir: 1 | -1): Doc {
  return {
    ...d, w: d.h, h: d.w,
    layers: d.layers.map((l) => {
      const c = center(l);
      const n = dir === 1 ? { x: d.h - c.y, y: c.x } : { x: c.y, y: d.w - c.x };
      return { ...l, x: n.x - l.w / 2, y: n.y - l.h / 2, rotation: norm(l.rotation + 90 * dir) };
    }),
  };
}
export function flipDoc(d: Doc, horizontal: boolean): Doc {
  return {
    ...d,
    layers: d.layers.map((l) => {
      const c = center(l);
      return horizontal
        ? { ...l, x: d.w - c.x - l.w / 2, flipX: !l.flipX, rotation: norm(-l.rotation) }
        : { ...l, y: d.h - c.y - l.h / 2, flipY: !l.flipY, rotation: norm(-l.rotation) };
    }),
  };
}
export const cropDoc = (d: Doc, x: number, y: number, w: number, h: number): Doc =>
  ({ ...d, w, h, layers: d.layers.map((l) => ({ ...l, x: l.x - x, y: l.y - y })) });

export const norm = (deg: number) => { let r = deg % 360; if (r > 180) r -= 360; if (r <= -180) r += 360; return Math.round(r * 100) / 100; };
