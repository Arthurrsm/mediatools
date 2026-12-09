/**
 * Decodificação e codificação de imagens no navegador.
 * - Canvas para PNG/JPEG/WebP (e AVIF quando o navegador suporta);
 * - Encoders próprios para BMP e ICO;
 * - FFmpeg.wasm como alternativa para TIFF/GIF e para decodificar formatos
 *   que o navegador não abre.
 */
import { engine } from "@/lib/engine/engine";
import { AppError } from "@/lib/errors";
import { limits } from "@/config/limits";

export type ImageFormat = "png" | "jpg" | "webp" | "avif" | "bmp" | "ico" | "gif" | "tiff";

export const imageFormats: { value: ImageFormat; label: string; lossy: boolean }[] = [
  { value: "png", label: "PNG", lossy: false },
  { value: "jpg", label: "JPG / JPEG", lossy: true },
  { value: "webp", label: "WebP", lossy: true },
  { value: "avif", label: "AVIF", lossy: true },
  { value: "gif", label: "GIF (256 cores)", lossy: false },
  { value: "bmp", label: "BMP", lossy: false },
  { value: "tiff", label: "TIFF", lossy: false },
  { value: "ico", label: "ICO (ícone)", lossy: false },
];

const mime: Record<ImageFormat, string> = {
  png: "image/png", jpg: "image/jpeg", webp: "image/webp", avif: "image/avif", bmp: "image/bmp", ico: "image/x-icon", gif: "image/gif", tiff: "image/tiff",
};

const encodeSupport = new Map<string, boolean>();
export async function canvasSupports(type: string): Promise<boolean> {
  if (encodeSupport.has(type)) return encodeSupport.get(type)!;
  const c = document.createElement("canvas");
  c.width = c.height = 2;
  const b = await new Promise<Blob | null>((r) => c.toBlob(r, type, 0.8));
  const ok = !!b && b.type === type;
  encodeSupport.set(type, ok);
  return ok;
}

export interface Decoded { bitmap: ImageBitmap | HTMLImageElement; width: number; height: number }

/** Decodifica qualquer imagem; se o navegador não suportar o formato, converte com FFmpeg. */
export async function decodeImage(file: Blob, name = "imagem"): Promise<Decoded> {
  let d: Decoded | null = null;
  try {
    if (file.type === "image/svg+xml" || name.toLowerCase().endsWith(".svg")) {
      const url = URL.createObjectURL(file);
      try {
        const img = new Image();
        img.src = url;
        await img.decode();
        const w = img.naturalWidth || 1024, h = img.naturalHeight || 1024;
        d = { bitmap: img, width: w, height: h };
      } finally { setTimeout(() => URL.revokeObjectURL(url), 5000); }
    } else {
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" } as ImageBitmapOptions);
      d = { bitmap: bmp, width: bmp.width, height: bmp.height };
    }
  } catch {
    // Fallback: FFmpeg decodifica (ex.: TIFF) e devolve PNG
    const { files } = await engine.run({
      label: "Decodificando imagem", inputs: [{ data: file, name }], outputs: ["decoded.png"],
      args: ({ inputs, out }) => ["-i", inputs[0], "-frames:v", "1", `${out}/decoded.png`],
    });
    if (!files[0]) throw new AppError(`Não foi possível abrir a imagem "${name}".`);
    const bmp = await createImageBitmap(files[0].blob);
    d = { bitmap: bmp, width: bmp.width, height: bmp.height };
  }
  if (d.width * d.height > limits.maxImageMegapixels * 1e6) throw new AppError(`Imagem muito grande (${Math.round((d.width * d.height) / 1e6)} MP). Limite: ${limits.maxImageMegapixels} MP.`);
  return d;
}

export function drawToCanvas(d: Decoded, w = d.width, h = d.height, background?: string): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  if (background) { ctx.fillStyle = background; ctx.fillRect(0, 0, c.width, c.height); }
  ctx.drawImage(d.bitmap, 0, 0, c.width, c.height);
  return c;
}

/** Redução em etapas (melhor qualidade ao diminuir muito a imagem). */
export function resizeHQ(d: Decoded, w: number, h: number): HTMLCanvasElement {
  let src: CanvasImageSource = d.bitmap;
  let sw = d.width, sh = d.height;
  while (sw / 2 > w && sh / 2 > h) {
    const c = document.createElement("canvas");
    c.width = Math.round(sw / 2); c.height = Math.round(sh / 2);
    const ctx = c.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(src, 0, 0, c.width, c.height);
    src = c; sw = c.width; sh = c.height;
  }
  const out = document.createElement("canvas");
  out.width = Math.max(1, Math.round(w)); out.height = Math.max(1, Math.round(h));
  const ctx = out.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, 0, 0, out.width, out.height);
  return out;
}

function toBlob(c: HTMLCanvasElement, type: string, q?: number): Promise<Blob> {
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new AppError("Falha ao codificar a imagem."))), type, q));
}

function encodeBmp(c: HTMLCanvasElement): Blob {
  const { width: w, height: h } = c;
  const data = c.getContext("2d")!.getImageData(0, 0, w, h).data;
  const row = Math.ceil((w * 3) / 4) * 4;
  const size = 54 + row * h;
  const buf = new ArrayBuffer(size);
  const v = new DataView(buf);
  v.setUint16(0, 0x4d42, true); v.setUint32(2, size, true); v.setUint32(10, 54, true);
  v.setUint32(14, 40, true); v.setInt32(18, w, true); v.setInt32(22, h, true); v.setUint16(26, 1, true); v.setUint16(28, 24, true);
  v.setUint32(34, row * h, true); v.setInt32(38, 2835, true); v.setInt32(42, 2835, true);
  const bytes = new Uint8Array(buf);
  for (let y = 0; y < h; y++) {
    let o = 54 + (h - 1 - y) * row;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const a = data[i + 3] / 255; // compõe sobre branco
      bytes[o++] = Math.round(data[i + 2] * a + 255 * (1 - a));
      bytes[o++] = Math.round(data[i + 1] * a + 255 * (1 - a));
      bytes[o++] = Math.round(data[i] * a + 255 * (1 - a));
    }
  }
  return new Blob([buf], { type: "image/bmp" });
}

/** ICO com várias resoluções (PNG embutido, suportado desde o Windows Vista). */
async function encodeIco(d: Decoded, sizes = [16, 32, 48, 64, 128, 256]): Promise<Blob> {
  const pngs: Uint8Array[] = [];
  for (const s of sizes) {
    const c = document.createElement("canvas");
    c.width = c.height = s;
    const ctx = c.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    const scale = Math.min(s / d.width, s / d.height);
    const w = d.width * scale, h = d.height * scale;
    ctx.drawImage(d.bitmap, (s - w) / 2, (s - h) / 2, w, h);
    pngs.push(new Uint8Array(await (await toBlob(c, "image/png")).arrayBuffer()));
  }
  const head = new DataView(new ArrayBuffer(6 + 16 * sizes.length));
  head.setUint16(2, 1, true); head.setUint16(4, sizes.length, true);
  let offset = 6 + 16 * sizes.length;
  sizes.forEach((s, i) => {
    const o = 6 + i * 16;
    head.setUint8(o, s >= 256 ? 0 : s); head.setUint8(o + 1, s >= 256 ? 0 : s);
    head.setUint16(o + 4, 1, true); head.setUint16(o + 6, 32, true);
    head.setUint32(o + 8, pngs[i].length, true); head.setUint32(o + 12, offset, true);
    offset += pngs[i].length;
  });
  return new Blob([head.buffer, ...(pngs as BlobPart[])], { type: "image/x-icon" });
}

async function viaFFmpeg(c: HTMLCanvasElement, fmt: "gif" | "tiff", quality: number): Promise<Blob> {
  const png = await toBlob(c, "image/png");
  const outName = `out.${fmt}`;
  const args: Record<string, string[]> = {
    gif: ["-filter_complex", "split[a][b];[a]palettegen=reserve_transparent=1[p];[b][p]paletteuse"],
    tiff: ["-compression_algo", "deflate"],
  };
  const { files } = await engine.run({
    label: `Codificando ${fmt.toUpperCase()}`, inputs: [{ data: png, name: "in.png" }], outputs: [outName],
    args: ({ inputs, out }) => ["-i", inputs[0], ...args[fmt], "-frames:v", "1", `${out}/${outName}`],
  });
  if (!files[0]) throw new AppError(`Não foi possível gerar ${fmt.toUpperCase()}.`);
  return files[0].blob;
}

/**
 * Codifica o canvas no formato pedido. `quality` 1..100.
 * Formatos sem canal alfa (JPG, BMP) recebem fundo branco.
 */
export async function encodeImage(c: HTMLCanvasElement, fmt: ImageFormat, quality = 85, source?: Decoded): Promise<Blob> {
  const q = Math.min(1, Math.max(0.01, quality / 100));
  switch (fmt) {
    case "png": return toBlob(c, "image/png");
    case "jpg": return toBlob(flatten(c), "image/jpeg", q);
    case "webp":
      if (!(await canvasSupports("image/webp"))) throw new AppError("Este navegador não gera WebP (no Safari antigo). Use PNG ou JPG.");
      return toBlob(c, "image/webp", q);
    case "avif":
      // O núcleo FFmpeg.wasm não inclui codificador AV1: AVIF depende do navegador.
      if (await canvasSupports("image/avif")) return toBlob(c, "image/avif", q);
      throw new AppError("Este navegador não consegue gerar AVIF. Use WebP, que tem compressão parecida e é suportado em todos os navegadores modernos.", "unsupported");
    case "bmp": return encodeBmp(c);
    case "ico": return encodeIco(source ?? { bitmap: c as unknown as ImageBitmap, width: c.width, height: c.height });
    case "gif": return viaFFmpeg(c, "gif", quality);
    case "tiff": return viaFFmpeg(c, "tiff", quality);
  }
}

function flatten(c: HTMLCanvasElement): HTMLCanvasElement {
  const o = document.createElement("canvas");
  o.width = c.width; o.height = c.height;
  const ctx = o.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, o.width, o.height);
  ctx.drawImage(c, 0, 0);
  return o;
}

export const imageExt = (f: ImageFormat) => (f === "jpg" ? "jpg" : f);
export const imageMime = (f: ImageFormat) => mime[f];
