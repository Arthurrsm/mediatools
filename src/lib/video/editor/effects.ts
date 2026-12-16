/**
 * Efeitos de vídeo, filtros (looks), animações de entrada/saída/loop e transições.
 * Tudo em Canvas 2D: o mesmo código desenha a prévia e a exportação, então o que
 * se vê é o que sai no arquivo.
 */

export type Canvas2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;

export function makeCanvas(w: number, h: number): AnyCanvas {
  w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h);
  const c = document.createElement("canvas"); c.width = w; c.height = h; return c;
}
export const ctx2d = (c: AnyCanvas) => c.getContext("2d", { willReadFrequently: false }) as Canvas2D;

/** Pool de canvases temporários (evita alocar a cada quadro). */
export class CanvasPool {
  private free: AnyCanvas[] = [];
  get(w: number, h: number): AnyCanvas {
    w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
    const c = this.free.pop() ?? makeCanvas(w, h);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } else ctx2d(c).clearRect(0, 0, w, h);
    const x = ctx2d(c); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = "source-over"; x.filter = "none";
    return c;
  }
  put(...cs: AnyCanvas[]) { for (const c of cs) if (this.free.length < 24) this.free.push(c); }
}

/** Gerador pseudoaleatório determinístico (a exportação repete a prévia). */
export function rng(seed: number) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
const noise1 = (x: number) => { const i = Math.floor(x), f = x - i; const a = rng(i + 7)(), b = rng(i + 8)(); const u = f * f * (3 - 2 * f); return a + (b - a) * u; };

// ── Definições de efeitos ──────────────────────────────────────────────────
export interface Param { key: string; label: string; min: number; max: number; step: number; def: number }
export interface Motion { dx: number; dy: number; rot: number; scale: number }
export interface FxDef {
  type: string; label: string; cat: string;
  params: Param[];
  css?: (p: Record<string, number>) => string;
  pixel?: (d: ImageData, p: Record<string, number>, t: number) => void;
  canvas?: (ctx: Canvas2D, c: AnyCanvas, p: Record<string, number>, t: number, pool: CanvasPool) => void;
  motion?: (p: Record<string, number>, t: number) => Motion;
}

const P = (key: string, label: string, min: number, max: number, def: number, step = 1): Param => ({ key, label, min, max, step, def });
const AMT = P("amount", "Intensidade", 0, 100, 60);

function forPx(d: ImageData, f: (r: number, g: number, b: number, i: number, a: Uint8ClampedArray) => void) {
  const a = d.data;
  for (let i = 0; i < a.length; i += 4) if (a[i + 3]) f(a[i], a[i + 1], a[i + 2], i, a);
}
function convolve(d: ImageData, k: number[], div = 1, bias = 0, mixAmt = 1) {
  const { width: w, height: h, data: a } = d;
  const src = new Uint8ClampedArray(a);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = (y * w + x) * 4;
    for (let c = 0; c < 3; c++) {
      let s = 0, n = 0;
      for (let ky = -1; ky <= 1; ky++) for (let kx = -1; kx <= 1; kx++) s += src[((y + ky) * w + x + kx) * 4 + c] * k[n++];
      a[i + c] = src[i + c] + (s / div + bias - src[i + c]) * mixAmt;
    }
  }
}

function overlayDraw(ctx: Canvas2D, c: AnyCanvas, pool: CanvasPool, f: (o: Canvas2D, w: number, h: number) => void, op: GlobalCompositeOperation, alpha = 1) {
  const o = pool.get(c.width, c.height); const ox = ctx2d(o);
  f(ox, c.width, c.height);
  ctx.save(); ctx.globalCompositeOperation = op; ctx.globalAlpha = alpha; ctx.drawImage(o, 0, 0); ctx.restore();
  // mantém o recorte original (transparência do clipe)
  pool.put(o);
}
/** Mantém somente onde o clipe já tinha pixels. */
function keepAlpha(ctx: Canvas2D, c: AnyCanvas, pool: CanvasPool, orig: AnyCanvas) {
  ctx.save(); ctx.globalCompositeOperation = "destination-in"; ctx.drawImage(orig, 0, 0); ctx.restore();
  void c; void pool;
}

export const LOOKS: Record<string, { label: string; m: number[]; sat: number; con: number; lift: number; fade?: number; sh?: [number, number, number]; hi?: [number, number, number] }> = {
  cinematico: { label: "Cinemático", m: [1.05, 0, 0, 0, 1, 0, 0, 0, 1.08], sat: 0.9, con: 1.15, lift: 0, sh: [-0.06, 0.03, 0.08], hi: [0.08, 0.03, -0.06] },
  quente: { label: "Quente", m: [1.1, 0, 0, 0, 1.02, 0, 0, 0, 0.88], sat: 1.05, con: 1.05, lift: 0 },
  frio: { label: "Frio", m: [0.9, 0, 0, 0, 1.0, 0, 0, 0, 1.12], sat: 0.95, con: 1.05, lift: 0 },
  vintage: { label: "Vintage", m: [1.0, 0.1, 0, 0.05, 0.95, 0.05, 0, 0.1, 0.8], sat: 0.75, con: 0.95, lift: 0.06, fade: 0.08, sh: [0.03, 0.02, -0.03] },
  noir: { label: "Noir", m: [1, 0, 0, 0, 1, 0, 0, 0, 1], sat: 0, con: 1.35, lift: -0.03 },
  desbotado: { label: "Desbotado", m: [1, 0, 0, 0, 1, 0, 0, 0, 1], sat: 0.7, con: 0.85, lift: 0.1, fade: 0.12 },
  vivido: { label: "Vívido", m: [1, 0, 0, 0, 1, 0, 0, 0, 1], sat: 1.45, con: 1.12, lift: 0 },
  por_do_sol: { label: "Pôr do sol", m: [1.15, 0.05, 0, 0, 0.98, 0, 0, 0, 0.8], sat: 1.15, con: 1.08, lift: 0, hi: [0.08, 0.02, -0.04] },
  verao: { label: "Verão", m: [1.06, 0, 0, 0, 1.06, 0, 0, 0, 0.94], sat: 1.25, con: 1.05, lift: 0.02 },
  outono: { label: "Outono", m: [1.1, 0.08, 0, 0.04, 0.95, 0, 0, 0, 0.82], sat: 0.95, con: 1.08, lift: 0 },
  neon: { label: "Neon", m: [1.05, 0, 0.1, 0, 0.95, 0.05, 0.12, 0, 1.15], sat: 1.6, con: 1.2, lift: -0.02 },
  matte: { label: "Fosco", m: [1, 0, 0, 0, 1, 0, 0, 0, 1], sat: 0.85, con: 0.9, lift: 0.08, fade: 0.1 },
  retro70: { label: "Anos 70", m: [1.08, 0.12, 0, 0.06, 0.98, 0, 0, 0.1, 0.72], sat: 0.85, con: 1.0, lift: 0.05, fade: 0.06 },
  polaroid: { label: "Polaroid", m: [1.04, 0.06, 0, 0, 1.0, 0.04, 0, 0.04, 0.92], sat: 0.85, con: 0.95, lift: 0.07, sh: [0, 0.03, 0.05] },
  cyberpunk: { label: "Cyberpunk", m: [1.1, 0, 0.15, 0, 0.85, 0.1, 0.1, 0.05, 1.2], sat: 1.35, con: 1.2, lift: 0, sh: [0.02, -0.04, 0.1], hi: [0.1, -0.02, 0.06] },
  sombrio: { label: "Sombrio", m: [0.95, 0, 0, 0, 1, 0, 0, 0.02, 1.05], sat: 0.7, con: 1.2, lift: -0.05, sh: [-0.02, 0.01, 0.04] },
  pastel: { label: "Pastel", m: [1, 0, 0, 0, 1, 0, 0, 0, 1], sat: 0.65, con: 0.8, lift: 0.14, fade: 0.05 },
  esmeralda: { label: "Esmeralda", m: [0.9, 0.05, 0, 0, 1.1, 0, 0, 0.05, 0.95], sat: 1.1, con: 1.1, lift: 0 },
  rosa: { label: "Rosa", m: [1.1, 0, 0.05, 0, 0.92, 0.04, 0.04, 0, 1.04], sat: 1.05, con: 1.0, lift: 0.04 },
  pb_contraste: { label: "P&B contraste", m: [1, 0, 0, 0, 1, 0, 0, 0, 1], sat: 0, con: 1.6, lift: -0.06 },
};

function applyLook(d: ImageData, key: string, amount: number) {
  const L = LOOKS[key]; if (!L) return;
  const k = amount / 100;
  const [m0, m1, m2, m3, m4, m5, m6, m7, m8] = L.m;
  const sh = L.sh ?? [0, 0, 0], hi = L.hi ?? [0, 0, 0];
  forPx(d, (r0, g0, b0, i, a) => {
    let r = r0 / 255, g = g0 / 255, b = b0 / 255;
    let R = r * m0 + g * m1 + b * m2, G = r * m3 + g * m4 + b * m5, B = r * m6 + g * m7 + b * m8;
    const l = 0.299 * R + 0.587 * G + 0.114 * B;
    R = l + (R - l) * L.sat; G = l + (G - l) * L.sat; B = l + (B - l) * L.sat;
    R = (R - 0.5) * L.con + 0.5 + L.lift; G = (G - 0.5) * L.con + 0.5 + L.lift; B = (B - 0.5) * L.con + 0.5 + L.lift;
    const ws = 1 - l, wh = l;
    R += sh[0] * ws + hi[0] * wh; G += sh[1] * ws + hi[1] * wh; B += sh[2] * ws + hi[2] * wh;
    if (L.fade) { R = R * (1 - L.fade) + L.fade * 0.5; G = G * (1 - L.fade) + L.fade * 0.5; B = B * (1 - L.fade) + L.fade * 0.5; }
    a[i] = r0 + (R * 255 - r0) * k; a[i + 1] = g0 + (G * 255 - g0) * k; a[i + 2] = b0 + (B * 255 - b0) * k;
    void r; void g; void b;
  });
}

export const FX: FxDef[] = [
  // Cor e luz
  { type: "brightness", label: "Brilho", cat: "Ajustes", params: [P("v", "Brilho", -100, 100, 20)], css: (p) => `brightness(${1 + p.v / 100})` },
  { type: "contrast", label: "Contraste", cat: "Ajustes", params: [P("v", "Contraste", -100, 100, 25)], css: (p) => `contrast(${1 + p.v / 100})` },
  { type: "saturation", label: "Saturação", cat: "Ajustes", params: [P("v", "Saturação", -100, 100, 30)], css: (p) => `saturate(${1 + p.v / 100})` },
  { type: "hue", label: "Matiz", cat: "Ajustes", params: [P("v", "Graus", -180, 180, 30)], css: (p) => `hue-rotate(${p.v}deg)` },
  {
    type: "exposure", label: "Exposição", cat: "Ajustes", params: [P("v", "Exposição (EV ×10)", -30, 30, 5)],
    pixel: (d, p) => { const m = Math.pow(2, p.v / 10); forPx(d, (r, g, b, i, a) => { a[i] = r * m; a[i + 1] = g * m; a[i + 2] = b * m; }); },
  },
  {
    type: "temperature", label: "Temperatura", cat: "Ajustes", params: [P("v", "Frio ↔ quente", -100, 100, 30), P("tint", "Verde ↔ magenta", -100, 100, 0)],
    pixel: (d, p) => { const k = p.v / 100 * 30, t = p.tint / 100 * 25; forPx(d, (r, g, b, i, a) => { a[i] = r + k + t * 0.5; a[i + 1] = g - t; a[i + 2] = b - k + t * 0.5; }); },
  },
  {
    type: "vibrance", label: "Vibração", cat: "Ajustes", params: [P("v", "Vibração", -100, 100, 40)],
    pixel: (d, p) => {
      const k = p.v / 100;
      forPx(d, (r, g, b, i, a) => { const mx = Math.max(r, g, b), avg = (r + g + b) / 3; const amt = ((mx - avg) * 2 / 255) * -3 * k; a[i] = r + (mx - r) * amt; a[i + 1] = g + (mx - g) * amt; a[i + 2] = b + (mx - b) * amt; });
    },
  },
  {
    type: "shadows", label: "Sombras e realces", cat: "Ajustes", params: [P("sh", "Sombras", -100, 100, 30), P("hi", "Realces", -100, 100, -20)],
    pixel: (d, p) => {
      const lut = new Uint8ClampedArray(256);
      for (let v = 0; v < 256; v++) { const x = v / 255; const s = p.sh / 100 * 0.5 * Math.pow(1 - x, 2) * x * 4; const h = p.hi / 100 * 0.5 * Math.pow(x, 2) * (1 - x) * 4; lut[v] = (x + s + h) * 255; }
      forPx(d, (r, g, b, i, a) => { a[i] = lut[r]; a[i + 1] = lut[g]; a[i + 2] = lut[b]; });
    },
  },
  {
    type: "gamma", label: "Gama", cat: "Ajustes", params: [P("v", "Gama ×100", 30, 300, 120)],
    pixel: (d, p) => { const lut = new Uint8ClampedArray(256); for (let v = 0; v < 256; v++) lut[v] = Math.pow(v / 255, 1 / (p.v / 100)) * 255; forPx(d, (r, g, b, i, a) => { a[i] = lut[r]; a[i + 1] = lut[g]; a[i + 2] = lut[b]; }); },
  },
  { type: "grayscale", label: "Preto e branco", cat: "Cor", params: [P("v", "Intensidade", 0, 100, 100)], css: (p) => `grayscale(${p.v / 100})` },
  { type: "sepia", label: "Sépia", cat: "Cor", params: [P("v", "Intensidade", 0, 100, 80)], css: (p) => `sepia(${p.v / 100})` },
  { type: "invert", label: "Negativo", cat: "Cor", params: [P("v", "Intensidade", 0, 100, 100)], css: (p) => `invert(${p.v / 100})` },
  {
    type: "duotone", label: "Duotone", cat: "Cor", params: [P("hueA", "Matiz das sombras", 0, 360, 260), P("hueB", "Matiz dos realces", 0, 360, 40)],
    pixel: (d, p) => {
      const c = (h: number, l: number) => { const k = (n: number) => (n + h / 30) % 12; const s = 0.85, A = s * Math.min(l, 1 - l); return [0, 8, 4].map((n) => (l - A * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))) * 255); };
      const ca = c(p.hueA, 0.25), cb = c(p.hueB, 0.75);
      forPx(d, (r, g, b, i, a) => { const l = (0.299 * r + 0.587 * g + 0.114 * b) / 255; a[i] = ca[0] + (cb[0] - ca[0]) * l; a[i + 1] = ca[1] + (cb[1] - ca[1]) * l; a[i + 2] = ca[2] + (cb[2] - ca[2]) * l; });
    },
  },
  {
    type: "colorpop", label: "Destaque de cor", cat: "Cor", params: [P("hue", "Matiz mantido", 0, 360, 0), P("range", "Faixa", 5, 90, 30)],
    pixel: (d, p) => {
      forPx(d, (r, g, b, i, a) => {
        const mx = Math.max(r, g, b), mn = Math.min(r, g, b); let h = 0;
        if (mx !== mn) { if (mx === r) h = ((g - b) / (mx - mn)) * 60; else if (mx === g) h = (2 + (b - r) / (mx - mn)) * 60; else h = (4 + (r - g) / (mx - mn)) * 60; }
        if (h < 0) h += 360;
        const dist = Math.min(Math.abs(h - p.hue), 360 - Math.abs(h - p.hue));
        if (dist > p.range || mx - mn < 25) { const l = 0.299 * r + 0.587 * g + 0.114 * b; a[i] = a[i + 1] = a[i + 2] = l; }
      });
    },
  },
  { type: "look", label: "Filtro (look)", cat: "Cor", params: [AMT], pixel: () => { /* tratado à parte */ } },

  // Desfoque e nitidez
  { type: "blur", label: "Desfoque gaussiano", cat: "Desfoque", params: [P("v", "Raio (px)", 0, 60, 8)], css: (p) => `blur(${p.v}px)` },
  {
    type: "motionblur", label: "Desfoque de movimento", cat: "Desfoque", params: [P("v", "Distância", 1, 80, 20), P("angle", "Ângulo", 0, 180, 0)],
    canvas: (ctx, c, p, _t, pool) => {
      const o = pool.get(c.width, c.height); const ox = ctx2d(o); ox.drawImage(c, 0, 0);
      const n = 10, a = p.angle * Math.PI / 180; ctx.clearRect(0, 0, c.width, c.height);
      for (let i = 0; i < n; i++) { const k = (i / (n - 1) - 0.5) * p.v; ctx.globalAlpha = 1 / (i + 1); ctx.drawImage(o, Math.cos(a) * k, Math.sin(a) * k); }
      ctx.globalAlpha = 1; pool.put(o);
    },
  },
  {
    type: "zoomblur", label: "Desfoque radial (zoom)", cat: "Desfoque", params: [P("v", "Força", 1, 100, 30)],
    canvas: (ctx, c, p, _t, pool) => {
      const o = pool.get(c.width, c.height); ctx2d(o).drawImage(c, 0, 0);
      const n = 10; ctx.clearRect(0, 0, c.width, c.height);
      for (let i = 0; i < n; i++) { const s = 1 + (i / n) * p.v / 200; ctx.globalAlpha = 1 / (i + 1); ctx.drawImage(o, c.width * (1 - s) / 2, c.height * (1 - s) / 2, c.width * s, c.height * s); }
      ctx.globalAlpha = 1; pool.put(o);
    },
  },
  {
    type: "tiltshift", label: "Tilt-shift (miniatura)", cat: "Desfoque", params: [P("v", "Desfoque", 1, 30, 10), P("band", "Faixa nítida %", 5, 80, 30)],
    canvas: (ctx, c, p, _t, pool) => {
      const b = pool.get(c.width, c.height); const bx = ctx2d(b); bx.filter = `blur(${p.v}px)`; bx.drawImage(c, 0, 0); bx.filter = "none";
      const m = pool.get(c.width, c.height); const mx = ctx2d(m);
      const g = mx.createLinearGradient(0, 0, 0, c.height); const band = p.band / 200;
      g.addColorStop(0, "#000"); g.addColorStop(Math.max(0, 0.5 - band - 0.15), "#000"); g.addColorStop(0.5 - band, "rgba(0,0,0,0)"); g.addColorStop(0.5 + band, "rgba(0,0,0,0)"); g.addColorStop(Math.min(1, 0.5 + band + 0.15), "#000"); g.addColorStop(1, "#000");
      mx.fillStyle = g; mx.fillRect(0, 0, c.width, c.height); mx.globalCompositeOperation = "source-in"; mx.drawImage(b, 0, 0);
      ctx.drawImage(m, 0, 0); pool.put(b, m);
    },
  },
  { type: "sharpen", label: "Nitidez", cat: "Desfoque", params: [P("v", "Intensidade", 0, 100, 50)], pixel: (d, p) => convolve(d, [0, -1, 0, -1, 5, -1, 0, -1, 0], 1, 0, p.v / 100) },

  // Estilizar
  {
    type: "pixelate", label: "Pixelar", cat: "Estilizar", params: [P("v", "Tamanho do bloco", 2, 80, 16)],
    canvas: (ctx, c, p, _t, pool) => {
      const w = Math.max(1, Math.round(c.width / p.v)), h = Math.max(1, Math.round(c.height / p.v));
      const s = pool.get(w, h); ctx2d(s).drawImage(c, 0, 0, w, h);
      ctx.clearRect(0, 0, c.width, c.height); ctx.imageSmoothingEnabled = false; ctx.drawImage(s, 0, 0, c.width, c.height); ctx.imageSmoothingEnabled = true; pool.put(s);
    },
  },
  { type: "posterize", label: "Posterizar", cat: "Estilizar", params: [P("v", "Níveis", 2, 16, 5)], pixel: (d, p) => { const s = 255 / (p.v - 1); forPx(d, (r, g, b, i, a) => { a[i] = Math.round(r / s) * s; a[i + 1] = Math.round(g / s) * s; a[i + 2] = Math.round(b / s) * s; }); } },
  { type: "threshold", label: "Limiar (preto e branco puro)", cat: "Estilizar", params: [P("v", "Limiar", 0, 255, 128)], pixel: (d, p) => forPx(d, (r, g, b, i, a) => { const v = 0.299 * r + 0.587 * g + 0.114 * b > p.v ? 255 : 0; a[i] = a[i + 1] = a[i + 2] = v; }) },
  {
    type: "sketch", label: "Esboço a lápis", cat: "Estilizar", params: [P("v", "Intensidade", 0, 100, 80)],
    pixel: (d, p) => {
      const { width: w, height: h, data: a } = d; const g = new Float32Array(w * h);
      for (let i = 0; i < w * h; i++) g[i] = 0.299 * a[i * 4] + 0.587 * a[i * 4 + 1] + 0.114 * a[i * 4 + 2];
      for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const gx = -g[i - w - 1] - 2 * g[i - 1] - g[i + w - 1] + g[i - w + 1] + 2 * g[i + 1] + g[i + w + 1];
        const gy = -g[i - w - 1] - 2 * g[i - w] - g[i - w + 1] + g[i + w - 1] + 2 * g[i + w] + g[i + w + 1];
        const v = 255 - Math.min(255, Math.hypot(gx, gy));
        const k = p.v / 100; for (let c = 0; c < 3; c++) a[i * 4 + c] = a[i * 4 + c] * (1 - k) + v * k;
      }
    },
  },
  {
    type: "edges", label: "Bordas neon", cat: "Estilizar", params: [P("v", "Brilho", 1, 100, 60)],
    pixel: (d, p) => {
      const { width: w, height: h, data: a } = d; const src = new Uint8ClampedArray(a);
      for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
        const i = (y * w + x) * 4;
        for (let c = 0; c < 3; c++) { const gx = src[i + 4 + c] - src[i - 4 + c], gy = src[i + w * 4 + c] - src[i - w * 4 + c]; a[i + c] = Math.min(255, Math.hypot(gx, gy) * p.v / 25); }
      }
    },
  },
  { type: "emboss", label: "Relevo", cat: "Estilizar", params: [P("v", "Intensidade", 0, 100, 80)], pixel: (d, p) => convolve(d, [-2, -1, 0, -1, 1, 1, 0, 1, 2], 1, 0, p.v / 100) },
  {
    type: "halftone", label: "Retícula (halftone)", cat: "Estilizar", params: [P("v", "Tamanho do ponto", 3, 40, 10)],
    canvas: (ctx, c, p, _t, pool) => {
      const s = p.v, w = Math.ceil(c.width / s), h = Math.ceil(c.height / s);
      const sm = pool.get(w, h); const sx = ctx2d(sm); sx.drawImage(c, 0, 0, w, h); const d = sx.getImageData(0, 0, w, h).data;
      ctx.clearRect(0, 0, c.width, c.height); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height); ctx.fillStyle = "#111";
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4; if (!d[i + 3]) continue; const l = 1 - (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
        ctx.beginPath(); ctx.arc(x * s + s / 2, y * s + s / 2, (s / 2) * Math.sqrt(l) * 1.1, 0, Math.PI * 2); ctx.fill();
      }
      pool.put(sm);
    },
  },
  {
    type: "mirror", label: "Espelho", cat: "Estilizar", params: [P("mode", "Modo (0 esq · 1 dir · 2 topo · 3 base · 4 quatro)", 0, 4, 0)],
    canvas: (ctx, c, p, _t, pool) => {
      const o = pool.get(c.width, c.height); ctx2d(o).drawImage(c, 0, 0); const w = c.width, h = c.height, m = Math.round(p.mode);
      ctx.clearRect(0, 0, w, h);
      const half = (fx: boolean, fy: boolean, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number) => { ctx.save(); ctx.translate(dx + (fx ? sw : 0), dy + (fy ? sh : 0)); ctx.scale(fx ? -1 : 1, fy ? -1 : 1); ctx.drawImage(o, sx, sy, sw, sh, 0, 0, sw, sh); ctx.restore(); };
      if (m === 0) { half(false, false, 0, 0, w / 2, h, 0, 0); half(true, false, 0, 0, w / 2, h, w / 2, 0); }
      else if (m === 1) { half(false, false, w / 2, 0, w / 2, h, w / 2, 0); half(true, false, w / 2, 0, w / 2, h, 0, 0); }
      else if (m === 2) { half(false, false, 0, 0, w, h / 2, 0, 0); half(false, true, 0, 0, w, h / 2, 0, h / 2); }
      else if (m === 3) { half(false, false, 0, h / 2, w, h / 2, 0, h / 2); half(false, true, 0, h / 2, w, h / 2, 0, 0); }
      else { half(false, false, 0, 0, w / 2, h / 2, 0, 0); half(true, false, 0, 0, w / 2, h / 2, w / 2, 0); half(false, true, 0, 0, w / 2, h / 2, 0, h / 2); half(true, true, 0, 0, w / 2, h / 2, w / 2, h / 2); }
      pool.put(o);
    },
  },
  {
    type: "grid", label: "Mosaico (grade)", cat: "Estilizar", params: [P("v", "Repetições por lado", 2, 6, 2)],
    canvas: (ctx, c, p, _t, pool) => { const o = pool.get(c.width, c.height); ctx2d(o).drawImage(c, 0, 0); const n = Math.round(p.v); ctx.clearRect(0, 0, c.width, c.height); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) ctx.drawImage(o, x * c.width / n, y * c.height / n, c.width / n, c.height / n); pool.put(o); },
  },

  // Luz
  {
    type: "vignette", label: "Vinheta", cat: "Luz", params: [P("v", "Intensidade", 0, 100, 60), P("size", "Tamanho", 10, 100, 55)],
    canvas: (ctx, c, p) => {
      const w = c.width, h = c.height, r = Math.hypot(w, h) / 2;
      const g = ctx.createRadialGradient(w / 2, h / 2, r * p.size / 100 * 0.8, w / 2, h / 2, r);
      g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, `rgba(0,0,0,${p.v / 100})`);
      ctx.save(); ctx.globalCompositeOperation = "source-atop"; ctx.fillStyle = g; ctx.fillRect(0, 0, w, h); ctx.restore();
    },
  },
  {
    type: "glow", label: "Brilho suave (glow)", cat: "Luz", params: [P("v", "Intensidade", 0, 100, 50), P("r", "Raio", 2, 60, 18)],
    canvas: (ctx, c, p, _t, pool) => {
      const o = pool.get(c.width, c.height); const ox = ctx2d(o); ox.filter = `blur(${p.r}px) brightness(1.2)`; ox.drawImage(c, 0, 0);
      ctx.save(); ctx.globalCompositeOperation = "screen"; ctx.globalAlpha = p.v / 100; ctx.drawImage(o, 0, 0); ctx.restore(); pool.put(o);
    },
  },
  {
    type: "lightleak", label: "Vazamento de luz", cat: "Luz", params: [P("v", "Intensidade", 0, 100, 55), P("speed", "Velocidade", 0, 100, 30), P("hue", "Cor", 0, 360, 25)],
    canvas: (ctx, c, p, t, pool) => {
      const orig = pool.get(c.width, c.height); ctx2d(orig).drawImage(c, 0, 0);
      overlayDraw(ctx, c, pool, (o, w, h) => {
        for (let k = 0; k < 3; k++) {
          const ph = t * p.speed / 40 + k * 2.1;
          const x = w * (0.5 + 0.6 * Math.sin(ph * 0.7 + k)), y = h * (0.5 + 0.5 * Math.cos(ph * 0.5 + k * 1.7));
          const g = o.createRadialGradient(x, y, 0, x, y, Math.max(w, h) * 0.6);
          g.addColorStop(0, `hsla(${p.hue + k * 20},100%,60%,0.9)`); g.addColorStop(1, "hsla(0,0%,0%,0)");
          o.fillStyle = g; o.fillRect(0, 0, w, h);
        }
      }, "screen", p.v / 100);
      keepAlpha(ctx, c, pool, orig); pool.put(orig);
    },
  },
  {
    type: "flash", label: "Flash", cat: "Luz", params: [P("v", "Intensidade", 0, 100, 80), P("bpm", "Batidas por minuto", 20, 240, 120)],
    canvas: (ctx, c, p, t) => {
      const ph = (t * p.bpm / 60) % 1; const a = Math.pow(1 - ph, 4) * p.v / 100;
      ctx.save(); ctx.globalCompositeOperation = "source-atop"; ctx.fillStyle = `rgba(255,255,255,${a})`; ctx.fillRect(0, 0, c.width, c.height); ctx.restore();
    },
  },
  {
    type: "flare", label: "Reflexo de lente", cat: "Luz", params: [P("x", "Posição X %", 0, 100, 25), P("y", "Posição Y %", 0, 100, 25), P("v", "Intensidade", 0, 100, 70)],
    canvas: (ctx, c, p) => {
      const w = c.width, h = c.height, x = w * p.x / 100, y = h * p.y / 100, a = p.v / 100;
      ctx.save(); ctx.globalCompositeOperation = "lighter";
      const g = ctx.createRadialGradient(x, y, 0, x, y, Math.max(w, h) * 0.35); g.addColorStop(0, `rgba(255,240,200,${a})`); g.addColorStop(0.2, `rgba(255,180,90,${a * 0.4})`); g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      const cx = w / 2, cy = h / 2;
      [0.4, 0.7, 1.2, 1.5].forEach((k, i) => { const fx = x + (cx - x) * k * 2, fy = y + (cy - y) * k * 2; const r = Math.min(w, h) * (0.03 + i * 0.02); const gg = ctx.createRadialGradient(fx, fy, 0, fx, fy, r); gg.addColorStop(0, `hsla(${30 + i * 60},100%,70%,${a * 0.35})`); gg.addColorStop(1, "rgba(0,0,0,0)"); ctx.fillStyle = gg; ctx.fillRect(fx - r, fy - r, r * 2, r * 2); });
      ctx.restore();
    },
  },

  // Retrô
  {
    type: "grain", label: "Grão de filme", cat: "Retrô", params: [P("v", "Intensidade", 0, 100, 35)],
    pixel: (d, p, t) => { const R = rng(Math.floor(t * 24) + 1); const k = p.v * 0.9; forPx(d, (r, g, b, i, a) => { const n = (R() - 0.5) * k; a[i] = r + n; a[i + 1] = g + n; a[i + 2] = b + n; }); },
  },
  {
    type: "rgbsplit", label: "Separação RGB", cat: "Retrô", params: [P("v", "Deslocamento (px)", 0, 40, 8), P("anim", "Oscilação", 0, 100, 0)],
    pixel: (d, p, t) => {
      const { width: w, height: h, data: a } = d; const src = new Uint8ClampedArray(a);
      const off = Math.round(p.v * (1 + (p.anim / 100) * Math.sin(t * 9)));
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4; const xr = Math.min(w - 1, x + off), xb = Math.max(0, x - off);
        a[i] = src[(y * w + xr) * 4]; a[i + 2] = src[(y * w + xb) * 4 + 2];
      }
    },
  },
  {
    type: "scanlines", label: "Linhas de varredura", cat: "Retrô", params: [P("v", "Intensidade", 0, 100, 40), P("gap", "Espaçamento", 2, 12, 4)],
    canvas: (ctx, c, p) => { ctx.save(); ctx.globalCompositeOperation = "source-atop"; ctx.fillStyle = `rgba(0,0,0,${p.v / 100})`; for (let y = 0; y < c.height; y += p.gap) ctx.fillRect(0, y, c.width, Math.max(1, p.gap / 2)); ctx.restore(); },
  },
  {
    type: "vhs", label: "VHS", cat: "Retrô", params: [P("v", "Intensidade", 0, 100, 60)],
    canvas: (ctx, c, p, t, pool) => {
      const k = p.v / 100, w = c.width, h = c.height;
      const o = pool.get(w, h); ctx2d(o).drawImage(c, 0, 0); ctx.clearRect(0, 0, w, h);
      const R = rng(Math.floor(t * 30) + 3); const bands = 14;
      for (let i = 0; i < bands; i++) { const y = (i / bands) * h, bh = h / bands + 1; const jitter = (R() < 0.15 ? (R() - 0.5) * 30 * k : 0); ctx.drawImage(o, 0, y, w, bh, jitter, y, w, bh); }
      const d = ctx.getImageData(0, 0, w, h); const a = d.data; const src = new Uint8ClampedArray(a); const off = Math.round(4 * k + 1);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; a[i] = src[(y * w + Math.min(w - 1, x + off)) * 4]; const n = (R() - 0.5) * 40 * k; a[i] += n; a[i + 1] += n; a[i + 2] += n; if (y % 3 === 0) { a[i] *= 1 - 0.18 * k; a[i + 1] *= 1 - 0.18 * k; a[i + 2] *= 1 - 0.18 * k; } }
      ctx.putImageData(d, 0, 0);
      const band = ((t * 0.25) % 1.2) * h; ctx.save(); ctx.globalCompositeOperation = "source-atop"; ctx.fillStyle = `rgba(255,255,255,${0.08 * k})`; ctx.fillRect(0, band, w, h * 0.04); ctx.restore();
      pool.put(o);
    },
  },
  {
    type: "glitch", label: "Glitch", cat: "Retrô", params: [P("v", "Intensidade", 0, 100, 50), P("freq", "Frequência", 1, 100, 40)],
    canvas: (ctx, c, p, t, pool) => {
      const R = rng(Math.floor(t * 15) + 11); if (R() * 100 > p.freq) return;
      const w = c.width, h = c.height, k = p.v / 100; const o = pool.get(w, h); ctx2d(o).drawImage(c, 0, 0);
      const n = 3 + Math.floor(R() * 8);
      for (let i = 0; i < n; i++) { const y = R() * h, bh = R() * h * 0.08 + 2, dx = (R() - 0.5) * w * 0.15 * k; ctx.clearRect(0, y, w, bh); ctx.drawImage(o, 0, y, w, bh, dx, y, w, bh); }
      ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = 0.35 * k; ctx.drawImage(o, (R() - 0.5) * 20 * k, 0); ctx.restore();
      pool.put(o);
    },
  },
  {
    type: "oldfilm", label: "Filme antigo", cat: "Retrô", params: [P("v", "Intensidade", 0, 100, 70)],
    canvas: (ctx, c, p, t) => {
      const k = p.v / 100, w = c.width, h = c.height, R = rng(Math.floor(t * 18) + 5);
      const d = ctx.getImageData(0, 0, w, h); const fl = 1 + (R() - 0.5) * 0.12 * k;
      forPx(d, (r, g, b, i, a) => { const l = 0.393 * r + 0.769 * g + 0.189 * b; const sr = Math.min(255, l), sg = Math.min(255, 0.349 * r + 0.686 * g + 0.168 * b), sb = Math.min(255, 0.272 * r + 0.534 * g + 0.131 * b); const n = (R() - 0.5) * 30 * k; a[i] = (r + (sr - r) * k + n) * fl; a[i + 1] = (g + (sg - g) * k + n) * fl; a[i + 2] = (b + (sb - b) * k + n) * fl; });
      ctx.putImageData(d, 0, 0);
      ctx.save(); ctx.globalCompositeOperation = "source-atop"; ctx.strokeStyle = `rgba(30,20,10,${0.5 * k})`; ctx.lineWidth = 1;
      for (let i = 0; i < 3; i++) if (R() < 0.6) { const x = R() * w; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + (R() - 0.5) * 10, h); ctx.stroke(); }
      const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.hypot(w, h) / 2); g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, `rgba(20,10,0,${0.7 * k})`); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h); ctx.restore();
    },
  },
  {
    type: "crt", label: "TV de tubo (CRT)", cat: "Retrô", params: [P("v", "Intensidade", 0, 100, 60)],
    canvas: (ctx, c, p) => {
      const k = p.v / 100, w = c.width, h = c.height;
      const d = ctx.getImageData(0, 0, w, h); const a = d.data;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, m = x % 3; const f = 1 - 0.35 * k; if (m !== 0) a[i] *= f; if (m !== 1) a[i + 1] *= f; if (m !== 2) a[i + 2] *= f; if (y % 2) { a[i] *= 1 - 0.2 * k; a[i + 1] *= 1 - 0.2 * k; a[i + 2] *= 1 - 0.2 * k; } }
      ctx.putImageData(d, 0, 0);
      const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.45, w / 2, h / 2, Math.hypot(w, h) / 2); g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, `rgba(0,0,0,${0.8 * k})`);
      ctx.save(); ctx.globalCompositeOperation = "source-atop"; ctx.fillStyle = g; ctx.fillRect(0, 0, w, h); ctx.restore();
    },
  },
  {
    type: "eightbit", label: "8 bits", cat: "Retrô", params: [P("v", "Bloco", 2, 40, 10)],
    canvas: (ctx, c, p, _t, pool) => {
      const w = Math.max(1, Math.round(c.width / p.v)), h = Math.max(1, Math.round(c.height / p.v));
      const s = pool.get(w, h); const sx = ctx2d(s); sx.drawImage(c, 0, 0, w, h); const d = sx.getImageData(0, 0, w, h);
      forPx(d, (r, g, b, i, a) => { a[i] = Math.round(r / 85) * 85; a[i + 1] = Math.round(g / 85) * 85; a[i + 2] = Math.round(b / 85) * 85; }); sx.putImageData(d, 0, 0);
      ctx.clearRect(0, 0, c.width, c.height); ctx.imageSmoothingEnabled = false; ctx.drawImage(s, 0, 0, c.width, c.height); ctx.imageSmoothingEnabled = true; pool.put(s);
    },
  },

  // Distorcer
  {
    type: "wave", label: "Onda", cat: "Distorcer", params: [P("amp", "Amplitude (px)", 0, 80, 15), P("freq", "Frequência", 1, 30, 6), P("speed", "Velocidade", 0, 100, 40)],
    canvas: (ctx, c, p, t, pool) => {
      const o = pool.get(c.width, c.height); ctx2d(o).drawImage(c, 0, 0); ctx.clearRect(0, 0, c.width, c.height);
      const step = 2; for (let y = 0; y < c.height; y += step) { const dx = Math.sin(y / c.height * p.freq * Math.PI * 2 + t * p.speed / 10) * p.amp; ctx.drawImage(o, 0, y, c.width, step, dx, y, c.width, step); }
      pool.put(o);
    },
  },
  {
    type: "fisheye", label: "Olho de peixe", cat: "Distorcer", params: [P("v", "Força", 0, 100, 50)],
    pixel: (d, p) => {
      const { width: w, height: h, data: a } = d; const src = new Uint8ClampedArray(a); const k = p.v / 100; const cx = w / 2, cy = h / 2, R = Math.min(cx, cy);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const nx = (x - cx) / R, ny = (y - cy) / R, r = Math.hypot(nx, ny); if (r >= 1) continue;
        const nr = Math.pow(r, 1 + k) / (r || 1); const sx = Math.round(cx + nx * nr * R), sy = Math.round(cy + ny * nr * R);
        const i = (y * w + x) * 4, j = (sy * w + sx) * 4; a[i] = src[j]; a[i + 1] = src[j + 1]; a[i + 2] = src[j + 2]; a[i + 3] = src[j + 3];
      }
    },
  },

  // Movimento (altera a posição do clipe)
  { type: "shake", label: "Tremor", cat: "Movimento", params: [P("v", "Intensidade", 0, 100, 40), P("speed", "Velocidade", 1, 100, 60)], motion: (p, t) => { const s = t * p.speed / 3; const k = p.v / 100; return { dx: (noise1(s) - 0.5) * 0.06 * k, dy: (noise1(s + 50) - 0.5) * 0.06 * k, rot: (noise1(s + 99) - 0.5) * 4 * k, scale: 1 + 0.05 * k }; } },
  { type: "handheld", label: "Câmera na mão", cat: "Movimento", params: [P("v", "Intensidade", 0, 100, 40)], motion: (p, t) => { const k = p.v / 100, s = t * 0.8; return { dx: (noise1(s) - 0.5) * 0.03 * k, dy: (noise1(s + 20) - 0.5) * 0.03 * k, rot: (noise1(s + 40) - 0.5) * 1.5 * k, scale: 1 + 0.04 * k }; } },
  { type: "earthquake", label: "Terremoto", cat: "Movimento", params: [P("v", "Intensidade", 0, 100, 60)], motion: (p, t) => { const R = rng(Math.floor(t * 30) + 2); const k = p.v / 100; return { dx: (R() - 0.5) * 0.08 * k, dy: (R() - 0.5) * 0.08 * k, rot: (R() - 0.5) * 3 * k, scale: 1 + 0.08 * k }; } },
  { type: "kenburns", label: "Zoom lento (Ken Burns)", cat: "Movimento", params: [P("v", "Zoom final %", -50, 80, 20), P("dur", "Duração (s)", 1, 30, 6)], motion: (p, t) => { const x = Math.min(1, t / p.dur); return { dx: 0, dy: 0, rot: 0, scale: 1 + (p.v / 100) * x }; } },
  { type: "impact", label: "Impacto (batida)", cat: "Movimento", params: [P("v", "Intensidade", 0, 100, 50), P("bpm", "Batidas por minuto", 30, 240, 120)], motion: (p, t) => { const ph = (t * p.bpm / 60) % 1; return { dx: 0, dy: 0, rot: 0, scale: 1 + Math.pow(1 - ph, 5) * 0.15 * p.v / 100 }; } },
];
export const FX_BY_TYPE: Record<string, FxDef> = Object.fromEntries(FX.map((f) => [f.type, f]));
export const FX_CATS = Array.from(new Set(FX.map((f) => f.cat)));

/** Aplica efeitos (exceto movimento) num canvas do clipe. */
export function applyEffects(c: AnyCanvas, fx: { type: string; on: boolean; p: Record<string, number | string> }[], t: number, pool: CanvasPool, evalP: (i: number, key: string, v: number) => number) {
  const ctx = ctx2d(c);
  const list = fx.map((e, i) => ({ e, i })).filter(({ e }) => e.on && FX_BY_TYPE[e.type] && !FX_BY_TYPE[e.type].motion);
  if (!list.length) return;
  // CSS filtros consecutivos são aplicados de uma vez (rápido, na GPU)
  let pending: string[] = [];
  const flushCss = () => {
    if (!pending.length) return;
    const o = pool.get(c.width, c.height); ctx2d(o).drawImage(c, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height); ctx.filter = pending.join(" "); ctx.drawImage(o, 0, 0); ctx.filter = "none";
    pool.put(o); pending = [];
  };
  let img: ImageData | null = null;
  const flushPx = () => { if (img) { ctx.putImageData(img, 0, 0); img = null; } };
  for (const { e, i } of list) {
    const def = FX_BY_TYPE[e.type];
    const p: Record<string, number> = {};
    for (const pr of def.params) p[pr.key] = evalP(i, pr.key, Number(e.p[pr.key] ?? pr.def));
    if (def.css) { flushPx(); pending.push(def.css(p)); continue; }
    flushCss();
    if (e.type === "look" || def.pixel) {
      img ??= ctx.getImageData(0, 0, c.width, c.height);
      if (e.type === "look") applyLook(img, String(e.p.preset ?? "cinematico"), p.amount);
      else def.pixel!(img, p, t);
    } else if (def.canvas) { flushPx(); def.canvas(ctx, c, p, t, pool); }
  }
  flushCss(); flushPx();
}

export function motionOf(fx: { type: string; on: boolean; p: Record<string, number | string> }[], t: number): Motion {
  const m: Motion = { dx: 0, dy: 0, rot: 0, scale: 1 };
  for (const e of fx) {
    const def = FX_BY_TYPE[e.type]; if (!e.on || !def?.motion) continue;
    const p: Record<string, number> = {}; for (const pr of def.params) p[pr.key] = Number(e.p[pr.key] ?? pr.def);
    const r = def.motion(p, t); m.dx += r.dx; m.dy += r.dy; m.rot += r.rot; m.scale *= r.scale;
  }
  return m;
}

/** Recorte (chroma key) por distância de cor no espaço YCbCr. */
export function chromaKey(d: ImageData, hex: string, sim: number, smooth: number, spill: number) {
  const kr = parseInt(hex.slice(1, 3), 16), kg = parseInt(hex.slice(3, 5), 16), kb = parseInt(hex.slice(5, 7), 16);
  const cb0 = -0.168736 * kr - 0.331264 * kg + 0.5 * kb, cr0 = 0.5 * kr - 0.418688 * kg - 0.081312 * kb;
  const s = sim * 120, sm = Math.max(1, smooth * 120);
  const domG = kg >= kr && kg >= kb, domB = kb > kg && kb >= kr;
  const a = d.data;
  for (let i = 0; i < a.length; i += 4) {
    const r = a[i], g = a[i + 1], b = a[i + 2];
    const cb = -0.168736 * r - 0.331264 * g + 0.5 * b, cr = 0.5 * r - 0.418688 * g - 0.081312 * b;
    const dist = Math.hypot(cb - cb0, cr - cr0);
    let alpha = dist < s ? 0 : dist < s + sm ? (dist - s) / sm : 1;
    if (alpha < 1 && spill > 0) {
      if (domG) { const m = (r + b) / 2; if (g > m) a[i + 1] = g - (g - m) * spill; }
      else if (domB) { const m = (r + g) / 2; if (b > m) a[i + 2] = b - (b - m) * spill; }
    }
    alpha = Math.min(1, alpha);
    a[i + 3] = a[i + 3] * alpha;
  }
}

// ── Animações ────────────────────────────────────────────────────────────────
export interface AnimState { dx: number; dy: number; scale: number; sx: number; rot: number; opacity: number; blur: number; reveal: number; type: number }
export const NO_ANIM: AnimState = { dx: 0, dy: 0, scale: 1, sx: 1, rot: 0, opacity: 1, blur: 0, reveal: 1, type: 1 };

export const ANIM_IN: { id: string; label: string }[] = [
  { id: "fade", label: "Esmaecer" }, { id: "slide-left", label: "Deslizar da direita" }, { id: "slide-right", label: "Deslizar da esquerda" },
  { id: "slide-up", label: "Subir de baixo" }, { id: "slide-down", label: "Descer do topo" }, { id: "zoom-in", label: "Aproximar" },
  { id: "zoom-out", label: "Afastar" }, { id: "pop", label: "Estourar (pop)" }, { id: "bounce", label: "Quicar" }, { id: "spin", label: "Girar" },
  { id: "flip", label: "Virar" }, { id: "blur", label: "Desfoque" }, { id: "rise", label: "Surgir" }, { id: "wipe", label: "Revelar (cortina)" },
  { id: "typewriter", label: "Máquina de escrever (texto)" }, { id: "drop", label: "Cair" }, { id: "swing", label: "Balançar para dentro" },
];
export const ANIM_LOOP: { id: string; label: string }[] = [
  { id: "pulse", label: "Pulsar" }, { id: "float", label: "Flutuar" }, { id: "sway", label: "Balançar" }, { id: "spin", label: "Girar sem parar" },
  { id: "shake", label: "Tremer" }, { id: "flicker", label: "Piscar" }, { id: "heartbeat", label: "Batimento" }, { id: "wobble", label: "Gelatina" },
  { id: "breathe", label: "Respirar" }, { id: "orbit", label: "Órbita" },
];

/** Estado de uma animação de entrada/saída: x = progresso 0..1 (1 = repouso). */
function inState(type: string, x: number): Partial<AnimState> {
  const o = 1 - x, e = 1 - Math.pow(o, 3);
  switch (type) {
    case "fade": return { opacity: x };
    case "slide-left": return { dx: 0.6 * (1 - e), opacity: Math.min(1, x * 3) };
    case "slide-right": return { dx: -0.6 * (1 - e), opacity: Math.min(1, x * 3) };
    case "slide-up": return { dy: 0.5 * (1 - e), opacity: Math.min(1, x * 3) };
    case "slide-down": return { dy: -0.5 * (1 - e), opacity: Math.min(1, x * 3) };
    case "zoom-in": return { scale: 0.4 + 0.6 * e, opacity: x };
    case "zoom-out": return { scale: 1.8 - 0.8 * e, opacity: x };
    case "pop": { const c1 = 1.70158, c3 = c1 + 1; const b = 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); return { scale: Math.max(0, b), opacity: Math.min(1, x * 4) }; }
    case "bounce": { const n1 = 7.5625, d1 = 2.75; let y = x; if (y < 1 / d1) y = n1 * y * y; else if (y < 2 / d1) y = n1 * (y -= 1.5 / d1) * y + 0.75; else if (y < 2.5 / d1) y = n1 * (y -= 2.25 / d1) * y + 0.9375; else y = n1 * (y -= 2.625 / d1) * y + 0.984375; return { dy: -(1 - y) * 0.6 }; }
    case "spin": return { rot: -360 * (1 - e), scale: 0.3 + 0.7 * e, opacity: x };
    case "flip": return { sx: Math.max(0.01, e) };
    case "blur": return { blur: 30 * (1 - e), opacity: x };
    case "rise": return { dy: 0.08 * (1 - e), opacity: x };
    case "wipe": return { reveal: e };
    case "typewriter": return { type: x };
    case "drop": return { dy: -0.15 * (1 - e), scale: 1.3 - 0.3 * e, opacity: x };
    case "swing": return { rot: 25 * Math.sin((1 - e) * Math.PI * 2) * (1 - e), opacity: Math.min(1, x * 3) };
    default: return {};
  }
}
function loopState(type: string, t: number, period: number): Partial<AnimState> {
  const ph = (t / Math.max(0.1, period)) * Math.PI * 2;
  switch (type) {
    case "pulse": return { scale: 1 + 0.06 * Math.sin(ph) };
    case "float": return { dy: 0.015 * Math.sin(ph) };
    case "sway": return { rot: 5 * Math.sin(ph) };
    case "spin": return { rot: (t / period) * 360 };
    case "shake": { const R = rng(Math.floor(t * 30)); return { dx: (R() - 0.5) * 0.01, dy: (R() - 0.5) * 0.01 }; }
    case "flicker": return { opacity: rng(Math.floor(t * 12))() < 0.15 ? 0.3 : 1 };
    case "heartbeat": { const p = (t / period) % 1; const b = p < 0.12 ? Math.sin(p / 0.12 * Math.PI) : p < 0.3 && p > 0.18 ? Math.sin((p - 0.18) / 0.12 * Math.PI) * 0.6 : 0; return { scale: 1 + 0.1 * b }; }
    case "wobble": return { sx: 1 + 0.05 * Math.sin(ph * 2), scale: 1 - 0.03 * Math.sin(ph * 2) };
    case "breathe": return { scale: 1 + 0.03 * Math.sin(ph), opacity: 0.85 + 0.15 * Math.sin(ph) };
    case "orbit": return { dx: 0.02 * Math.cos(ph), dy: 0.02 * Math.sin(ph) };
    default: return {};
  }
}
function merge(a: AnimState, b: Partial<AnimState>): AnimState {
  return {
    dx: a.dx + (b.dx ?? 0), dy: a.dy + (b.dy ?? 0), scale: a.scale * (b.scale ?? 1), sx: a.sx * (b.sx ?? 1), rot: a.rot + (b.rot ?? 0),
    opacity: a.opacity * (b.opacity ?? 1), blur: a.blur + (b.blur ?? 0), reveal: Math.min(a.reveal, b.reveal ?? 1), type: Math.min(a.type, b.type ?? 1),
  };
}
export function animAt(anim: { in: { type: string; dur: number } | null; out: { type: string; dur: number } | null; loop: { type: string; dur: number } | null }, local: number, dur: number): AnimState {
  let s = { ...NO_ANIM };
  if (anim.in && local < anim.in.dur) s = merge(s, inState(anim.in.type, Math.max(0, local / anim.in.dur)));
  if (anim.out && local > dur - anim.out.dur) {
    const x = Math.max(0, (dur - local) / anim.out.dur);
    const st = inState(anim.out.type, x);
    // saída é o espelho da entrada
    s = merge(s, { ...st, dx: st.dx !== undefined ? -st.dx : undefined, dy: st.dy !== undefined ? -st.dy : undefined, rot: st.rot !== undefined ? -st.rot : undefined });
  }
  if (anim.loop) s = merge(s, loopState(anim.loop.type, local, anim.loop.dur));
  return s;
}

// ── Transições ───────────────────────────────────────────────────────────────
export const TRANSITIONS: { id: string; label: string; cat: string }[] = [
  { id: "dissolve", label: "Dissolver", cat: "Básicas" }, { id: "black", label: "Passar pelo preto", cat: "Básicas" },
  { id: "white", label: "Passar pelo branco", cat: "Básicas" }, { id: "flash", label: "Flash", cat: "Básicas" },
  { id: "wipe-left", label: "Cortina para a esquerda", cat: "Cortinas" }, { id: "wipe-right", label: "Cortina para a direita", cat: "Cortinas" },
  { id: "wipe-up", label: "Cortina para cima", cat: "Cortinas" }, { id: "wipe-down", label: "Cortina para baixo", cat: "Cortinas" },
  { id: "circle-open", label: "Círculo abrindo", cat: "Cortinas" }, { id: "circle-close", label: "Círculo fechando", cat: "Cortinas" },
  { id: "diagonal", label: "Diagonal", cat: "Cortinas" }, { id: "blinds", label: "Persianas", cat: "Cortinas" }, { id: "split", label: "Abrir ao meio", cat: "Cortinas" },
  { id: "push-left", label: "Empurrar para a esquerda", cat: "Movimento" }, { id: "push-right", label: "Empurrar para a direita", cat: "Movimento" },
  { id: "push-up", label: "Empurrar para cima", cat: "Movimento" }, { id: "push-down", label: "Empurrar para baixo", cat: "Movimento" },
  { id: "slide-left", label: "Deslizar por cima", cat: "Movimento" }, { id: "zoom-in", label: "Zoom para dentro", cat: "Movimento" },
  { id: "zoom-out", label: "Zoom para fora", cat: "Movimento" }, { id: "spin", label: "Giro", cat: "Movimento" }, { id: "whip", label: "Chicote (whip pan)", cat: "Movimento" },
  { id: "blur", label: "Desfoque", cat: "Efeitos" }, { id: "glitch", label: "Glitch", cat: "Efeitos" }, { id: "pixelate", label: "Pixelar", cat: "Efeitos" },
  { id: "luma", label: "Luminância", cat: "Efeitos" }, { id: "rgb", label: "Separação RGB", cat: "Efeitos" },
];

/** Desenha a transição de A (saindo) para B (entrando) com progresso p (0..1). */
export function drawTransition(ctx: Canvas2D, type: string, A: AnyCanvas, B: AnyCanvas, p: number, w: number, h: number, pool: CanvasPool) {
  const e = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
  const both = (aa: number, ba: number) => { ctx.globalAlpha = aa; ctx.drawImage(A, 0, 0); ctx.globalAlpha = ba; ctx.drawImage(B, 0, 0); ctx.globalAlpha = 1; };
  const clipB = (path: (c: Canvas2D) => void) => { ctx.drawImage(A, 0, 0); ctx.save(); ctx.beginPath(); path(ctx); ctx.clip(); ctx.drawImage(B, 0, 0); ctx.restore(); };
  switch (type) {
    case "black": case "white": {
      ctx.drawImage(p < 0.5 ? A : B, 0, 0);
      ctx.fillStyle = type === "black" ? "#000" : "#fff"; ctx.globalAlpha = 1 - Math.abs(p - 0.5) * 2; ctx.fillRect(0, 0, w, h); ctx.globalAlpha = 1; return;
    }
    case "flash": both(1, e); ctx.fillStyle = "#fff"; ctx.globalAlpha = Math.max(0, 1 - Math.abs(p - 0.5) * 3); ctx.fillRect(0, 0, w, h); ctx.globalAlpha = 1; return;
    case "wipe-left": return clipB((c) => c.rect(w * (1 - e), 0, w * e + 1, h));
    case "wipe-right": return clipB((c) => c.rect(0, 0, w * e, h));
    case "wipe-up": return clipB((c) => c.rect(0, h * (1 - e), w, h * e + 1));
    case "wipe-down": return clipB((c) => c.rect(0, 0, w, h * e));
    case "circle-open": return clipB((c) => c.arc(w / 2, h / 2, Math.hypot(w, h) / 2 * e, 0, Math.PI * 2));
    case "circle-close": { ctx.drawImage(B, 0, 0); ctx.save(); ctx.beginPath(); ctx.arc(w / 2, h / 2, Math.hypot(w, h) / 2 * (1 - e), 0, Math.PI * 2); ctx.clip(); ctx.drawImage(A, 0, 0); ctx.restore(); return; }
    case "diagonal": return clipB((c) => { const k = e * (w + h) * 1.05; c.moveTo(0, 0); c.lineTo(k, 0); c.lineTo(0, k); c.closePath(); });
    case "blinds": return clipB((c) => { const n = 10; for (let i = 0; i < n; i++) c.rect(0, i * h / n, w, (h / n) * e + 0.5); });
    case "split": return clipB((c) => c.rect(w / 2 * (1 - e), 0, w * e, h));
    case "push-left": ctx.drawImage(A, -w * e, 0); ctx.drawImage(B, w * (1 - e), 0); return;
    case "push-right": ctx.drawImage(A, w * e, 0); ctx.drawImage(B, -w * (1 - e), 0); return;
    case "push-up": ctx.drawImage(A, 0, -h * e); ctx.drawImage(B, 0, h * (1 - e)); return;
    case "push-down": ctx.drawImage(A, 0, h * e); ctx.drawImage(B, 0, -h * (1 - e)); return;
    case "slide-left": ctx.drawImage(A, 0, 0); ctx.drawImage(B, w * (1 - e), 0); return;
    case "zoom-in": {
      const s = 1 + e * 0.8; ctx.globalAlpha = 1 - e; ctx.drawImage(A, w * (1 - s) / 2, h * (1 - s) / 2, w * s, h * s);
      const sb = 0.6 + 0.4 * e; ctx.globalAlpha = e; ctx.drawImage(B, w * (1 - sb) / 2, h * (1 - sb) / 2, w * sb, h * sb); ctx.globalAlpha = 1; return;
    }
    case "zoom-out": {
      const s = 1 - e * 0.5; ctx.globalAlpha = 1 - e; ctx.drawImage(A, w * (1 - s) / 2, h * (1 - s) / 2, w * s, h * s);
      const sb = 1.5 - 0.5 * e; ctx.globalAlpha = e; ctx.drawImage(B, w * (1 - sb) / 2, h * (1 - sb) / 2, w * sb, h * sb); ctx.globalAlpha = 1; return;
    }
    case "spin": {
      const src = p < 0.5 ? A : B; const k = p < 0.5 ? e * 2 : (1 - e) * 2; ctx.save(); ctx.translate(w / 2, h / 2); ctx.rotate(k * Math.PI); const s = 1 - 0.6 * k; ctx.scale(s, s); ctx.drawImage(src, -w / 2, -h / 2); ctx.restore(); return;
    }
    case "whip": {
      const src = p < 0.5 ? A : B; const off = p < 0.5 ? -w * e * 2 : w * (1 - e) * 2; ctx.filter = `blur(${Math.max(0, 1 - Math.abs(p - 0.5) * 2) * 30}px)`; ctx.drawImage(src, off, 0); ctx.filter = "none"; return;
    }
    case "blur": { const b = Math.max(0, 1 - Math.abs(p - 0.5) * 2) * 25; ctx.filter = `blur(${b}px)`; both(1, e); ctx.filter = "none"; return; }
    case "glitch": {
      both(1, p > 0.5 ? 1 : 0); const R = rng(Math.floor(p * 40) + 3); const k = Math.max(0, 1 - Math.abs(p - 0.5) * 2);
      const o = pool.get(w, h); ctx2d(o).drawImage(ctx.canvas as AnyCanvas, 0, 0);
      for (let i = 0; i < 12; i++) { const y = R() * h, bh = R() * h * 0.1; ctx.drawImage(o, 0, y, w, bh, (R() - 0.5) * w * 0.3 * k, y, w, bh); }
      pool.put(o); return;
    }
    case "pixelate": {
      const k = Math.max(0, 1 - Math.abs(p - 0.5) * 2); const bs = Math.max(1, Math.round(k * 50)); const sw = Math.max(1, Math.round(w / bs)), sh = Math.max(1, Math.round(h / bs));
      const s = pool.get(sw, sh); ctx2d(s).drawImage(p < 0.5 ? A : B, 0, 0, sw, sh); ctx.imageSmoothingEnabled = false; ctx.drawImage(s, 0, 0, w, h); ctx.imageSmoothingEnabled = true; pool.put(s); return;
    }
    case "luma": {
      ctx.drawImage(A, 0, 0); const m = pool.get(w, h); const mx = ctx2d(m); mx.drawImage(B, 0, 0); const d = mx.getImageData(0, 0, w, h); const a = d.data;
      for (let i = 0; i < a.length; i += 4) { const l = (0.299 * a[i] + 0.587 * a[i + 1] + 0.114 * a[i + 2]) / 255; a[i + 3] = a[i + 3] * Math.max(0, Math.min(1, (e * 1.4 - (1 - l) * 0.4 - 0.0) * 2.5)); }
      mx.putImageData(d, 0, 0); ctx.drawImage(m, 0, 0); pool.put(m); return;
    }
    case "rgb": {
      both(1, e); const k = Math.max(0, 1 - Math.abs(p - 0.5) * 2) * 30;
      ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = 0.25; ctx.drawImage(p < 0.5 ? A : B, k, 0); ctx.drawImage(p < 0.5 ? A : B, -k, 0); ctx.restore(); return;
    }
    default: both(1, e);
  }
}
