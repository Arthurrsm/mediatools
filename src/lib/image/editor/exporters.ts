// Exportação do editor para formatos com camadas ou vetoriais: SVG, PDF, AI (PDF compatível com o Illustrator) e PSD.
// Formas, linhas, setas e traços do pincel saem como vetores sempre que possível; o que não tem equivalente
// (imagens, efeitos, máscaras, máscaras de recorte) sai como imagem embutida na posição certa.
import { hasFx, kidsOf, renderLayers, type Blend, type Doc, type Layer, type ShapeLayer, type TextLayer } from "./model";

// ── Utilidades ───────────────────────────────────────────────────────────────
type M = [number, number, number, number, number, number]; // a b c d e f (como DOMMatrix 2D)
const mul = (m: M, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
/** Matriz local → documento de uma camada (centro, rotação, espelhamento). */
function layerMatrix(l: Layer): M {
  const a = (l.rotation * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const fx = l.flipX ? -1 : 1, fy = l.flipY ? -1 : 1;
  return [c * fx, s * fx, -s * fy, c * fy, l.x + l.w / 2, l.y + l.h / 2];
}
const n = (v: number) => (Math.round(v * 100) / 100).toString();
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const isNormal = (b?: Blend) => !b || b === "source-over";

/** Caminho como lista de comandos já em coordenadas do documento (só M, L, C e Z). */
class Path {
  d: string[] = [];
  constructor(private m: M) {}
  M(x: number, y: number) { const [a, b] = mul(this.m, x, y); this.d.push(`M${n(a)} ${n(b)}`); return this; }
  L(x: number, y: number) { const [a, b] = mul(this.m, x, y); this.d.push(`L${n(a)} ${n(b)}`); return this; }
  C(x1: number, y1: number, x2: number, y2: number, x: number, y: number) {
    const p = [mul(this.m, x1, y1), mul(this.m, x2, y2), mul(this.m, x, y)];
    this.d.push(`C${p.map(([a, b]) => `${n(a)} ${n(b)}`).join(" ")}`); return this;
  }
  Q(px: number, py: number, qx: number, qy: number, x: number, y: number) { // quadrática → cúbica
    return this.C(px + (2 / 3) * (qx - px), py + (2 / 3) * (qy - py), x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), x, y);
  }
  Z() { this.d.push("Z"); return this; }
  ellipse(cx: number, cy: number, rx: number, ry: number) {
    const k = 0.5522847498;
    return this.M(cx + rx, cy).C(cx + rx, cy + ry * k, cx + rx * k, cy + ry, cx, cy + ry).C(cx - rx * k, cy + ry, cx - rx, cy + ry * k, cx - rx, cy)
      .C(cx - rx, cy - ry * k, cx - rx * k, cy - ry, cx, cy - ry).C(cx + rx * k, cy - ry, cx + rx, cy - ry * k, cx + rx, cy).Z();
  }
  toString() { return this.d.join(" "); }
}

export interface VecPart { d: string; fill?: string; stroke?: string; width?: number }
/** Partes vetoriais de uma camada simples, ou null se ela precisa virar imagem. */
export function vectorParts(l: Layer): VecPart[] | null {
  if (l.kind === "image" || l.kind === "group" || l.kind === "text" || l.mask || hasFx(l)) return null;
  const m = layerMatrix(l), { w, h } = l;
  const out: VecPart[] = [];
  if (l.kind === "brush") {
    const p = l.pts, X = (i: number) => -w / 2 + p[i] * w, Y = (i: number) => -h / 2 + p[i + 1] * h;
    const path = new Path(m).M(X(0), Y(0));
    if (p.length === 2) path.L(X(0) + 0.01, Y(0));
    let cx = X(0), cy = Y(0);
    for (let i = 2; i < p.length - 2; i += 2) {
      const ex = (X(i) + X(i + 2)) / 2, ey = (Y(i) + Y(i + 2)) / 2;
      path.Q(cx, cy, X(i), Y(i), ex, ey); cx = ex; cy = ey;
    }
    if (p.length > 2) path.L(X(p.length - 2), Y(p.length - 2));
    out.push({ d: path.toString(), stroke: l.stroke, width: Math.max(1, l.strokeW) });
    return out;
  }
  if (l.kind === "line" || l.kind === "arrow") {
    const x1 = -w / 2, y1 = -h / 2, x2 = w / 2, y2 = h / 2, sw = Math.max(1, l.strokeW);
    const ang = Math.atan2(y2 - y1, x2 - x1), head = Math.max(10, sw * 3.5);
    const ex = l.kind === "arrow" ? x2 - Math.cos(ang) * head * 0.8 : x2, ey = l.kind === "arrow" ? y2 - Math.sin(ang) * head * 0.8 : y2;
    out.push({ d: new Path(m).M(x1, y1).L(ex, ey).toString(), stroke: l.stroke, width: sw });
    if (l.kind === "arrow") {
      out.push({ d: new Path(m).M(x2, y2).L(x2 - Math.cos(ang - 0.45) * head, y2 - Math.sin(ang - 0.45) * head).L(x2 - Math.cos(ang + 0.45) * head, y2 - Math.sin(ang + 0.45) * head).Z().toString(), fill: l.stroke });
    }
    return out;
  }
  const path = new Path(m);
  if (l.kind === "ellipse") path.ellipse(0, 0, Math.abs(w) / 2, Math.abs(h) / 2);
  else if (l.kind === "triangle") path.M(0, -h / 2).L(w / 2, h / 2).L(-w / 2, h / 2).Z();
  else if (l.kind === "star") {
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 === 0 ? 0.5 : 0.2;
      const px = Math.cos(a) * r * w, py = Math.sin(a) * r * h + h * 0.05;
      if (i === 0) path.M(px, py); else path.L(px, py);
    }
    path.Z();
  } else {
    const r = Math.min((l as ShapeLayer).radius || 0, Math.abs(w) / 2, Math.abs(h) / 2), x0 = -w / 2, y0 = -h / 2;
    if (r > 0) {
      const k = 0.5522847498 * r;
      path.M(x0 + r, y0).L(x0 + w - r, y0).C(x0 + w - r + k, y0, x0 + w, y0 + r - k, x0 + w, y0 + r).L(x0 + w, y0 + h - r)
        .C(x0 + w, y0 + h - r + k, x0 + w - r + k, y0 + h, x0 + w - r, y0 + h).L(x0 + r, y0 + h)
        .C(x0 + r - k, y0 + h, x0, y0 + h - r + k, x0, y0 + h - r).L(x0, y0 + r).C(x0, y0 + r - k, x0 + r - k, y0, x0 + r, y0).Z();
    } else path.M(x0, y0).L(x0 + w, y0).L(x0 + w, y0 + h).L(x0, y0 + h).Z();
  }
  out.push({ d: path.toString(), fill: l.fillOn ? l.fill : undefined, stroke: l.strokeOn && l.strokeW > 0 ? l.stroke : undefined, width: l.strokeW });
  return out;
}

/** Recorta uma tela do tamanho do documento na área com pixels. */
function trim(c: HTMLCanvasElement) {
  const d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
  let x1 = c.width, y1 = c.height, x2 = -1, y2 = -1;
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) if (d[(y * c.width + x) * 4 + 3]) {
    if (x < x1) x1 = x; if (x > x2) x2 = x; if (y < y1) y1 = y; if (y > y2) y2 = y;
  }
  if (x2 < 0) return null;
  const o = document.createElement("canvas");
  o.width = x2 - x1 + 1; o.height = y2 - y1 + 1;
  o.getContext("2d")!.drawImage(c, -x1, -y1);
  return { canvas: o, x: x1, y: y1 };
}
const subtree = (all: Layer[], id: string): Layer[] => {
  const out: Layer[] = [];
  const walk = (p: string) => { for (const k of kidsOf(all, p)) { out.push(k); if (k.kind === "group") walk(k.id); } };
  walk(id);
  return out;
};
/**
 * Pixels de uma camada (ou grupo, ou camada + as de recorte acima dela) sozinha, sem a opacidade e o modo de mesclagem
 * dela mesma (quem exporta aplica esses dois). Visível mesmo se estiver oculta.
 */
export function rasterNode(doc: Doc, l: Layer, clipped: Layer[] = [], keepOwn = false) {
  const root = { ...l, parent: null, visible: true, ...(keepOwn ? {} : { opacity: 100, blend: "source-over" as Blend }) } as Layer;
  const list: Layer[] = [root, ...(l.kind === "group" ? subtree(doc.layers, l.id) : [])];
  for (const c of clipped) list.push({ ...c, parent: null }, ...(c.kind === "group" ? subtree(doc.layers, c.id) : []));
  return trim(renderLayers(doc, list));
}
async function pngBytes(c: HTMLCanvasElement) {
  const b = await new Promise<Blob>((res, rej) => c.toBlob((x) => (x ? res(x) : rej(new Error("Falha ao gerar a imagem."))), "image/png"));
  return new Uint8Array(await b.arrayBuffer());
}
const toB64 = (u: Uint8Array) => { let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };

/** Camadas irmãs em grupos de recorte: [base, ...camadas com recorte acima dela]. */
function clusters(sibs: Layer[]) {
  const out: Layer[][] = [];
  for (const l of sibs) { if (l.clip && out.length) out[out.length - 1].push(l); else out.push([l]); }
  return out;
}

// ── SVG ──────────────────────────────────────────────────────────────────────
export async function exportSVG(doc: Doc): Promise<Blob> {
  const parts: string[] = [];
  const style = (l: Layer) => `${l.opacity < 100 ? ` opacity="${l.opacity / 100}"` : ""}${isNormal(l.blend) ? "" : ` style="mix-blend-mode:${l.blend}"`}`;
  const id = (l: Layer) => ` id="${esc(l.name.replace(/\s+/g, "_"))}_${l.id}"`;
  const image = async (l: Layer, r: { canvas: HTMLCanvasElement; x: number; y: number }) =>
    `<image${id(l)}${style(l)} x="${r.x}" y="${r.y}" width="${r.canvas.width}" height="${r.canvas.height}" href="data:image/png;base64,${toB64(await pngBytes(r.canvas))}"/>`;
  const walk = async (parent: string | null, indent: string) => {
    for (const cl of clusters(kidsOf(doc.layers, parent))) {
      const l = cl[0];
      if (!l.visible) continue;
      const clipped = cl.slice(1).filter((x) => x.visible);
      if (clipped.length || (l.kind === "group" && hasFx(l))) {
        const r = rasterNode(doc, l, clipped);
        if (r) parts.push(indent + (await image(l, r)));
      } else if (l.kind === "group") {
        parts.push(`${indent}<g${id(l)}${style(l)}>`);
        await walk(l.id, indent + "  ");
        parts.push(`${indent}</g>`);
      } else if (l.kind === "text" && !l.mask && !hasFx(l)) {
        parts.push(indent + textSVG(l, style(l), id(l)));
      } else {
        const v = vectorParts(l);
        if (v) {
          const body = v.map((p) => `<path d="${p.d}" fill="${p.fill ?? "none"}"${p.stroke ? ` stroke="${p.stroke}" stroke-width="${n(p.width ?? 1)}" stroke-linecap="round" stroke-linejoin="round"` : ""}/>`);
          parts.push(body.length === 1 ? `${indent}<g${id(l)}${style(l)}>${body[0]}</g>` : `${indent}<g${id(l)}${style(l)}>${body.join("")}</g>`);
        } else {
          const r = rasterNode(doc, l);
          if (r) parts.push(indent + (await image(l, r)));
        }
      }
    }
  };
  await walk(null, "  ");
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${doc.w}" height="${doc.h}" viewBox="0 0 ${doc.w} ${doc.h}">
${doc.bg ? `  <rect id="Fundo" width="${doc.w}" height="${doc.h}" fill="${doc.bg}"/>\n` : ""}${parts.join("\n")}
</svg>
`;
  return new Blob([svg], { type: "image/svg+xml" });
}
function textSVG(t: TextLayer, st: string, idAttr: string) {
  const m = layerMatrix(t);
  const pad = t.strokeOn ? t.strokeW : 0;
  const x = t.align === "left" ? -t.w / 2 + pad + 2 : t.align === "right" ? t.w / 2 - pad - 2 : 0;
  const anchor = t.align === "left" ? "start" : t.align === "right" ? "end" : "middle";
  const lines = t.text.split("\n").map((line, i) => {
    const y = -t.h / 2 + pad + t.size * 1.2 * (i + 0.5);
    return `<tspan x="${n(x)}" y="${n(y)}">${esc(line) || " "}</tspan>`;
  }).join("");
  const stroke = t.strokeOn && t.strokeW > 0 ? ` stroke="${t.stroke}" stroke-width="${n(t.strokeW * 2)}" stroke-linejoin="round" paint-order="stroke"` : "";
  return `<text${idAttr}${st} transform="matrix(${m.map(n).join(" ")})" font-family="${esc(t.font)}" font-size="${n(t.size)}" font-weight="${t.bold ? 700 : 400}"${t.italic ? ' font-style="italic"' : ""} text-anchor="${anchor}" dominant-baseline="central" fill="${t.fillOn ? t.fill : "none"}"${stroke} xml:space="preserve">${lines}</text>`;
}

// ── PDF (e AI) ───────────────────────────────────────────────────────────────
const PDF_BLEND: Partial<Record<string, string>> = {
  multiply: "Multiply", screen: "Screen", overlay: "Overlay", darken: "Darken", lighten: "Lighten", "color-dodge": "ColorDodge",
  "color-burn": "ColorBurn", "hard-light": "HardLight", "soft-light": "SoftLight", difference: "Difference", exclusion: "Exclusion",
};
const hexRgb = (hex: string) => {
  const h = hex.replace("#", ""), f = h.length === 3 ? h.split("").map((c) => c + c).join("") : h.slice(0, 6);
  return [0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16) / 255) as [number, number, number];
};
/** PDF de uma página do tamanho da imagem (1 px = 1 pt). Com ai = true, sai com os dados do Illustrator (PDF compatível). */
export async function exportPDF(doc: Doc, opts: { title?: string; ai?: boolean } = {}): Promise<Blob> {
  const { PDFDocument, rgb, BlendMode, LineCapStyle, LineJoinStyle } = await import("pdf-lib");
  const pdf = await PDFDocument.create();
  pdf.setTitle(opts.title || "Imagem");
  pdf.setCreator("MediaTools");
  pdf.setProducer("MediaTools (pdf-lib)");
  const page = pdf.addPage([doc.w, doc.h]);
  if (doc.bg) { const [r, g, b] = hexRgb(doc.bg); page.drawRectangle({ x: 0, y: 0, width: doc.w, height: doc.h, color: rgb(r, g, b) }); }
  const blendOf = (b?: Blend) => (BlendMode as Record<string, string>)[PDF_BLEND[b ?? ""] ?? "Normal"] as (typeof BlendMode)[keyof typeof BlendMode];
  const drawRaster = async (r: { canvas: HTMLCanvasElement; x: number; y: number }, opacity: number, blend?: Blend) => {
    const img = await pdf.embedPng(await pngBytes(r.canvas));
    page.drawImage(img, { x: r.x, y: doc.h - r.y - r.canvas.height, width: r.canvas.width, height: r.canvas.height, opacity, blendMode: blendOf(blend) });
  };
  /** inherited: opacidade herdada dos grupos (o PDF não tem grupos com opacidade; multiplica nos filhos). */
  const walk = async (parent: string | null, inherited: number) => {
    for (const cl of clusters(kidsOf(doc.layers, parent))) {
      const l = cl[0];
      if (!l.visible) continue;
      const op = (l.opacity / 100) * inherited;
      const clipped = cl.slice(1).filter((x) => x.visible);
      const groupFlat = l.kind === "group" && isNormal(l.blend) && !hasFx(l) && !clipped.length;
      if (groupFlat) { await walk(l.id, op); continue; }
      const v = !clipped.length && l.kind !== "group" ? vectorParts(l) : null;
      if (v && (isNormal(l.blend) || PDF_BLEND[l.blend!])) {
        for (const p of v) {
          const fill = p.fill ? hexRgb(p.fill) : null, stroke = p.stroke ? hexRgb(p.stroke) : null;
          page.drawSvgPath(p.d, {
            x: 0, y: doc.h,
            color: fill ? rgb(...fill) : undefined, opacity: op,
            borderColor: stroke ? rgb(...stroke) : undefined, borderWidth: stroke ? p.width : 0, borderOpacity: op,
            borderLineCap: LineCapStyle.Round, borderLineJoin: LineJoinStyle.Round, blendMode: blendOf(l.blend),
          } as Parameters<typeof page.drawSvgPath>[1]);
        }
        continue;
      }
      const r = rasterNode(doc, l, clipped);
      if (r) await drawRaster(r, op, l.blend);
    }
  };
  await walk(null, 1);
  const bytes = await pdf.save({ useObjectStreams: false });
  return new Blob([bytes as BlobPart], { type: opts.ai ? "application/postscript" : "application/pdf" });
}

// ── PSD (Photoshop, com camadas) ─────────────────────────────────────────────
const PSD_BLEND: Record<string, string> = {
  "source-over": "normal", multiply: "multiply", screen: "screen", overlay: "overlay", darken: "darken", lighten: "lighten",
  "color-dodge": "color dodge", "color-burn": "color burn", "hard-light": "hard light", "soft-light": "soft light",
  difference: "difference", exclusion: "exclusion", hue: "hue", saturation: "saturation", color: "color", luminosity: "luminosity",
};
export async function exportPSD(doc: Doc, composite: HTMLCanvasElement): Promise<Blob> {
  const { writePsdUint8Array } = await import("ag-psd");
  type PsdLayer = NonNullable<Parameters<typeof writePsdUint8Array>[0]["children"]>[number];
  const blank = () => { const c = document.createElement("canvas"); c.width = 1; c.height = 1; return c; };
  const build = (parent: string | null): PsdLayer[] => {
    const out: PsdLayer[] = [];
    for (const l of kidsOf(doc.layers, parent)) {
      const common = {
        name: l.name, opacity: l.opacity / 100, hidden: !l.visible, clipping: !!l.clip,
        blendMode: (PSD_BLEND[l.blend ?? "source-over"] ?? "normal") as PsdLayer["blendMode"],
      };
      if (l.kind === "group" && !hasFx(l)) {
        out.push({ ...common, blendMode: (isNormal(l.blend) ? "pass through" : common.blendMode) as PsdLayer["blendMode"], opened: true, children: build(l.id) });
        continue;
      }
      const r = rasterNode(doc, l);
      out.push({ ...common, left: r?.x ?? 0, top: r?.y ?? 0, canvas: r?.canvas ?? blank() });
    }
    return out; // de baixo para cima, como o ag-psd espera
  };
  const children = build(null);
  if (doc.bg) {
    const c = document.createElement("canvas"); c.width = doc.w; c.height = doc.h;
    const x = c.getContext("2d")!; x.fillStyle = doc.bg; x.fillRect(0, 0, doc.w, doc.h);
    children.unshift({ name: "Fundo", left: 0, top: 0, canvas: c });
  }
  const bytes = writePsdUint8Array({ width: doc.w, height: doc.h, canvas: composite, children }, { generateThumbnail: true });
  return new Blob([bytes as BlobPart], { type: "image/vnd.adobe.photoshop" });
}
