/**
 * Conversor universal: um grafo de conversões diretas (arestas). Para cada par
 * origem → destino, procura o caminho mais curto passando só por formatos
 * intermediários seguros (HTML, PDF, PNG). Sem caminho = conversão incompatível,
 * com uma explicação clara.
 */
import type { ResultItem } from "@/components/tool/Results";
import { AppError } from "@/lib/errors";
import { baseName } from "@/lib/format";
import { engine } from "@/lib/engine/engine";
import { probe, summarize } from "@/lib/engine/probe";
import { audioEncodeArgs, audioEncodeArgsForVideo, containerFlags, videoEncodeArgs, type AudioFormat, type VideoFormat } from "@/lib/engine/presets";
import { decodeImage, drawToCanvas, encodeImage, type Decoded, type ImageFormat } from "@/lib/image/codec";
import { parseSubtitles, serializeSubtitles, type SubFormat } from "@/lib/subtitles";
import { formatById, familyLabel, extFor, type FormatDef } from "./formats";
import { bodyOf, docxToHtml, htmlToDocx, htmlToMarkdown, htmlToPdf, htmlToText, mdToHtml, odtToHtml, pptxToHtml, readText, rtfToHtml, txtToHtml, wrapHtml } from "./doc";
import { imagesToPdf, pdfToHtmlImages, pdfToHtmlText, pdfToText, renderPdfPages, type PageSize } from "./pdf";
import { readTable, workbookToHtml, writeTable } from "./table";

export interface ConvertOptions {
  /** Qualidade 1–100 das imagens com perda */
  quality: number;
  /** Resolução das páginas de PDF convertidas em imagem */
  dpi: number;
  /** PDF → Word/HTML: texto editável ou páginas como imagem */
  pdfMode: "text" | "image";
  /** Imagem → PDF */
  pageSize: PageSize;
  margin: number;
  /** Imagem → SVG: vetorizar ou só incorporar */
  svgMode: "trace" | "embed";
  svgDetail: "low" | "medium" | "high";
  csvDelim: string;
  videoQuality: "high" | "medium" | "low";
}

export const defaultOptions: ConvertOptions = {
  quality: 90, dpi: 150, pdfMode: "text", pageSize: "a4", margin: 20, svgMode: "trace", svgDetail: "medium", csvDelim: ";", videoQuality: "medium",
};

interface Ctx { opts: ConvertOptions; name: string; onProgress: (p: number) => void; setStage: (s: string) => void }
interface Piece { blob: Blob; suffix?: string }
interface Edge { from: string; to: string; run: (b: Blob, ctx: Ctx) => Promise<Piece[]> }

const RASTER: ImageFormat[] = ["png", "jpg", "webp", "avif", "gif", "bmp", "tiff", "ico"];
const AUDIO: AudioFormat[] = ["mp3", "wav", "m4a", "aac", "flac", "ogg", "opus", "aiff", "wma", "ac3"];
const VIDEO_OUT: VideoFormat[] = ["mp4", "webm", "mkv", "mov", "avi", "flv", "ts", "3gp", "ogv"];
const VIDEO_IN = [...VIDEO_OUT, "wmv", "mpeg"];
const AUDIO_IN = [...AUDIO, "amr"];
const TABLE_IN = ["xlsx", "ods", "csv", "tsv", "json", "xml"];
const TABLE_OUT = ["xlsx", "csv", "tsv", "json", "xml"];
const SUBS: SubFormat[] = ["srt", "vtt", "ass", "sbv", "lrc"];
const INTERMEDIATE = new Set(["html", "pdf", "png"]);

const edges: Edge[] = [];
const add = (from: string | string[], to: string | string[], run: (b: Blob, ctx: Ctx, from: string, to: string) => Promise<Piece[] | Blob>) => {
  for (const f of [from].flat()) for (const t of [to].flat()) if (f !== t) edges.push({
    from: f, to: t,
    run: async (b, ctx) => { const r = await run(b, ctx, f, t); return r instanceof Blob ? [{ blob: r }] : r; },
  });
};
const html = (s: string) => new Blob([s], { type: "text/html" });
const text = (s: string, type = "text/plain") => new Blob([s], { type });

// ───────────── Imagens ─────────────
async function decodeAny(b: Blob, from: string, name: string): Promise<Decoded> {
  if (from === "psd") {
    const { readPsd } = await import("ag-psd");
    const psd = readPsd(await b.arrayBuffer(), { skipLayerImageData: true, skipThumbnail: true });
    const c = psd.canvas as HTMLCanvasElement | undefined;
    if (!c) throw new AppError("Este PSD não tem a imagem composta salva (opção “Maximizar compatibilidade” desligada no Photoshop).");
    return { bitmap: c as unknown as ImageBitmap, width: c.width, height: c.height };
  }
  try {
    return await decodeImage(b, `${name}.${extFor(from)}`);
  } catch (e) {
    if (from === "heic") throw new AppError("Este navegador não abre imagens HEIC. No iPhone, ative Ajustes › Câmera › Formatos › “Mais compatível”, ou abra o arquivo no Safari, que lê HEIC.");
    if (from === "avif") throw new AppError("Este navegador não abre imagens AVIF. Use um Chrome, Edge ou Firefox atualizado.");
    throw e;
  }
}

add([...RASTER, "svg", "psd", "heic"], RASTER, async (b, ctx, from, to) => {
  const d = await decodeAny(b, from, ctx.name);
  try {
    // SVG sem tamanho próprio: rasteriza com boa resolução
    const scale = from === "svg" ? Math.max(1, Math.min(4, 2048 / Math.max(d.width, d.height))) : 1;
    const c = drawToCanvas(d, d.width * scale, d.height * scale);
    return await encodeImage(c, to as ImageFormat, ctx.opts.quality, d);
  } finally { if ("close" in d.bitmap) d.bitmap.close(); }
});

add([...RASTER, "psd", "heic"], "svg", async (b, ctx, from) => {
  const d = await decodeAny(b, from, ctx.name);
  try {
    if (ctx.opts.svgMode === "embed") {
      const c = drawToCanvas(d);
      const png = c.toDataURL("image/png");
      return text(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${d.width}" height="${d.height}" viewBox="0 0 ${d.width} ${d.height}"><image width="${d.width}" height="${d.height}" xlink:href="${png}"/></svg>\n`, "image/svg+xml");
    }
    ctx.setStage("Vetorizando a imagem (pode levar alguns segundos)");
    const max = { low: 800, medium: 1200, high: 1800 }[ctx.opts.svgDetail];
    const k = Math.min(1, max / Math.max(d.width, d.height));
    const c = drawToCanvas(d, d.width * k, d.height * k);
    const img = c.getContext("2d")!.getImageData(0, 0, c.width, c.height);
    const mod = await import("imagetracerjs");
    const tracer = (mod.default ?? mod) as { imagedataToSVG: (d: ImageData, o: Record<string, unknown>) => string };
    const preset = {
      low: { numberofcolors: 8, pathomit: 16, ltres: 2, qtres: 2, colorquantcycles: 2 },
      medium: { numberofcolors: 16, pathomit: 8, ltres: 1, qtres: 1, colorquantcycles: 3 },
      high: { numberofcolors: 32, pathomit: 4, ltres: 0.5, qtres: 0.5, colorquantcycles: 3 },
    }[ctx.opts.svgDetail];
    await new Promise((r) => setTimeout(r, 30)); // deixa a interface mostrar a etapa
    let svg = tracer.imagedataToSVG(img, { ...preset, scale: 1 / k, roundcoords: 1, viewbox: true, strokewidth: 0, linefilter: true });
    svg = svg.replace(/ version="[^"]*"| desc="[^"]*"/g, "").replace(/<svg ([^>]*)>/, (_m, attrs: string) => {
      let a = attrs.replace(/\s(width|height)="[^"]*"/g, "");
      if (!/xmlns=/.test(a)) a = `xmlns="http://www.w3.org/2000/svg" ${a}`;
      return `<svg ${a.trim()} width="${d.width}" height="${d.height}">`;
    });
    return text(svg, "image/svg+xml");
  } finally { if ("close" in d.bitmap) d.bitmap.close(); }
});

add([...RASTER, "svg", "psd", "heic"], "pdf", async (b, ctx, from) => {
  const d = await decodeAny(b, from, ctx.name);
  try {
    const scale = from === "svg" ? Math.max(1, Math.min(4, 2048 / Math.max(d.width, d.height))) : 1;
    const jpeg = from === "jpg" || (!hasAlphaFormat(from) && from !== "svg");
    const c = drawToCanvas(d, d.width * scale, d.height * scale, jpeg ? "#fff" : undefined);
    return await imagesToPdf([{ canvas: c, jpeg }], ctx.opts.pageSize, ctx.opts.margin);
  } finally { if ("close" in d.bitmap) d.bitmap.close(); }
});
const hasAlphaFormat = (f: string) => ["png", "webp", "avif", "gif", "ico", "tiff", "psd", "svg"].includes(f);

// ───────────── PDF ─────────────
add("pdf", ["png", "jpg", "webp"], async (b, ctx, _f, to) => {
  const out: Piece[] = [];
  await renderPdfPages(b, ctx.opts.dpi, async (c, i, n) => {
    ctx.setStage(`Página ${i} de ${n}`);
    out.push({ blob: await encodeImage(c, to as ImageFormat, ctx.opts.quality), suffix: n > 1 ? `-pagina-${String(i).padStart(String(n).length, "0")}` : "" });
    ctx.onProgress(i / n);
  });
  return out;
});
add("pdf", "html", async (b, ctx) => html(ctx.opts.pdfMode === "image" ? await pdfToHtmlImages(b, ctx.onProgress) : await pdfToHtmlText(b, ctx.onProgress)));
add("pdf", "txt", async (b, ctx) => text(await pdfToText(b, ctx.onProgress)));

// ───────────── Documentos ─────────────
add("docx", "html", async (b) => html(await docxToHtml(b)));
add("odt", "html", async (b) => html(await odtToHtml(b)));
add("rtf", "html", async (b) => html(await rtfToHtml(b)));
add("pptx", "html", async (b) => html(await pptxToHtml(b)));
add("txt", "html", async (b) => html(txtToHtml(await readText(b))));
add("md", "html", async (b) => html(await mdToHtml(await readText(b))));
add("html", "pdf", async (b, ctx) => htmlToPdf(bodyOf(await readText(b)), ctx.name));
add("html", "docx", async (b, ctx) => htmlToDocx(bodyOf(await readText(b)), ctx.name));
add("html", "txt", async (b) => text(htmlToText(await readText(b))));
add("html", "md", async (b) => text(await htmlToMarkdown(bodyOf(await readText(b))), "text/markdown"));
add("md", "txt", async (b) => text(htmlToText(await mdToHtml(await readText(b)))));

// ───────────── Planilhas e dados ─────────────
add(TABLE_IN, TABLE_OUT, async (b, ctx, from, to) => {
  const wb = await readTable(b, from);
  if (!wb.length || wb.every((s) => !s.rows.length)) throw new AppError("A planilha está vazia.");
  // CSV/TSV guardam uma planilha só: uma saída por planilha
  if ((to === "csv" || to === "tsv") && wb.length > 1) return wb.filter((s) => s.rows.length).map((s) => ({ blob: writeTable([s], to, ctx.opts.csvDelim), suffix: `-${s.name.replace(/[\\/:*?"<>|]+/g, "_")}` }));
  return writeTable(wb, to, ctx.opts.csvDelim);
});
add(TABLE_IN, "html", async (b, _ctx, from) => html(workbookToHtml(await readTable(b, from))));

// ───────────── Legendas ─────────────
add(SUBS, [...SUBS, "txt"], async (b, ctx, from, to) => {
  const { cues } = parseSubtitles(await readText(b), `${ctx.name}.${extFor(from)}`);
  if (!cues.length) throw new AppError("Nenhuma legenda encontrada no arquivo.");
  return text(serializeSubtitles(cues, to as SubFormat, { title: ctx.name }), formatById[to].mime);
});

// ───────────── Áudio e vídeo (FFmpeg.wasm) ─────────────
async function ffmpeg(b: Blob, ctx: Ctx, from: string, outExt: string, label: string, args: (dur: number) => string[]): Promise<Blob> {
  const inName = `${ctx.name}.${extFor(from)}`;
  let duration = 0;
  try { duration = summarize(await probe(b, inName)).duration; } catch { /* segue sem progresso */ }
  const outName = `saida.${outExt}`;
  const { files } = await engine.run({
    label, inputs: [{ data: b, name: inName }], duration, outputs: [outName],
    args: ({ inputs, out }) => ["-i", inputs[0], ...args(duration), `${out}/${outName}`],
  }, { onProgress: ctx.onProgress });
  if (!files[0]) throw new AppError("A conversão não gerou arquivo.");
  return files[0].blob;
}
const vq = (ctx: Ctx) => ctx.opts.videoQuality;
const abr = (ctx: Ctx) => ({ high: 192, medium: 160, low: 96 })[vq(ctx)];

add(AUDIO_IN, AUDIO, (b, ctx, from, to) => ffmpeg(b, ctx, from, to, "Convertendo áudio", () => ["-vn", "-sn", "-map", "0:a:0", ...audioEncodeArgs(to as AudioFormat, abr(ctx) + 32), ...containerFlags(to)]));
add(VIDEO_IN, AUDIO, (b, ctx, from, to) => ffmpeg(b, ctx, from, to, "Extraindo o áudio", () => ["-vn", "-sn", "-map", "0:a:0", ...audioEncodeArgs(to as AudioFormat, abr(ctx) + 32), ...containerFlags(to)]));
add([...VIDEO_IN, "gif"], VIDEO_OUT, (b, ctx, from, to) => ffmpeg(b, ctx, from, to, "Convertendo vídeo", () => [
  "-map", "0:v:0", "-map", "0:a:0?", "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2",
  ...videoEncodeArgs(to as VideoFormat, vq(ctx)), ...audioEncodeArgsForVideo(to as VideoFormat, abr(ctx)), ...containerFlags(to),
]));
add(VIDEO_IN, "gif", (b, ctx, from) => ffmpeg(b, ctx, from, "gif", "Gerando GIF", (dur) => [
  ...(dur > 30 ? ["-t", "30"] : []),
  "-filter_complex", `fps=${vq(ctx) === "high" ? 15 : 10},scale='min(${vq(ctx) === "high" ? 720 : 480},iw)':-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4`, "-loop", "0",
]));

// ───────────── Busca de caminhos ─────────────
function findPath(from: string, to: string): Edge[] | null {
  if (from === to) return null;
  const srcFamily = formatById[from]?.family;
  const prev = new Map<string, Edge>();
  const seen = new Set([from]);
  let frontier = [from];
  for (let depth = 0; depth < 4 && frontier.length; depth++) {
    const next: string[] = [];
    for (const node of frontier) {
      if (node !== from && !INTERMEDIATE.has(node)) continue;
      // De imagem, o PDF é só destino (não faz sentido extrair texto de uma foto)
      if (node === "pdf" && srcFamily === "image") continue;
      for (const e of edges) {
        if (e.from !== node || seen.has(e.to)) continue;
        seen.add(e.to);
        prev.set(e.to, e);
        if (e.to === to) {
          const path: Edge[] = [];
          let cur = to;
          while (cur !== from) { const pe = prev.get(cur)!; path.unshift(pe); cur = pe.from; }
          return path;
        }
        next.push(e.to);
      }
    }
    frontier = next;
  }
  return null;
}

/** Destinos possíveis para um formato de origem. */
export function targetsFor(from: string): Set<string> {
  const out = new Set<string>();
  for (const f of Object.keys(formatById)) if (!formatById[f].inputOnly && findPath(from, f)) out.add(f);
  return out;
}

/** Explica por que uma conversão não existe (ou null se existe). */
export function incompatibility(src: FormatDef | null, to: string, fileName = "o arquivo"): string | null {
  const dst = formatById[to];
  if (!src) return `Não reconhecemos o formato de “${fileName}”. Verifique a extensão do arquivo.`;
  if (src.unsupported) return src.unsupported;
  if (src.id === to) return `“${fileName}” já está em ${dst.label}.`;
  if (findPath(src.id, to)) return null;
  const a = src.family, b = dst.family;
  const pair = `${familyLabel[a].toLowerCase()} (${src.label}) em ${familyLabel[b].toLowerCase()} (${dst.label})`;
  if (a === "audio" && b === "video") return `Não é possível converter ${pair}: um áudio não tem imagem. Para pôr o som sobre uma foto ou vídeo, use o Editor de vídeo.`;
  if ((a === "audio" || a === "video") && (b === "document" || b === "pdf")) return `Não é possível converter ${pair}. Para transformar a fala em texto, use o Gerador de legendas (transcrição com IA).`;
  if (a === "video" && b === "image") return `Não é possível converter ${pair} diretamente. Para tirar fotos de um vídeo, use a ferramenta Extrair frames; para animação, escolha GIF.`;
  if ((a === "document" || a === "pdf" || a === "table" || a === "presentation") && (b === "audio" || b === "video")) return `Não é possível converter ${pair}. Para transformar texto em fala, use a narração com IA do Editor de vídeo.`;
  if (a === "image" && (b === "document" || b === "table" || b === "presentation")) return `Não é possível converter ${pair}: a imagem não tem texto editável. Escolha PDF para colocar a imagem num documento.`;
  if (a === "image" && (b === "audio" || b === "video")) return `Não é possível converter ${pair}. Para fazer um vídeo com imagens, use o Editor de vídeo.`;
  if (a === "subtitle") return `Legendas só podem ser convertidas para outros formatos de legenda ou para texto (TXT).`;
  if ((a === "document" || a === "pdf" || a === "presentation") && b === "table") return `Não é possível converter ${pair}: o conteúdo não está organizado em linhas e colunas.`;
  if (a === "table" && b === "image") return `Não é possível converter ${pair} diretamente. Converta para PDF e depois de PDF para imagem.`;
  if (b === "subtitle") return `Somente legendas podem ser convertidas em ${dst.label}.`;
  return `Não é possível converter ${pair}.`;
}

export async function convertFile(file: File, src: FormatDef, to: string, opts: ConvertOptions, hooks: { onProgress: (p: number) => void; setStage: (s: string) => void }): Promise<ResultItem[]> {
  const why = incompatibility(src, to, file.name);
  if (why) throw new AppError(why, "unsupported");
  const path = findPath(src.id, to)!;
  const name = baseName(file.name);
  let pieces: Piece[] = [{ blob: file }];
  for (let i = 0; i < path.length; i++) {
    const e = path[i];
    if (pieces.length !== 1) throw new AppError("Conversão intermediária gerou vários arquivos.");
    hooks.setStage(`${formatById[e.from].label} → ${formatById[e.to].label}`);
    const k = i;
    pieces = await e.run(pieces[0].blob, {
      opts, name,
      onProgress: (p) => hooks.onProgress((k + Math.min(1, Math.max(0, p))) / path.length),
      setStage: hooks.setStage,
    });
    hooks.onProgress((i + 1) / path.length);
  }
  const ext = extFor(to);
  const out: ResultItem[] = [];
  for (const p of pieces) {
    let blob = p.blob;
    if (to === "html") blob = new Blob([wrapHtml(await readText(blob), name)], { type: "text/html" });
    else if (!blob.type || blob.type !== formatById[to].mime) blob = new Blob([blob], { type: formatById[to].mime });
    out.push({ name: `${name}${p.suffix ?? ""}.${ext}`, blob });
  }
  return out;
}

/** Várias imagens → um único PDF (uma por página, na ordem escolhida). */
export async function imagesToSinglePdf(files: { file: File; fmt: FormatDef }[], opts: ConvertOptions, onProgress: (p: number) => void): Promise<Blob> {
  const pages: { canvas: HTMLCanvasElement; jpeg: boolean }[] = [];
  for (let i = 0; i < files.length; i++) {
    const { file, fmt } = files[i];
    const d = await decodeAny(file, fmt.id, baseName(file.name));
    try {
      const scale = fmt.id === "svg" ? Math.max(1, Math.min(4, 2048 / Math.max(d.width, d.height))) : 1;
      const jpeg = !hasAlphaFormat(fmt.id);
      pages.push({ canvas: drawToCanvas(d, d.width * scale, d.height * scale, jpeg ? "#fff" : undefined), jpeg });
    } finally { if ("close" in d.bitmap) d.bitmap.close(); }
    onProgress((i + 1) / (files.length + 1));
  }
  return imagesToPdf(pages, opts.pageSize, opts.margin);
}

export { formats, formatById, familyLabel, detectFormat, type FormatDef, type Family } from "./formats";
