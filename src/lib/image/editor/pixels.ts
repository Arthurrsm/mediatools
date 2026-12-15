/**
 * Algoritmos de pixel do editor: seleção (letreiro, laço, varinha mágica), balde de tinta, degradê,
 * filtros (estilo menu Filtro do Photoshop) e ferramentas de retoque (carimbo, desfoque/nitidez,
 * subexposição/superexposição). Tudo roda no navegador, em canvas e ImageData.
 */
import { toLocal, type Layer, type Pt } from "./model";

export const canvas = (w: number, h: number) => {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
  return c;
};
export const copyCanvas = (src: HTMLCanvasElement) => { const c = canvas(src.width, src.height); c.getContext("2d")!.drawImage(src, 0, 0); return c; };

// ── Seleção (máscara do tamanho do documento: alfa 255 = selecionado) ────────
export type SelMode = "new" | "add" | "sub" | "inter";
/** Junta uma forma nova à seleção atual conforme o modo. feather = suavização em px. */
export function combineSel(cur: HTMLCanvasElement | null, shape: HTMLCanvasElement, mode: SelMode, feather: number): HTMLCanvasElement | null {
  let s = shape;
  if (feather > 0) s = blurMask(shape, feather);
  if (mode === "new" || !cur) return mode === "sub" ? null : s;
  const out = copyCanvas(cur), x = out.getContext("2d")!;
  x.globalCompositeOperation = mode === "add" ? "source-over" : mode === "sub" ? "destination-out" : "destination-in";
  x.drawImage(s, 0, 0);
  return out;
}
export function blurMask(m: HTMLCanvasElement, r: number) {
  const out = canvas(m.width, m.height), x = out.getContext("2d")!;
  const BIG = 20000;
  x.shadowColor = "#fff"; x.shadowBlur = r * 2; x.shadowOffsetX = BIG;
  x.drawImage(m, -BIG, 0);
  return out;
}
export function shapeSel(w: number, h: number, draw: (x: CanvasRenderingContext2D) => void) {
  const c = canvas(w, h), x = c.getContext("2d")!;
  x.fillStyle = "#fff"; x.beginPath(); draw(x); x.fill();
  return c;
}
export function invertSel(sel: HTMLCanvasElement | null, w: number, h: number) {
  const c = canvas(w, h), x = c.getContext("2d")!;
  x.fillStyle = "#fff"; x.fillRect(0, 0, w, h);
  if (sel) { x.globalCompositeOperation = "destination-out"; x.drawImage(sel, 0, 0); }
  return c;
}
export const allSel = (w: number, h: number) => invertSel(null, w, h);
/** Caixa da seleção (ou null se vazia). */
export function selBounds(sel: HTMLCanvasElement) {
  const d = sel.getContext("2d")!.getImageData(0, 0, sel.width, sel.height).data;
  let x1 = sel.width, y1 = sel.height, x2 = -1, y2 = -1;
  for (let y = 0; y < sel.height; y++) for (let x = 0, i = y * sel.width * 4 + 3; x < sel.width; x++, i += 4) {
    if (d[i] > 8) { if (x < x1) x1 = x; if (x > x2) x2 = x; if (y < y1) y1 = y; if (y > y2) y2 = y; }
  }
  return x2 < 0 ? null : { x: x1, y: y1, w: x2 - x1 + 1, h: y2 - y1 + 1 };
}
/** Contorno "formigas" da seleção, desenhado em ctx (já na escala de tela), com espessura de 1 px de tela. */
export function selOutline(sel: HTMLCanvasElement, scale: number, phase = 0): HTMLCanvasElement {
  const w = Math.max(1, Math.round(sel.width * scale)), h = Math.max(1, Math.round(sel.height * scale));
  const m = canvas(w, h), mx = m.getContext("2d")!;
  mx.imageSmoothingEnabled = scale < 1;
  mx.drawImage(sel, 0, 0, w, h);
  // binariza
  const id = mx.getImageData(0, 0, w, h), d = id.data;
  const on = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) on[i] = d[i * 4 + 3] > 127 ? 1 : 0;
  const out = mx.createImageData(w, h), o = out.data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (!on[i]) continue;
    const edge = x === 0 || y === 0 || x === w - 1 || y === h - 1 || !on[i - 1] || !on[i + 1] || !on[i - w] || !on[i + w];
    if (!edge) continue;
    const dark = Math.floor((x + y + phase) / 4) % 2 === 0;
    o[i * 4] = o[i * 4 + 1] = o[i * 4 + 2] = dark ? 0 : 255; o[i * 4 + 3] = 255;
  }
  mx.putImageData(out, 0, 0);
  return m;
}
/** Desenha a seleção (em coordenadas do documento) no espaço de pixels da camada (sw × sh). */
export function setLayerSpace(x: CanvasRenderingContext2D, l: Layer, sw: number, sh: number) {
  x.setTransform(1, 0, 0, 1, 0, 0);
  x.scale(sw / Math.max(1e-6, l.w), sh / Math.max(1e-6, l.h));
  x.translate(l.w / 2, l.h / 2);
  x.scale(l.flipX ? -1 : 1, l.flipY ? -1 : 1);
  x.rotate((-l.rotation * Math.PI) / 180);
  x.translate(-(l.x + l.w / 2), -(l.y + l.h / 2));
}
export function selInLayer(sel: HTMLCanvasElement, l: Layer, sw: number, sh: number) {
  const c = canvas(sw, sh), x = c.getContext("2d")!;
  setLayerSpace(x, l, sw, sh);
  x.drawImage(sel, 0, 0);
  return c;
}
/** Ponto do documento → pixel da imagem de uma camada. */
export function docToSrc(l: Layer, p: Pt, sw: number, sh: number): Pt {
  const q = toLocal(l, p);
  return { x: ((q.x + l.w / 2) * sw) / l.w, y: ((q.y + l.h / 2) * sh) / l.h };
}

// ── Varinha mágica e balde de tinta ──────────────────────────────────────────
/** Região de cor parecida a partir de (sx, sy). Devolve uma máscara (alfa) do tamanho da imagem. */
export function floodRegion(img: ImageData, sx: number, sy: number, tolerance: number, contiguous: boolean): Uint8Array {
  const { width: w, height: h, data: d } = img;
  const out = new Uint8Array(w * h);
  sx = Math.floor(sx); sy = Math.floor(sy);
  if (sx < 0 || sy < 0 || sx >= w || sy >= h) return out;
  const i0 = (sy * w + sx) * 4;
  const r0 = d[i0], g0 = d[i0 + 1], b0 = d[i0 + 2], a0 = d[i0 + 3];
  const t = tolerance;
  const match = (p: number) => {
    const j = p * 4;
    return Math.abs(d[j] - r0) <= t && Math.abs(d[j + 1] - g0) <= t && Math.abs(d[j + 2] - b0) <= t && Math.abs(d[j + 3] - a0) <= t;
  };
  if (!contiguous) { for (let p = 0; p < w * h; p++) if (match(p)) out[p] = 255; return out; }
  const stack = [sy * w + sx];
  while (stack.length) {
    const p = stack.pop()!;
    if (out[p]) continue;
    const y = Math.floor(p / w);
    let x1 = p - y * w, x2 = x1;
    while (x1 > 0 && !out[y * w + x1 - 1] && match(y * w + x1 - 1)) x1--;
    while (x2 < w - 1 && !out[y * w + x2 + 1] && match(y * w + x2 + 1)) x2++;
    for (let x = x1; x <= x2; x++) {
      out[y * w + x] = 255;
      if (y > 0) { const q = (y - 1) * w + x; if (!out[q] && match(q)) stack.push(q); }
      if (y < h - 1) { const q = (y + 1) * w + x; if (!out[q] && match(q)) stack.push(q); }
    }
  }
  return out;
}
export function alphaToCanvas(a: Uint8Array, w: number, h: number) {
  const c = canvas(w, h), x = c.getContext("2d")!, img = x.createImageData(w, h);
  for (let i = 0; i < w * h; i++) { img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = 255; img.data[i * 4 + 3] = a[i]; }
  x.putImageData(img, 0, 0);
  return c;
}

// ── Filtros ──────────────────────────────────────────────────────────────────
export interface FilterDef { id: string; label: string; params: { key: string; label: string; min: number; max: number; def: number; unit?: string }[] }
export const FILTERS: FilterDef[] = [
  { id: "gaussian", label: "Desfoque gaussiano", params: [{ key: "radius", label: "Raio", min: 1, max: 100, def: 5, unit: "px" }] },
  { id: "motion", label: "Desfoque de movimento", params: [{ key: "angle", label: "Ângulo", min: -90, max: 90, def: 0, unit: "°" }, { key: "dist", label: "Distância", min: 2, max: 200, def: 20, unit: "px" }] },
  { id: "sharpen", label: "Máscara de nitidez", params: [{ key: "amount", label: "Quantidade", min: 10, max: 500, def: 100, unit: "%" }, { key: "radius", label: "Raio", min: 1, max: 20, def: 2, unit: "px" }] },
  { id: "noise", label: "Adicionar ruído", params: [{ key: "amount", label: "Quantidade", min: 1, max: 100, def: 15, unit: "%" }, { key: "mono", label: "Monocromático (0/1)", min: 0, max: 1, def: 1 }] },
  { id: "median", label: "Reduzir ruído (mediana)", params: [{ key: "radius", label: "Raio", min: 1, max: 5, def: 1, unit: "px" }] },
  { id: "pixelate", label: "Mosaico (pixelizar)", params: [{ key: "cell", label: "Tamanho da célula", min: 2, max: 200, def: 12, unit: "px" }] },
  { id: "huesat", label: "Matiz/Saturação", params: [{ key: "hue", label: "Matiz", min: -180, max: 180, def: 0, unit: "°" }, { key: "sat", label: "Saturação", min: -100, max: 100, def: 0 }, { key: "light", label: "Luminosidade", min: -100, max: 100, def: 0 }] },
  { id: "levels", label: "Níveis", params: [{ key: "black", label: "Preto", min: 0, max: 253, def: 0 }, { key: "gamma", label: "Meios-tons (×100)", min: 10, max: 999, def: 100 }, { key: "white", label: "Branco", min: 2, max: 255, def: 255 }] },
  { id: "brightness", label: "Brilho/Contraste", params: [{ key: "brightness", label: "Brilho", min: -150, max: 150, def: 0 }, { key: "contrast", label: "Contraste", min: -100, max: 100, def: 0 }] },
  { id: "colorbal", label: "Equilíbrio de cores", params: [{ key: "r", label: "Ciano ↔ Vermelho", min: -100, max: 100, def: 0 }, { key: "g", label: "Magenta ↔ Verde", min: -100, max: 100, def: 0 }, { key: "b", label: "Amarelo ↔ Azul", min: -100, max: 100, def: 0 }] },
  { id: "vibrance", label: "Vibratilidade", params: [{ key: "amount", label: "Vibratilidade", min: -100, max: 100, def: 40 }] },
  { id: "autotone", label: "Tom automático", params: [] },
  { id: "desaturate", label: "Dessaturar", params: [] },
  { id: "invert", label: "Inverter", params: [] },
  { id: "sepia", label: "Sépia", params: [{ key: "amount", label: "Intensidade", min: 0, max: 100, def: 100, unit: "%" }] },
  { id: "posterize", label: "Posterizar", params: [{ key: "levels", label: "Níveis", min: 2, max: 32, def: 4 }] },
  { id: "threshold", label: "Limiar", params: [{ key: "level", label: "Nível", min: 1, max: 255, def: 128 }] },
  { id: "emboss", label: "Entalhe", params: [{ key: "amount", label: "Quantidade", min: 10, max: 300, def: 100, unit: "%" }] },
  { id: "edges", label: "Localizar bordas", params: [] },
  { id: "vignette", label: "Vinheta", params: [{ key: "amount", label: "Quantidade", min: -100, max: 100, def: 50 }, { key: "size", label: "Tamanho", min: 0, max: 100, def: 50, unit: "%" }] },
  { id: "halftone", label: "Meio-tom em cores", params: [{ key: "cell", label: "Raio máximo", min: 3, max: 40, def: 8, unit: "px" }] },
];
export const filterDefaults = (f: FilterDef) => Object.fromEntries(f.params.map((p) => [p.key, p.def])) as Record<string, number>;

const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);
function boxBlurH(src: Float32Array, dst: Float32Array, w: number, h: number, r: number) {
  const k = 1 / (r + r + 1);
  for (let y = 0; y < h; y++) for (let c = 0; c < 4; c++) {
    const row = y * w;
    let acc = 0;
    for (let x = -r - 1; x < r; x++) acc += src[(row + Math.min(w - 1, Math.max(0, x))) * 4 + c];
    for (let x = 0; x < w; x++) {
      acc += src[(row + Math.min(w - 1, x + r)) * 4 + c] - src[(row + Math.max(0, x - r - 1)) * 4 + c];
      dst[(row + x) * 4 + c] = acc * k;
    }
  }
}
function boxBlurV(src: Float32Array, dst: Float32Array, w: number, h: number, r: number) {
  const k = 1 / (r + r + 1);
  for (let x = 0; x < w; x++) for (let c = 0; c < 4; c++) {
    let acc = 0;
    for (let y = -r - 1; y < r; y++) acc += src[(Math.min(h - 1, Math.max(0, y)) * w + x) * 4 + c];
    for (let y = 0; y < h; y++) {
      acc += src[(Math.min(h - 1, y + r) * w + x) * 4 + c] - src[(Math.max(0, y - r - 1) * w + x) * 4 + c];
      dst[(y * w + x) * 4 + c] = acc * k;
    }
  }
}
/** Desfoque gaussiano aproximado (3 passadas de caixa), com alfa pré-multiplicado para não escurecer as bordas. */
export function gaussian(img: ImageData, radius: number): ImageData {
  const { width: w, height: h, data: d } = img;
  const a = new Float32Array(d.length), b = new Float32Array(d.length);
  for (let i = 0; i < d.length; i += 4) { const al = d[i + 3] / 255; a[i] = d[i] * al; a[i + 1] = d[i + 1] * al; a[i + 2] = d[i + 2] * al; a[i + 3] = d[i + 3]; }
  const sigma = radius / 2, n = 3;
  const wIdeal = Math.sqrt((12 * sigma * sigma) / n + 1);
  let wl = Math.floor(wIdeal); if (wl % 2 === 0) wl--;
  const m = Math.round((12 * sigma * sigma - n * wl * wl - 4 * n * wl - 3 * n) / (-4 * wl - 4));
  for (let i = 0; i < n; i++) {
    const r = Math.max(0, Math.round(((i < m ? wl : wl + 2) - 1) / 2));
    boxBlurH(a, b, w, h, r); boxBlurV(b, a, w, h, r);
  }
  const out = new ImageData(w, h), o = out.data;
  for (let i = 0; i < d.length; i += 4) {
    const al = a[i + 3];
    o[i + 3] = al;
    const k = al > 0 ? 255 / al : 0;
    o[i] = clamp(a[i] * k); o[i + 1] = clamp(a[i + 1] * k); o[i + 2] = clamp(a[i + 2] * k);
  }
  return out;
}
function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}
function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t: number) => { if (t < 0) t += 1; if (t > 1) t -= 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255];
}
function convolve(img: ImageData, k: number[], bias = 0, keepAlpha = true): ImageData {
  const { width: w, height: h, data: d } = img;
  const out = new ImageData(w, h), o = out.data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0;
    for (let ky = -1; ky <= 1; ky++) for (let kx = -1; kx <= 1; kx++) {
      const j = ((Math.min(h - 1, Math.max(0, y + ky)) * w) + Math.min(w - 1, Math.max(0, x + kx))) * 4, kv = k[(ky + 1) * 3 + kx + 1];
      r += d[j] * kv; g += d[j + 1] * kv; b += d[j + 2] * kv;
    }
    const i = (y * w + x) * 4;
    o[i] = clamp(r + bias); o[i + 1] = clamp(g + bias); o[i + 2] = clamp(b + bias); o[i + 3] = keepAlpha ? d[i + 3] : 255;
  }
  return out;
}
/** Aplica um filtro e devolve uma nova tela. */
export function runFilter(src: HTMLCanvasElement, id: string, p: Record<string, number>): HTMLCanvasElement {
  const w = src.width, h = src.height;
  const out = canvas(w, h), ox = out.getContext("2d")!;
  if (id === "pixelate") {
    const cell = Math.max(2, p.cell), sw = Math.max(1, Math.round(w / cell)), sh = Math.max(1, Math.round(h / cell));
    const small = canvas(sw, sh), sx = small.getContext("2d")!;
    sx.drawImage(src, 0, 0, sw, sh);
    ox.imageSmoothingEnabled = false; ox.drawImage(small, 0, 0, w, h);
    return out;
  }
  if (id === "motion") {
    const a = (p.angle * Math.PI) / 180, n = Math.max(2, Math.min(64, Math.round(p.dist / 2)));
    for (let i = 0; i < n; i++) {
      const t = (i / (n - 1) - 0.5) * p.dist;
      ox.globalAlpha = 1 / (i + 1);
      ox.drawImage(src, Math.cos(a) * t, -Math.sin(a) * t);
    }
    return out;
  }
  if (id === "halftone") {
    const cell = Math.max(3, p.cell) * 2;
    const sx = src.getContext("2d")!.getImageData(0, 0, w, h).data;
    for (let y = 0; y < h; y += cell) for (let x = 0; x < w; x += cell) {
      const j = (Math.min(h - 1, Math.floor(y + cell / 2)) * w + Math.min(w - 1, Math.floor(x + cell / 2))) * 4;
      if (sx[j + 3] < 8) continue;
      const lum = (sx[j] * 0.299 + sx[j + 1] * 0.587 + sx[j + 2] * 0.114) / 255;
      const r = (cell / 2) * Math.sqrt(1 - lum) * 1.3;
      ox.fillStyle = `rgba(${sx[j]},${sx[j + 1]},${sx[j + 2]},${sx[j + 3] / 255})`;
      ox.beginPath(); ox.arc(x + cell / 2, y + cell / 2, Math.max(0.6, r), 0, Math.PI * 2); ox.fill();
    }
    return out;
  }
  const img = src.getContext("2d")!.getImageData(0, 0, w, h);
  const d = img.data;
  let res: ImageData = img;
  switch (id) {
    case "gaussian": res = gaussian(img, p.radius); break;
    case "sharpen": {
      const bl = gaussian(img, p.radius * 2).data, k = p.amount / 100;
      for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) d[i + c] = clamp(d[i + c] + (d[i + c] - bl[i + c]) * k);
      break;
    }
    case "noise": {
      const a = p.amount * 2.55;
      for (let i = 0; i < d.length; i += 4) {
        const n0 = (Math.random() - 0.5) * 2 * a;
        for (let c = 0; c < 3; c++) d[i + c] = clamp(d[i + c] + (p.mono ? n0 : (Math.random() - 0.5) * 2 * a));
      }
      break;
    }
    case "median": {
      const r = Math.round(p.radius), src2 = new Uint8ClampedArray(d), buf: number[][] = [[], [], []];
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        buf[0].length = buf[1].length = buf[2].length = 0;
        for (let yy = Math.max(0, y - r); yy <= Math.min(h - 1, y + r); yy++) for (let xx = Math.max(0, x - r); xx <= Math.min(w - 1, x + r); xx++) {
          const j = (yy * w + xx) * 4; buf[0].push(src2[j]); buf[1].push(src2[j + 1]); buf[2].push(src2[j + 2]);
        }
        const i = (y * w + x) * 4;
        for (let c = 0; c < 3; c++) { const b = buf[c].sort((m, n) => m - n); d[i + c] = b[b.length >> 1]; }
      }
      break;
    }
    case "huesat": {
      const dh = p.hue / 360, ds = p.sat / 100, dl = p.light / 100;
      for (let i = 0; i < d.length; i += 4) {
        let [hh, s, l] = rgbToHsl(d[i], d[i + 1], d[i + 2]);
        hh = (hh + dh + 1) % 1;
        s = ds >= 0 ? s + (1 - s) * ds * s : s * (1 + ds);
        l = dl >= 0 ? l + (1 - l) * dl : l * (1 + dl);
        const [r, g, b] = hslToRgb(hh, Math.max(0, Math.min(1, s)), Math.max(0, Math.min(1, l)));
        d[i] = r; d[i + 1] = g; d[i + 2] = b;
      }
      break;
    }
    case "levels": {
      const lut = new Uint8ClampedArray(256), g = 1 / (p.gamma / 100), lo = p.black, hi = Math.max(lo + 1, p.white);
      for (let v = 0; v < 256; v++) lut[v] = 255 * Math.pow(Math.max(0, Math.min(1, (v - lo) / (hi - lo))), g);
      for (let i = 0; i < d.length; i += 4) { d[i] = lut[d[i]]; d[i + 1] = lut[d[i + 1]]; d[i + 2] = lut[d[i + 2]]; }
      break;
    }
    case "brightness": {
      const c = p.contrast / 100, f = c >= 0 ? 1 / Math.max(0.01, 1 - c) : 1 + c, b = p.brightness;
      for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) d[i + k] = clamp((d[i + k] + b - 128) * f + 128);
      break;
    }
    case "colorbal": {
      for (let i = 0; i < d.length; i += 4) { d[i] = clamp(d[i] + p.r * 0.8); d[i + 1] = clamp(d[i + 1] + p.g * 0.8); d[i + 2] = clamp(d[i + 2] + p.b * 0.8); }
      break;
    }
    case "vibrance": {
      const a = p.amount / 100;
      for (let i = 0; i < d.length; i += 4) {
        const mx = Math.max(d[i], d[i + 1], d[i + 2]), avg = (d[i] + d[i + 1] + d[i + 2]) / 3;
        const amt = ((Math.abs(mx - avg) * 2) / 255) * -a * 3 + a;
        for (let k = 0; k < 3; k++) if (d[i + k] !== mx) d[i + k] = clamp(d[i + k] + (mx - d[i + k]) * -amt);
      }
      break;
    }
    case "autotone": {
      for (let c = 0; c < 3; c++) {
        const hist = new Uint32Array(256); let n = 0;
        for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 0) { hist[d[i + c]]++; n++; }
        const cut = n * 0.005; let lo = 0, hi = 255, acc = 0;
        for (; lo < 255; lo++) { acc += hist[lo]; if (acc > cut) break; }
        acc = 0;
        for (; hi > 0; hi--) { acc += hist[hi]; if (acc > cut) break; }
        if (hi <= lo) continue;
        for (let i = 0; i < d.length; i += 4) d[i + c] = clamp(((d[i + c] - lo) * 255) / (hi - lo));
      }
      break;
    }
    case "desaturate": for (let i = 0; i < d.length; i += 4) { const v = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114; d[i] = d[i + 1] = d[i + 2] = v; } break;
    case "invert": for (let i = 0; i < d.length; i += 4) { d[i] = 255 - d[i]; d[i + 1] = 255 - d[i + 1]; d[i + 2] = 255 - d[i + 2]; } break;
    case "sepia": {
      const k = p.amount / 100;
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i], g = d[i + 1], b = d[i + 2];
        d[i] = clamp(r + ((r * 0.393 + g * 0.769 + b * 0.189) - r) * k);
        d[i + 1] = clamp(g + ((r * 0.349 + g * 0.686 + b * 0.168) - g) * k);
        d[i + 2] = clamp(b + ((r * 0.272 + g * 0.534 + b * 0.131) - b) * k);
      }
      break;
    }
    case "posterize": {
      const n = Math.max(2, Math.round(p.levels)), step = 255 / (n - 1);
      for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) d[i + c] = Math.round(Math.round(d[i + c] / step) * step);
      break;
    }
    case "threshold": for (let i = 0; i < d.length; i += 4) { const v = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114 >= p.level ? 255 : 0; d[i] = d[i + 1] = d[i + 2] = v; } break;
    case "emboss": {
      const k = p.amount / 100;
      res = convolve(img, [-2 * k, -k, 0, -k, 1, k, 0, k, 2 * k], 0);
      for (let i = 0; i < res.data.length; i += 4) { const v = (res.data[i] + res.data[i + 1] + res.data[i + 2]) / 3; res.data[i] = res.data[i + 1] = res.data[i + 2] = clamp(v * 0.5 + 64); }
      break;
    }
    case "edges": {
      const gx = convolve(img, [-1, 0, 1, -2, 0, 2, -1, 0, 1], 128), gy = convolve(img, [-1, -2, -1, 0, 0, 0, 1, 2, 1], 128);
      res = new ImageData(w, h);
      for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) {
        res.data[i + c] = clamp(255 - Math.hypot(gx.data[i + c] - 128, gy.data[i + c] - 128));
      }
      for (let i = 3; i < d.length; i += 4) res.data[i] = d[i];
      break;
    }
    case "vignette": {
      const cx = w / 2, cy = h / 2, maxR = Math.hypot(cx, cy), inner = (p.size / 100) * maxR * 0.9, a = p.amount / 100;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const r = Math.hypot(x - cx, y - cy), t = r <= inner ? 0 : Math.min(1, (r - inner) / Math.max(1, maxR - inner));
        const f = t * t * a, i = (y * w + x) * 4;
        for (let c = 0; c < 3; c++) d[i + c] = clamp(f >= 0 ? d[i + c] * (1 - f) : d[i + c] + (255 - d[i + c]) * -f);
      }
      break;
    }
  }
  ox.putImageData(res, 0, 0);
  return out;
}
/** Junta o resultado do filtro com o original só dentro da seleção (já no espaço da imagem). */
export function mixBySelection(orig: HTMLCanvasElement, filtered: HTMLCanvasElement, sel: HTMLCanvasElement) {
  const out = copyCanvas(orig), x = out.getContext("2d")!;
  x.globalCompositeOperation = "destination-out"; x.drawImage(sel, 0, 0);
  const f = copyCanvas(filtered), fx = f.getContext("2d")!;
  fx.globalCompositeOperation = "destination-in"; fx.drawImage(sel, 0, 0);
  x.globalCompositeOperation = "lighter"; x.drawImage(f, 0, 0);
  return out;
}

// ── Retoque (pinceladas sobre a imagem da camada) ────────────────────────────
export type RetouchMode = "clone" | "blur" | "sharpen" | "dodge" | "burn" | "saturate" | "desaturate" | "smudge";
/**
 * Uma "carimbada" circular em (c) no espaço da imagem. r = raio em px da imagem, strength 0–1.
 * Para o carimbo, `from` é a imagem de origem (cópia do início do traço) e (ox, oy) o deslocamento até a origem.
 */
export function dab(dst: HTMLCanvasElement, mode: RetouchMode, c: Pt, r: number, strength: number, opts: { from?: HTMLCanvasElement; ox?: number; oy?: number; prev?: Pt } = {}) {
  const x = dst.getContext("2d", { willReadFrequently: true })!;
  if (mode === "clone" && opts.from) {
    const t = canvas(r * 2 + 2, r * 2 + 2), tx = t.getContext("2d")!;
    tx.drawImage(opts.from, -(c.x + (opts.ox ?? 0) - r - 1), -(c.y + (opts.oy ?? 0) - r - 1));
    const g = tx.createRadialGradient(r + 1, r + 1, r * 0.6, r + 1, r + 1, r);
    g.addColorStop(0, `rgba(0,0,0,${strength})`); g.addColorStop(1, "rgba(0,0,0,0)");
    tx.globalCompositeOperation = "destination-in"; tx.fillStyle = g; tx.fillRect(0, 0, t.width, t.height);
    x.drawImage(t, c.x - r - 1, c.y - r - 1);
    return;
  }
  if (mode === "smudge" && opts.prev) {
    const t = canvas(r * 2 + 2, r * 2 + 2), tx = t.getContext("2d")!;
    tx.drawImage(dst, -(opts.prev.x - r - 1), -(opts.prev.y - r - 1));
    const g = tx.createRadialGradient(r + 1, r + 1, r * 0.3, r + 1, r + 1, r);
    g.addColorStop(0, `rgba(0,0,0,${strength})`); g.addColorStop(1, "rgba(0,0,0,0)");
    tx.globalCompositeOperation = "destination-in"; tx.fillStyle = g; tx.fillRect(0, 0, t.width, t.height);
    x.drawImage(t, c.x - r - 1, c.y - r - 1);
    return;
  }
  const x1 = Math.max(0, Math.floor(c.x - r - 1)), y1 = Math.max(0, Math.floor(c.y - r - 1));
  const x2 = Math.min(dst.width, Math.ceil(c.x + r + 1)), y2 = Math.min(dst.height, Math.ceil(c.y + r + 1));
  const w = x2 - x1, h = y2 - y1;
  if (w <= 0 || h <= 0) return;
  const img = x.getImageData(x1, y1, w, h), d = img.data;
  const base = mode === "blur" ? gaussian(img, Math.max(1, r / 6)).data : mode === "sharpen" ? convolve(img, [0, -1, 0, -1, 5, -1, 0, -1, 0]).data : null;
  for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) {
    const dist = Math.hypot(xx + x1 - c.x, y + y1 - c.y);
    if (dist > r) continue;
    const f = strength * (1 - (dist / r) ** 2), i = (y * w + xx) * 4;
    if (base) for (let k = 0; k < 3; k++) d[i + k] = d[i + k] + (base[i + k] - d[i + k]) * f;
    else if (mode === "dodge") for (let k = 0; k < 3; k++) d[i + k] = d[i + k] + (255 - d[i + k]) * f * 0.25;
    else if (mode === "burn") for (let k = 0; k < 3; k++) d[i + k] = d[i + k] * (1 - f * 0.25);
    else if (mode === "saturate" || mode === "desaturate") {
      const avg = (d[i] + d[i + 1] + d[i + 2]) / 3, k0 = mode === "saturate" ? f * 0.3 : -f * 0.3;
      for (let k = 0; k < 3; k++) d[i + k] = clamp(d[i + k] + (d[i + k] - avg) * k0);
    }
  }
  x.putImageData(img, x1, y1);
}
