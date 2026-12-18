/** PDF: leitura (texto e páginas como imagem) com PDF.js e criação a partir de imagens com pdf-lib. */
import { AppError } from "@/lib/errors";
import { esc, pua } from "./doc";
import { openPdf } from "./loaders";

/* eslint-disable @typescript-eslint/no-explicit-any */

interface Line { y: number; x: number; end: number; size: number; text: string; bold: boolean }

/** Extrai linhas de texto de uma página (agrupando itens pela altura). */
async function pageLines(page: any): Promise<Line[]> {
  const tc = await page.getTextContent();
  const items = (tc.items as any[]).filter((it) => typeof it.str === "string" && it.str.length);
  // nomes reais das fontes (ex.: "Carlito-Bold") só ficam disponíveis após carregar a página
  const names = new Map<string, string>();
  try {
    await page.getOperatorList();
    for (const it of items) {
      if (names.has(it.fontName)) continue;
      let n = "";
      try { const f = page.commonObjs.get(it.fontName); n = `${f?.name ?? ""} ${f?.loadedName ?? ""} ${f?.bold ? "bold" : ""}`; } catch { /* fonte ausente */ }
      names.set(it.fontName, n);
    }
  } catch { /* sem nomes: segue só com o tamanho */ }
  const rows: { y: number; size: number; parts: { x: number; w: number; s: string; bold: boolean }[] }[] = [];
  for (const it of items) {
    const [a, b, , , x, y] = it.transform as number[];
    const size = Math.hypot(a, b) || it.height || 10;
    const font = tc.styles?.[it.fontName]?.fontFamily ?? "";
    const bold = /bold|black|heavy|semibold/i.test(`${it.fontName} ${font} ${names.get(it.fontName) ?? ""}`);
    let row = rows.find((r) => Math.abs(r.y - y) < Math.max(2, size * 0.45));
    if (!row) { row = { y, size, parts: [] }; rows.push(row); }
    row.size = Math.max(row.size, size);
    row.parts.push({ x, w: it.width ?? 0, s: it.str, bold });
  }
  rows.sort((p, q) => q.y - p.y);
  return rows.map((r) => {
    r.parts.sort((p, q) => p.x - q.x);
    let text = "";
    let end = -Infinity;
    for (const p of r.parts) {
      if (text && p.x - end > r.size * 0.2 && !text.endsWith(" ") && !p.s.startsWith(" ")) text += " ";
      text += p.s;
      end = p.x + p.w;
    }
    return { y: r.y, x: r.parts[0]?.x ?? 0, end, size: r.size, text: pua(text).replace(/\s+/g, " ").trim(), bold: r.parts.every((p) => p.bold) };
  }).filter((l) => l.text);
}

function median(a: number[]): number {
  if (!a.length) return 10;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
}

/** Texto em parágrafos, com títulos detectados pelo tamanho da fonte. */
export async function pdfToHtmlText(b: Blob, onProgress?: (p: number) => void): Promise<string> {
  const pdf = await openPdf(b);
  const pages: Line[][] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    pages.push(await pageLines(await pdf.getPage(i)));
    onProgress?.(i / pdf.numPages);
  }
  const all = pages.flat();
  if (!all.length) throw new AppError("Este PDF não tem texto selecionável (parece ser digitalizado). Use o modo “Páginas como imagem” para manter a aparência.");
  const body = median(all.map((l) => l.size));
  let html = "";
  const BULLET = /^[•▪◦‣●○■□➢➤►✓-]\s*/;
  const NUMBERED = /^(\d{1,3}|[a-z])[.)]\s+/i;
  let para: string[] = [];
  let list: { tag: "ul" | "ol"; items: string[] } | null = null;
  let prev: Line | null = null;
  let carry = false; // parágrafo pode continuar na página seguinte
  const join = (a: string[]) => a.join(" ").replace(/(\p{L})- (\p{Ll})/gu, "$1$2");
  const flush = () => {
    if (para.length) {
      if (list) list.items.push(join(para));
      else html += `<p>${esc(join(para))}</p>\n`;
    }
    para = [];
  };
  const closeList = () => { flush(); if (list) { html += `<${list.tag}>${list.items.map((i) => `<li>${esc(i)}</li>`).join("")}</${list.tag}>\n`; list = null; } };
  pages.forEach((lines) => {
    const ends = lines.map((l) => l.end).sort((a, b) => a - b);
    const right = ends[Math.floor(ends.length * 0.9)] ?? 0;
    let first = true;
    for (const l of lines) {
      if (first) {
        first = false;
        const cont = carry && para.length > 0 && /^\p{Ll}/u.test(l.text);
        carry = false;
        if (cont) { para.push(l.text); prev = l; continue; }
        closeList();
        prev = null;
      }
      const heading = l.size >= body * 1.3 || (l.bold && l.text.length < 90 && (l.size >= body * 1.05 || (l.text.length < 70 && !/[.,;:]$/.test(l.text))) && !BULLET.test(l.text));
      if (heading) {
        closeList();
        const lvl = l.size >= body * 1.8 ? 1 : l.size >= body * 1.3 ? 2 : 3;
        // títulos em várias linhas
        if (prev && html.endsWith(`</h${lvl}>\n`) && prev.size === l.size && prev.y - l.y < l.size * 1.6) html = html.replace(new RegExp(`</h${lvl}>\\n$`), ` ${esc(l.text)}</h${lvl}>\n`);
        else html += `<h${lvl}>${esc(l.text)}</h${lvl}>\n`;
        prev = l;
        continue;
      }
      const bullet = BULLET.test(l.text) && l.text.length > 1;
      const numbered = !bullet && NUMBERED.test(l.text);
      const gap = prev ? prev.y - l.y : 0;
      const bigGap = !!prev && (gap > Math.max(prev.size, l.size) * 1.75 || Math.abs(l.size - prev.size) > 1.5);
      const shortPrev = !!prev && prev.end < right - body * 4;
      if (bullet || numbered) {
        const tag = bullet ? "ul" : "ol";
        flush();
        if (list && list.tag !== tag) closeList();
        if (!list) { closeList(); list = { tag, items: [] }; }
        para.push(l.text.replace(bullet ? BULLET : NUMBERED, ""));
      } else if (list && !bigGap && prev && l.x > (prev.x ?? 0) - 2 && !shortPrev) {
        para.push(l.text); // continuação do item da lista
      } else {
        if (list) closeList();
        if (bigGap || shortPrev) flush();
        para.push(l.text);
      }
      prev = l;
    }
    // não fecha ainda: se a última linha vai até a margem, o parágrafo pode seguir na próxima página
    carry = !!prev && prev.end >= right - body * 4;
    if (!carry) closeList();
  });
  closeList();
  return html;
}

export async function pdfToText(b: Blob, onProgress?: (p: number) => void): Promise<string> {
  const pdf = await openPdf(b);
  let out = "";
  for (let i = 1; i <= pdf.numPages; i++) {
    const lines = await pageLines(await pdf.getPage(i));
    out += lines.map((l) => l.text).join("\n") + (i < pdf.numPages ? "\n\n\f\n" : "\n");
    onProgress?.(i / pdf.numPages);
  }
  if (!out.trim()) throw new AppError("Este PDF não tem texto selecionável (parece ser digitalizado).");
  return out.replace(/\f\n/g, "");
}

/** Renderiza cada página em um canvas (dpi: resolução). */
export async function renderPdfPages(b: Blob, dpi: number, onPage: (c: HTMLCanvasElement, i: number, n: number) => Promise<void>): Promise<void> {
  const pdf = await openPdf(b);
  if (pdf.numPages > 300) throw new AppError(`O PDF tem ${pdf.numPages} páginas; o limite para virar imagens é 300.`);
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    let scale = dpi / 72;
    const vp0 = page.getViewport({ scale: 1 });
    // Evita canvas gigante (limite prático dos navegadores)
    scale = Math.min(scale, Math.sqrt(30e6 / (vp0.width * vp0.height)));
    const vp = page.getViewport({ scale });
    const c = document.createElement("canvas");
    c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: ctx, canvas: c, viewport: vp }).promise;
    await onPage(c, i, pdf.numPages);
    page.cleanup();
  }
}

/** Páginas como imagens (para DOCX/HTML com aparência idêntica ao PDF). */
export async function pdfToHtmlImages(b: Blob, onProgress?: (p: number) => void): Promise<string> {
  let html = "";
  await renderPdfPages(b, 110, async (c, i, n) => {
    html += `<p><img src="${c.toDataURL("image/jpeg", 0.85)}" alt="Página ${i}"></p>\n`;
    onProgress?.(i / n);
  });
  return html;
}

export type PageSize = "fit" | "a4" | "letter";

/** Junta imagens (já decodificadas em canvas) num PDF, uma por página. */
export async function imagesToPdf(images: { canvas: HTMLCanvasElement; jpeg: boolean }[], size: PageSize, margin: number): Promise<Blob> {
  const { PDFDocument } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  for (const { canvas, jpeg } of images) {
    const bytes = new Uint8Array(await (await new Promise<Blob>((r, j) => canvas.toBlob((x) => (x ? r(x) : j(new AppError("Falha ao codificar a imagem."))), jpeg ? "image/jpeg" : "image/png", 0.92))).arrayBuffer());
    const img = jpeg ? await doc.embedJpg(bytes) : await doc.embedPng(bytes);
    let pw: number, ph: number;
    if (size === "fit") { pw = img.width * 0.75 + margin * 2; ph = img.height * 0.75 + margin * 2; }
    else {
      [pw, ph] = size === "a4" ? [595.28, 841.89] : [612, 792];
      if (img.width > img.height) [pw, ph] = [ph, pw];
    }
    const page = doc.addPage([pw, ph]);
    const k = Math.min((pw - margin * 2) / img.width, (ph - margin * 2) / img.height);
    const w = img.width * k, h = img.height * k;
    page.drawImage(img, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
  }
  const out = await doc.save();
  return new Blob([out as BlobPart], { type: "application/pdf" });
}
