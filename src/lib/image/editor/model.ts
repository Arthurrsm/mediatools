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

export type ShapeKind = "rect" | "ellipse" | "triangle" | "star" | "line" | "arrow";
export type LayerKind = ShapeKind | "text" | "image" | "brush" | "group";

// ── Modos de mesclagem e efeitos de camada (estilo de camada do Photoshop) ──
export type Blend = GlobalCompositeOperation;
export const BLENDS: { value: Blend; label: string }[] = [
  { value: "source-over", label: "Normal" },
  { value: "multiply", label: "Multiplicação" },
  { value: "screen", label: "Tela" },
  { value: "overlay", label: "Sobrepor" },
  { value: "darken", label: "Escurecer" },
  { value: "lighten", label: "Clarear" },
  { value: "color-dodge", label: "Subexposição de cores" },
  { value: "color-burn", label: "Superexposição de cores" },
  { value: "hard-light", label: "Luz direta" },
  { value: "soft-light", label: "Luz indireta" },
  { value: "difference", label: "Diferença" },
  { value: "exclusion", label: "Exclusão" },
  { value: "hue", label: "Matiz" },
  { value: "saturation", label: "Saturação" },
  { value: "color", label: "Cor" },
  { value: "luminosity", label: "Luminosidade" },
];
export interface ShadowFx { on: boolean; color: string; opacity: number; angle: number; distance: number; size: number }
export interface GlowFx { on: boolean; color: string; opacity: number; size: number }
export interface StrokeFx { on: boolean; color: string; opacity: number; size: number }
export interface OverlayFx { on: boolean; type: "color" | "gradient"; color: string; color2: string; angle: number; opacity: number }
export interface Fx { shadow: ShadowFx; inner: ShadowFx; glow: GlowFx; stroke: StrokeFx; overlay: OverlayFx }
export const DEFAULT_FX: Fx = {
  shadow: { on: false, color: "#000000", opacity: 75, angle: 120, distance: 10, size: 10 },
  inner: { on: false, color: "#000000", opacity: 75, angle: 120, distance: 5, size: 5 },
  glow: { on: false, color: "#ffee88", opacity: 75, size: 15 },
  stroke: { on: false, color: "#000000", opacity: 100, size: 3 },
  overlay: { on: false, type: "color", color: "#ff0000", color2: "#0000ff", angle: 90, opacity: 100 },
};
export const hasFx = (l: { fx?: Fx | null }) => !!l.fx && (l.fx.shadow.on || l.fx.inner.on || l.fx.glow.on || l.fx.stroke.on || l.fx.overlay.on);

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
  /** Máscara da camada (branco/opaco = visível), cobrindo a caixa da camada. Pintada com a borracha. */
  mask?: HTMLCanvasElement | null;
  /** Grupo ao qual a camada pertence (id de uma camada "group"), ou nenhum. */
  parent?: string | null;
  /** Modo de mesclagem (padrão: normal). */
  blend?: Blend;
  /** Estilo de camada: sombra, brilho, contorno, sobreposição. */
  fx?: Fx | null;
}
export interface ShapeLayer extends LayerBase { kind: ShapeKind; radius: number }
export interface TextLayer extends LayerBase { kind: "text"; text: string; font: string; size: number; bold: boolean; italic: boolean; align: CanvasTextAlign }
export interface ImageLayer extends LayerBase { kind: "image"; src: HTMLCanvasElement; adj: Adjust }
/** Traço do pincel: pontos normalizados (0–1) dentro da caixa, para acompanhar o redimensionamento. */
export interface BrushLayer extends LayerBase { kind: "brush"; pts: number[] }
/** Grupo: a caixa é sempre a união dos filhos (recalculada por fixGroups). */
export interface GroupLayer extends LayerBase { kind: "group" }
export type Layer = ShapeLayer | TextLayer | ImageLayer | BrushLayer | GroupLayer;

export interface Doc { w: number; h: number; bg: string | null; layers: Layer[] }

let seq = 0;
export const uid = () => `l${Date.now().toString(36)}${(seq++).toString(36)}`;

export const KIND_LABEL: Record<LayerKind, string> = {
  rect: "Retângulo", ellipse: "Elipse", triangle: "Triângulo", star: "Estrela", line: "Linha", arrow: "Seta", text: "Texto", image: "Imagem", brush: "Pincel", group: "Grupo",
};
export const isLineKind = (k: LayerKind) => k === "line" || k === "arrow" || k === "brush";

const base = (kind: LayerKind, name: string, x: number, y: number, w: number, h: number): LayerBase => ({
  id: uid(), name, kind, x, y, w, h, rotation: 0, flipX: false, flipY: false, opacity: 100, visible: true, locked: false, clip: false,
  fill: "#3b82f6", fillOn: true, stroke: "#ef4444", strokeOn: false, strokeW: 4,
});

export function newShape(kind: ShapeKind, x: number, y: number, w: number, h: number, style?: Partial<LayerBase>): ShapeLayer {
  const line = kind === "line" || kind === "arrow";
  return { ...base(kind, KIND_LABEL[kind], x, y, w, h), radius: 0, ...(line ? { fillOn: false, strokeOn: true, strokeW: 6 } : {}), ...style, kind } as ShapeLayer;
}

/** Cria um traço de pincel a partir de pontos no documento (x0, y0, x1, y1, …). */
export function newBrush(docPts: number[], color: string, size: number, opacity: number): BrushLayer {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (let i = 0; i < docPts.length; i += 2) { x1 = Math.min(x1, docPts[i]); x2 = Math.max(x2, docPts[i]); y1 = Math.min(y1, docPts[i + 1]); y2 = Math.max(y2, docPts[i + 1]); }
  const pad = size / 2 + 1;
  const x = x1 - pad, y = y1 - pad, w = x2 - x1 + pad * 2, h = y2 - y1 + pad * 2;
  const pts = docPts.map((v, i) => (i % 2 === 0 ? (v - x) / w : (v - y) / h));
  return { ...base("brush", "Pincel", x, y, w, h), kind: "brush", pts, fillOn: false, stroke: color, strokeOn: true, strokeW: size, opacity };
}

export function newImage(src: HTMLCanvasElement, name: string, x: number, y: number, w: number, h: number): ImageLayer {
  return { ...base("image", name, x, y, w, h), fillOn: false, kind: "image", src, adj: { ...DEFAULT_ADJ } };
}

export function newGroup(name = "Grupo"): GroupLayer {
  return { ...base("group", name, 0, 0, 1, 1), kind: "group", fillOn: false };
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
  else if (l.kind === "triangle") { ctx.moveTo(0, -h / 2); ctx.lineTo(w / 2, h / 2); ctx.lineTo(-w / 2, h / 2); ctx.closePath(); }
  else if (l.kind === "star") {
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 === 0 ? 0.5 : 0.2;
      const px = Math.cos(a) * r * w, py = Math.sin(a) * r * h + h * 0.05;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }
  else if (l.kind === "rect") {
    const r = Math.min((l as ShapeLayer).radius, Math.abs(w) / 2, Math.abs(h) / 2);
    if (r > 0) ctx.roundRect(-w / 2, -h / 2, w, h, r); else ctx.rect(-w / 2, -h / 2, w, h);
  }
}

let layerScratch: HTMLCanvasElement | null = null;
function drawLayer(ctx: CanvasRenderingContext2D, l: Layer) {
  if (!l.visible || l.kind === "group") return;
  ctx.save();
  ctx.globalAlpha *= l.opacity / 100;
  ctx.translate(l.x + l.w / 2, l.y + l.h / 2);
  ctx.rotate((l.rotation * Math.PI) / 180);
  ctx.scale(l.flipX ? -1 : 1, l.flipY ? -1 : 1);
  if (l.mask && l.w > 0 && l.h > 0) {
    // Desenha a camada numa tela auxiliar do tamanho da máscara e recorta pela máscara
    const m = l.mask;
    layerScratch ??= document.createElement("canvas");
    const s = layerScratch;
    if (s.width !== m.width || s.height !== m.height) { s.width = m.width; s.height = m.height; }
    const sc = s.getContext("2d")!;
    sc.save();
    sc.setTransform(1, 0, 0, 1, 0, 0);
    sc.globalCompositeOperation = "source-over"; sc.globalAlpha = 1;
    sc.clearRect(0, 0, s.width, s.height);
    sc.setTransform(m.width / l.w, 0, 0, m.height / l.h, m.width / 2, m.height / 2);
    drawContent(sc, l);
    sc.setTransform(1, 0, 0, 1, 0, 0);
    sc.globalCompositeOperation = "destination-in";
    sc.drawImage(m, 0, 0);
    sc.restore();
    ctx.drawImage(s, -l.w / 2, -l.h / 2, l.w, l.h);
  } else drawContent(ctx, l);
  ctx.restore();
}

/** Desenha o conteúdo da camada nas coordenadas locais (origem no centro da caixa). */
function drawContent(ctx: CanvasRenderingContext2D, l: Layer) {
  ctx.lineJoin = "round"; ctx.lineCap = "round";
  if (l.kind === "brush") {
    const p = l.pts;
    ctx.strokeStyle = l.stroke; ctx.lineWidth = Math.max(1, l.strokeW);
    ctx.beginPath();
    const X = (i: number) => -l.w / 2 + p[i] * l.w, Y = (i: number) => -l.h / 2 + p[i + 1] * l.h;
    ctx.moveTo(X(0), Y(0));
    if (p.length === 2) ctx.lineTo(X(0) + 0.01, Y(0));
    // curva suave pelos pontos médios
    for (let i = 2; i < p.length - 2; i += 2) ctx.quadraticCurveTo(X(i), Y(i), (X(i) + X(i + 2)) / 2, (Y(i) + Y(i + 2)) / 2);
    if (p.length > 2) ctx.lineTo(X(p.length - 2), Y(p.length - 2));
    ctx.stroke();
  } else if (l.kind === "image") {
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
}

// ── Árvore de camadas (grupos) ───────────────────────────────────────────────
const pid = (l: Layer) => l.parent ?? null;
/** Filhos diretos de um grupo (ou do documento, com null), na ordem de desenho (de baixo para cima). */
export const kidsOf = (layers: Layer[], parent: string | null) => layers.filter((l) => pid(l) === parent);
/** Todos os descendentes de um grupo. */
export function descendants(layers: Layer[], id: string): Layer[] {
  const out: Layer[] = [];
  const walk = (p: string) => { for (const l of layers) if (l.parent === p) { out.push(l); if (l.kind === "group") walk(l.id); } };
  walk(id);
  return out;
}
/** Grupos que contêm a camada, do mais próximo ao mais externo. */
export function ancestors(layers: Layer[], l: Layer): Layer[] {
  const byId = new Map(layers.map((x) => [x.id, x]));
  const out: Layer[] = [];
  let p = l.parent, guard = 0;
  while (p && guard++ < 64) { const g = byId.get(p); if (!g) break; out.push(g); p = g.parent; }
  return out;
}
/** Camadas (sem os grupos) na ordem real de desenho. */
export function paintOrder(layers: Layer[]): Layer[] {
  const out: Layer[] = [];
  const walk = (p: string | null) => { for (const l of kidsOf(layers, p)) { if (l.kind === "group") walk(l.id); else out.push(l); } };
  walk(null);
  return out;
}
/** Recalcula a caixa de cada grupo (união dos filhos) e solta camadas cujo grupo não existe mais. */
export function fixGroups(layers: Layer[]): Layer[] {
  if (!layers.some((l) => l.kind === "group" || l.parent)) return layers;
  const ids = new Set(layers.map((l) => l.id));
  let ls = layers.map((l) => (l.parent && !ids.has(l.parent) ? { ...l, parent: null } : l));
  const boxes = new Map<string, { x1: number; y1: number; x2: number; y2: number } | null>();
  const boxOf = (g: Layer): { x1: number; y1: number; x2: number; y2: number } | null => {
    if (boxes.has(g.id)) return boxes.get(g.id)!;
    boxes.set(g.id, null); // evita ciclos
    let b: { x1: number; y1: number; x2: number; y2: number } | null = null;
    for (const k of ls) {
      if (k.parent !== g.id) continue;
      const kb = k.kind === "group" ? boxOf(k) : bounds(k);
      if (!kb) continue;
      b = b ? { x1: Math.min(b.x1, kb.x1), y1: Math.min(b.y1, kb.y1), x2: Math.max(b.x2, kb.x2), y2: Math.max(b.y2, kb.y2) } : kb;
    }
    boxes.set(g.id, b);
    return b;
  };
  ls = ls.map((l) => {
    if (l.kind !== "group") return l;
    const b = boxOf(l);
    if (!b) return l.rotation || l.flipX || l.flipY ? { ...l, rotation: 0, flipX: false, flipY: false } : l;
    const n = { x: b.x1, y: b.y1, w: Math.max(1, b.x2 - b.x1), h: Math.max(1, b.y2 - b.y1) };
    return l.x === n.x && l.y === n.y && l.w === n.w && l.h === n.h && !l.rotation && !l.flipX && !l.flipY ? l : { ...l, ...n, rotation: 0, flipX: false, flipY: false };
  });
  return ls;
}

/** Máscaras de recorte: uma camada base seguida das camadas marcadas como "clip" logo acima dela (entre irmãs). */
export function groups(layers: Layer[]): Layer[][] {
  const out: Layer[][] = [];
  for (const l of layers) {
    if (l.clip && out.length) out[out.length - 1].push(l);
    else out.push([l]);
  }
  return out;
}

// Telas auxiliares reaproveitadas
const pool: HTMLCanvasElement[] = [];
function acquire(w: number, h: number) {
  const c = pool.pop() ?? document.createElement("canvas");
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  const x = c.getContext("2d")!;
  x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = "source-over"; x.filter = "none";
  x.shadowColor = "transparent"; x.shadowBlur = 0; x.shadowOffsetX = 0; x.shadowOffsetY = 0;
  x.clearRect(0, 0, w, h);
  return c;
}
const release = (...cs: HTMLCanvasElement[]) => { for (const c of cs) if (pool.length < 12 && !pool.includes(c)) pool.push(c); };

export function hexA(hex: string, a: number) {
  const n = parseInt(hex.replace("#", "").padEnd(6, "0").slice(0, 6), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Math.max(0, Math.min(1, a))})`;
}
function tint(src: HTMLCanvasElement, color: string) {
  const c = acquire(src.width, src.height), x = c.getContext("2d")!;
  x.drawImage(src, 0, 0);
  x.globalCompositeOperation = "source-in"; x.fillStyle = color; x.fillRect(0, 0, c.width, c.height);
  return c;
}
/** Dilata a silhueta em r px (somas sucessivas de discos pequenos). */
function dilate(src: HTMLCanvasElement, r: number) {
  let cur = src, owned = false;
  let done = 0, step = 1;
  while (done < r - 0.01) {
    const s = Math.min(step, r - done);
    const nxt = acquire(src.width, src.height), x = nxt.getContext("2d")!;
    x.drawImage(cur, 0, 0);
    for (let i = 0; i < 16; i++) { const a = (i * Math.PI) / 8; x.drawImage(cur, Math.cos(a) * s, Math.sin(a) * s); }
    if (owned) release(cur);
    cur = nxt; owned = true; done += s; step = Math.min(step * 2, 32);
  }
  return cur;
}
const BIG = 20000;
/** Desenha só a sombra (desfocada) da silhueta de src, deslocada por (dx, dy). */
function shadowOf(x: CanvasRenderingContext2D, src: HTMLCanvasElement, color: string, blur: number, dx: number, dy: number) {
  x.save();
  x.shadowColor = color; x.shadowBlur = blur; x.shadowOffsetX = BIG + dx; x.shadowOffsetY = dy;
  x.drawImage(src, -BIG, 0);
  x.restore();
}
export function fxMargin(fx?: Fx | null) {
  if (!fx) return 0;
  const st = fx.stroke.on ? fx.stroke.size : 0;
  const sh = fx.shadow.on ? fx.shadow.distance + fx.shadow.size * 1.5 : 0;
  const gl = fx.glow.on ? fx.glow.size * 1.5 : 0;
  return Math.ceil(st + Math.max(sh, gl) + 2);
}
/** Aplica o estilo de camada a uma tela com o conteúdo da camada. Devolve uma tela nova. */
function applyFx(src: HTMLCanvasElement, fx: Fx) {
  const w = src.width, h = src.height;
  const content = acquire(w, h), cx = content.getContext("2d")!;
  cx.drawImage(src, 0, 0);
  if (fx.overlay.on) {
    cx.save(); cx.globalCompositeOperation = "source-atop"; cx.globalAlpha = fx.overlay.opacity / 100;
    if (fx.overlay.type === "gradient") {
      const a = (fx.overlay.angle * Math.PI) / 180, r = Math.hypot(w, h) / 2;
      const g = cx.createLinearGradient(w / 2 - Math.cos(a) * r, h / 2 + Math.sin(a) * r, w / 2 + Math.cos(a) * r, h / 2 - Math.sin(a) * r);
      g.addColorStop(0, fx.overlay.color); g.addColorStop(1, fx.overlay.color2);
      cx.fillStyle = g;
    } else cx.fillStyle = fx.overlay.color;
    cx.fillRect(0, 0, w, h); cx.restore();
  }
  if (fx.inner.on) {
    const a = (fx.inner.angle * Math.PI) / 180, dx = -Math.cos(a) * fx.inner.distance, dy = Math.sin(a) * fx.inner.distance;
    const I = acquire(w, h), ix = I.getContext("2d")!;
    ix.fillStyle = "#000"; ix.fillRect(0, 0, w, h);
    ix.globalCompositeOperation = "destination-out"; ix.drawImage(src, dx, dy);
    const J = acquire(w, h), jx = J.getContext("2d")!;
    shadowOf(jx, I, hexA(fx.inner.color, 1), fx.inner.size, 0, 0);
    if (fx.inner.size < 0.5) jx.drawImage(tint(I, fx.inner.color), 0, 0);
    jx.globalCompositeOperation = "destination-in"; jx.drawImage(src, 0, 0);
    cx.save(); cx.globalCompositeOperation = "source-atop"; cx.globalAlpha = fx.inner.opacity / 100; cx.drawImage(J, 0, 0); cx.restore();
    release(I, J);
  }
  let body = content;
  if (fx.stroke.on && fx.stroke.size > 0) {
    const t = tint(src, fx.stroke.color);
    const ring = dilate(t, fx.stroke.size);
    body = acquire(w, h);
    const bx = body.getContext("2d")!;
    bx.globalAlpha = fx.stroke.opacity / 100; bx.drawImage(ring, 0, 0); bx.globalAlpha = 1;
    bx.drawImage(content, 0, 0);
    release(t, ring, content);
  }
  const out = acquire(w, h), ox = out.getContext("2d")!;
  if (fx.shadow.on) {
    const a = (fx.shadow.angle * Math.PI) / 180;
    shadowOf(ox, body, hexA(fx.shadow.color, fx.shadow.opacity / 100), fx.shadow.size, -Math.cos(a) * fx.shadow.distance, Math.sin(a) * fx.shadow.distance);
  }
  if (fx.glow.on) {
    shadowOf(ox, body, hexA(fx.glow.color, fx.glow.opacity / 100), fx.glow.size, 0, 0);
    shadowOf(ox, body, hexA(fx.glow.color, fx.glow.opacity / 200), fx.glow.size / 2, 0, 0);
  }
  ox.drawImage(body, 0, 0);
  release(body);
  return out;
}

const isPlain = (l: Layer) => !hasFx(l) && (l.blend ?? "source-over") === "source-over" && (l.kind !== "group" || l.opacity >= 100);
function drawNode(ctx: CanvasRenderingContext2D, all: Layer[], l: Layer, fullOpacity: boolean) {
  if (!l.visible) return;
  if (l.kind === "group") {
    if (!fullOpacity && l.opacity < 100) { ctx.save(); ctx.globalAlpha *= l.opacity / 100; renderSiblings(ctx, all, kidsOf(all, l.id)); ctx.restore(); }
    else renderSiblings(ctx, all, kidsOf(all, l.id));
  } else drawLayer(ctx, fullOpacity ? { ...l, opacity: 100 } : l);
}
function renderSiblings(ctx: CanvasRenderingContext2D, all: Layer[], sibs: Layer[]) {
  for (const cl of groups(sibs)) renderCluster(ctx, all, cl);
}
function renderCluster(ctx: CanvasRenderingContext2D, all: Layer[], cl: Layer[]) {
  const base = cl[0];
  if (!base.visible) return;
  if (cl.length === 1 && isPlain(base)) { drawNode(ctx, all, base, false); return; }
  // Região de trabalho: a caixa da camada mais a margem dos efeitos, dentro da tela
  const t = ctx.getTransform();
  const W = ctx.canvas.width, H = ctx.canvas.height;
  const m = fxMargin(base.fx);
  const b = bounds(base);
  // cantos da região em pixels da tela de destino
  const corners = [[b.x1 - m, b.y1 - m], [b.x2 + m, b.y1 - m], [b.x2 + m, b.y2 + m], [b.x1 - m, b.y2 + m]].map(([x, y]) => t.transformPoint(new DOMPoint(x, y)));
  const rx1 = Math.max(0, Math.floor(Math.min(...corners.map((p) => p.x)))), ry1 = Math.max(0, Math.floor(Math.min(...corners.map((p) => p.y))));
  const rx2 = Math.min(W, Math.ceil(Math.max(...corners.map((p) => p.x)))), ry2 = Math.min(H, Math.ceil(Math.max(...corners.map((p) => p.y))));
  if (rx2 <= rx1 || ry2 <= ry1) return;
  const c = acquire(rx2 - rx1, ry2 - ry1), x = c.getContext("2d")!;
  x.setTransform(t.a, t.b, t.c, t.d, t.e - rx1, t.f - ry1);
  drawNode(x, all, base, true);
  for (const k of cl.slice(1)) { x.globalCompositeOperation = "source-atop"; drawNode(x, all, k, false); }
  x.globalCompositeOperation = "source-over";
  const out = hasFx(base) ? applyFx(c, scaleFx(base.fx!, Math.hypot(t.a, t.b))) : c;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha *= base.opacity / 100;
  ctx.globalCompositeOperation = base.blend ?? "source-over";
  ctx.drawImage(out, rx1, ry1);
  ctx.restore();
  release(c);
  if (out !== c) release(out);
}
/** Os efeitos são medidos em px do documento: ajusta à escala de desenho. */
function scaleFx(fx: Fx, k: number): Fx {
  if (Math.abs(k - 1) < 1e-3) return fx;
  return {
    ...fx,
    shadow: { ...fx.shadow, distance: fx.shadow.distance * k, size: fx.shadow.size * k },
    inner: { ...fx.inner, distance: fx.inner.distance * k, size: fx.inner.size * k },
    glow: { ...fx.glow, size: fx.glow.size * k },
    stroke: { ...fx.stroke, size: fx.stroke.size * k },
  };
}

/** Desenha o documento inteiro (fundo + camadas, grupos, máscaras e efeitos) em ctx, já na escala do documento. */
export function renderDoc(ctx: CanvasRenderingContext2D, doc: Doc, opts: { bgFallback?: string } = {}) {
  ctx.save();
  ctx.clearRect(0, 0, doc.w, doc.h);
  const bg = doc.bg ?? opts.bgFallback;
  if (bg) { ctx.fillStyle = bg; ctx.fillRect(0, 0, doc.w, doc.h); }
  renderSiblings(ctx, doc.layers, kidsOf(doc.layers, null));
  ctx.restore();
}
/** Desenha só algumas camadas (com seus grupos) numa tela do tamanho do documento, sem fundo. */
export function renderLayers(doc: Doc, layers: Layer[]): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = doc.w; c.height = doc.h;
  const x = c.getContext("2d")!;
  renderSiblings(x, layers, kidsOf(layers, null));
  return c;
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
export function hitTest(layers: Layer[], p: Pt, tol: number, includeLocked = false): Layer | null {
  const order = paintOrder(layers);
  for (let i = order.length - 1; i >= 0; i--) {
    const l = order[i];
    if (!l.visible || (l.locked && !includeLocked)) continue;
    const anc = ancestors(layers, l);
    if (anc.some((g) => !g.visible || (g.locked && !includeLocked))) continue;
    const q = toLocal(l, p);
    if (l.kind === "line" || l.kind === "arrow") {
      if (distToSegment(q, { x: -l.w / 2, y: -l.h / 2 }, { x: l.w / 2, y: l.h / 2 }) <= Math.max(l.strokeW / 2, 0) + tol) return l;
      continue;
    }
    if (l.kind === "brush") {
      const p = l.pts, r = l.strokeW / 2 + tol;
      const P = (i: number) => ({ x: -l.w / 2 + p[i] * l.w, y: -l.h / 2 + p[i + 1] * l.h });
      if (p.length === 2 && Math.hypot(q.x - P(0).x, q.y - P(0).y) <= r) return l;
      for (let i = 0; i < p.length - 2; i += 2) if (distToSegment(q, P(i), P(i + 2)) <= r) return l;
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

// ── Máscara da camada ────────────────────────────────────────────────────────
/** Tamanho da máscara de uma camada: a resolução da imagem, ou a caixa (até 2048 px). */
export function maskSize(l: Layer) {
  if (l.kind === "image") return { w: l.src.width, h: l.src.height };
  const k = Math.min(1, 2048 / Math.max(l.w, l.h, 1));
  return { w: Math.max(1, Math.round(l.w * k)), h: Math.max(1, Math.round(l.h * k)) };
}
/** Cópia da máscara (ou uma nova, toda visível): as edições nunca alteram uma máscara já gravada no histórico. */
export function cloneMask(l: Layer): HTMLCanvasElement {
  const { w, h } = l.mask ? { w: l.mask.width, h: l.mask.height } : maskSize(l);
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const x = c.getContext("2d")!;
  if (l.mask) x.drawImage(l.mask, 0, 0);
  else { x.fillStyle = "#fff"; x.fillRect(0, 0, w, h); }
  return c;
}
/** Pinta um segmento na máscara: "erase" esconde, "restore" mostra de novo. size em px do documento. */
export function paintMask(mask: HTMLCanvasElement, l: Layer, a: Pt, b: Pt, size: number, mode: "erase" | "restore", hardness = 1) {
  const x = mask.getContext("2d")!;
  const sx = mask.width / Math.max(1e-6, l.w), sy = mask.height / Math.max(1e-6, l.h);
  const toM = (p: Pt) => { const q = toLocal(l, p); return { x: (q.x + l.w / 2) * sx, y: (q.y + l.h / 2) * sy }; };
  const A = toM(a), B = toM(b);
  const r = Math.max(0.5, (size / 2) * (sx + sy) / 2);
  x.save();
  x.globalCompositeOperation = mode === "erase" ? "destination-out" : "source-over";
  const steps = Math.max(1, Math.ceil(Math.hypot(B.x - A.x, B.y - A.y) / Math.max(1, r / 3)));
  for (let i = 0; i <= steps; i++) {
    const px = A.x + ((B.x - A.x) * i) / steps, py = A.y + ((B.y - A.y) * i) / steps;
    const g = x.createRadialGradient(px, py, r * hardness * 0.999, px, py, r);
    g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(1, "rgba(255,255,255,0)");
    x.fillStyle = hardness >= 1 ? "#fff" : g;
    x.beginPath(); x.arc(px, py, r, 0, Math.PI * 2); x.fill();
  }
  x.restore();
}
/** Máscara a partir de um canal alfa (ex.: resultado da remoção de fundo). */
export function maskFromAlpha(alpha: Uint8Array | Uint8ClampedArray, w: number, h: number, channels = 1): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const x = c.getContext("2d")!;
  const img = x.createImageData(w, h);
  for (let i = 0, j = channels - 1; i < w * h; i++, j += channels) {
    img.data[i * 4] = 255; img.data[i * 4 + 1] = 255; img.data[i * 4 + 2] = 255; img.data[i * 4 + 3] = alpha[j];
  }
  x.putImageData(img, 0, 0);
  return c;
}
export function invertMask(l: Layer): HTMLCanvasElement {
  const m = cloneMask(l);
  const x = m.getContext("2d")!;
  const d = x.getImageData(0, 0, m.width, m.height);
  for (let i = 3; i < d.data.length; i += 4) d.data[i] = 255 - d.data[i];
  x.putImageData(d, 0, 0);
  return m;
}
/** Grava a máscara na imagem (a imagem fica com transparência e a camada sem máscara). */
export function bakeImageMask(l: ImageLayer): ImageLayer {
  if (!l.mask) return l;
  const c = document.createElement("canvas");
  c.width = l.src.width; c.height = l.src.height;
  const x = c.getContext("2d")!;
  x.drawImage(l.src, 0, 0);
  x.globalCompositeOperation = "destination-in";
  x.drawImage(l.mask, 0, 0, c.width, c.height);
  return { ...l, src: c, mask: null };
}

// ── Projeto (salvar e abrir) ─────────────────────────────────────────────────
const toUrl = (c: HTMLCanvasElement) => c.toDataURL("image/png");
function fromUrl(url: string): Promise<HTMLCanvasElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => { const c = document.createElement("canvas"); c.width = img.naturalWidth; c.height = img.naturalHeight; c.getContext("2d")!.drawImage(img, 0, 0); resolve(c); };
    img.onerror = () => reject(new Error("Imagem inválida no projeto."));
    img.src = url;
  });
}
export const PROJECT_FORMAT = "mediatools-image-editor";
/** Serializa o documento em JSON (imagens e máscaras viram PNG em base64). */
export function serializeDoc(d: Doc): string {
  return JSON.stringify({
    format: PROJECT_FORMAT, version: 2, w: d.w, h: d.h, bg: d.bg,
    layers: d.layers.map((l) => ({ ...l, src: l.kind === "image" ? toUrl(l.src) : undefined, mask: l.mask ? toUrl(l.mask) : undefined })),
  });
}
export async function parseDoc(json: string): Promise<Doc> {
  const j = JSON.parse(json);
  if (j?.format !== PROJECT_FORMAT || !Array.isArray(j.layers)) throw new Error("Este arquivo não é um projeto do editor do MediaTools.");
  const layers: Layer[] = [];
  const ids = new Map<string, string>((j.layers as { id: string }[]).map((r) => [r.id, uid()]));
  for (const raw of j.layers) {
    const l = { ...raw, id: ids.get(raw.id), parent: raw.parent ? ids.get(raw.parent) ?? null : null };
    if (l.kind === "image") l.src = await fromUrl(raw.src);
    l.mask = raw.mask ? await fromUrl(raw.mask) : null;
    layers.push(l as Layer);
  }
  return { w: Number(j.w), h: Number(j.h), bg: j.bg ?? null, layers: fixGroups(layers) };
}
