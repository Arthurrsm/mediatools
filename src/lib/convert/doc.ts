/**
 * Documentos: tudo passa por HTML.
 *  - Entradas: DOCX (mammoth), ODT, RTF, TXT, Markdown, PPTX → HTML
 *  - Saídas: HTML → PDF (pdfmake), DOCX (docx), TXT, Markdown, página HTML
 */
import { unzipSync, strFromU8 } from "fflate";
import { AppError } from "@/lib/errors";
import { loadMammoth, loadPdfMake } from "./loaders";

/* eslint-disable @typescript-eslint/no-explicit-any */

/** Marcadores de lista da fonte Symbol/Wingdings (área de uso privado) viram caracteres comuns. */
export const pua = (s: string) => s.replace(/[\uf0b7\uf0a7\uf076\uf0d8]/g, "•").replace(/[\uf0fc]/g, "✓").replace(/[\uf0a8\uf06f]/g, "○");

export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Lê texto detectando UTF-8 (com ou sem BOM) e caindo para Windows-1252. */
export async function readText(b: Blob): Promise<string> {
  const buf = new Uint8Array(await b.arrayBuffer());
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf).replace(/^\uFEFF/, "");
  } catch {
    return new TextDecoder("windows-1252").decode(buf);
  }
}

export function wrapHtml(body: string, title = "Documento"): string {
  return `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title>
<style>body{font-family:system-ui,Segoe UI,Roboto,Arial,sans-serif;max-width:860px;margin:2rem auto;padding:0 1rem;line-height:1.55;color:#1f2328}
table{border-collapse:collapse;margin:1rem 0}td,th{border:1px solid #ccc;padding:4px 8px;vertical-align:top}th{background:#f3f3f3}
img{max-width:100%;height:auto}section.slide,section.page{border-bottom:1px solid #ddd;padding:1rem 0}</style>
</head><body>
${body}
</body></html>`;
}

/** Extrai o <body> de um HTML completo (ou devolve o próprio fragmento). */
export function bodyOf(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("script,style,noscript,iframe,object,embed,link,meta").forEach((n) => n.remove());
  return doc.body.innerHTML;
}

// ───────────── Entradas → HTML ─────────────

export async function docxToHtml(b: Blob): Promise<string> {
  const mammoth = await loadMammoth();
  try {
    const r = await mammoth.convertToHtml({ arrayBuffer: await b.arrayBuffer() });
    return r.value as string;
  } catch {
    throw new AppError("Não foi possível ler o DOCX: o arquivo parece corrompido ou protegido.");
  }
}

export function txtToHtml(text: string): string {
  return text.replace(/\r\n?/g, "\n").split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`).join("\n");
}

export async function mdToHtml(text: string): Promise<string> {
  const { marked } = await import("marked");
  return marked.parse(text, { async: false, gfm: true, breaks: false }) as string;
}

function unzip(buf: Uint8Array, what: string): Record<string, Uint8Array> {
  try { return unzipSync(buf); } catch { throw new AppError(`Não foi possível abrir o ${what}: o arquivo parece corrompido.`); }
}

const imgMime = (path: string) => {
  const e = path.toLowerCase().split(".").pop();
  return e === "png" ? "image/png" : e === "jpg" || e === "jpeg" ? "image/jpeg" : e === "gif" ? "image/gif" : e === "svg" ? "image/svg+xml" : e === "webp" ? "image/webp" : e === "bmp" ? "image/bmp" : "";
};
function dataUri(bytes: Uint8Array, mime: string): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${mime};base64,${btoa(s)}`;
}

/** ODT: content.xml (títulos, parágrafos, negrito/itálico, listas, tabelas e imagens). */
export async function odtToHtml(b: Blob): Promise<string> {
  const zip = unzip(new Uint8Array(await b.arrayBuffer()), "ODT");
  if (!zip["content.xml"]) throw new AppError("Arquivo ODT inválido (sem content.xml).");
  const xml = new DOMParser().parseFromString(strFromU8(zip["content.xml"]), "application/xml");
  const styles = new Map<string, { b?: boolean; i?: boolean; u?: boolean }>();
  for (const st of Array.from(xml.getElementsByTagName("style:style"))) {
    const tp = st.getElementsByTagName("style:text-properties")[0];
    if (!tp) continue;
    styles.set(st.getAttribute("style:name") ?? "", {
      b: tp.getAttribute("fo:font-weight") === "bold",
      i: tp.getAttribute("fo:font-style") === "italic",
      u: !!tp.getAttribute("style:text-underline-style") && tp.getAttribute("style:text-underline-style") !== "none",
    });
  }
  const inline = (n: Node): string => {
    let out = "";
    n.childNodes.forEach((c) => {
      if (c.nodeType === 3) { out += esc(c.textContent ?? ""); return; }
      const el = c as Element;
      switch (el.tagName) {
        case "text:s": out += " ".repeat(Number(el.getAttribute("text:c") ?? 1)); break;
        case "text:tab": out += "&emsp;"; break;
        case "text:line-break": out += "<br>"; break;
        case "text:a": out += `<a href="${esc(el.getAttribute("xlink:href") ?? "")}">${inline(el)}</a>`; break;
        case "text:span": {
          const s = styles.get(el.getAttribute("text:style-name") ?? "") ?? {};
          let h = inline(el);
          if (s.b) h = `<strong>${h}</strong>`;
          if (s.i) h = `<em>${h}</em>`;
          if (s.u) h = `<u>${h}</u>`;
          out += h; break;
        }
        case "draw:frame": out += frame(el); break;
        default: if (!el.tagName.startsWith("office:annotation")) out += inline(el);
      }
    });
    return out;
  };
  const frame = (el: Element): string => {
    const img = el.getElementsByTagName("draw:image")[0];
    const href = img?.getAttribute("xlink:href") ?? "";
    const data = zip[href];
    const m = imgMime(href);
    return data && m ? `<img src="${dataUri(data, m)}" alt="">` : "";
  };
  const block = (n: Element): string => {
    let out = "";
    for (const el of Array.from(n.children)) {
      switch (el.tagName) {
        case "text:h": {
          const lvl = Math.min(6, Math.max(1, Number(el.getAttribute("text:outline-level") ?? 1)));
          out += `<h${lvl}>${inline(el)}</h${lvl}>\n`; break;
        }
        case "text:p": {
          const s = styles.get(el.getAttribute("text:style-name") ?? "") ?? {};
          let h = inline(el);
          if (s.b) h = `<strong>${h}</strong>`;
          if (s.i) h = `<em>${h}</em>`;
          out += `<p>${h || "&nbsp;"}</p>\n`; break;
        }
        case "text:list": out += `<ul>${Array.from(el.children).map((li) => `<li>${block(li).replace(/^<p>|<\/p>\n?$/g, "")}</li>`).join("")}</ul>\n`; break;
        case "table:table": {
          out += "<table>";
          for (const row of Array.from(el.getElementsByTagName("table:table-row"))) {
            out += "<tr>" + Array.from(row.children).filter((c) => c.tagName === "table:table-cell").map((c) => `<td>${block(c)}</td>`).join("") + "</tr>";
          }
          out += "</table>\n"; break;
        }
        case "text:section": case "office:text": out += block(el); break;
        case "draw:frame": out += frame(el); break;
      }
    }
    return out;
  };
  const body = xml.getElementsByTagName("office:text")[0];
  return body ? block(body) : "";
}

/** RTF: texto, parágrafos, negrito, itálico e sublinhado (imagens e tabelas são ignoradas). */
export async function rtfToHtml(b: Blob): Promise<string> {
  const src = new TextDecoder("latin1").decode(new Uint8Array(await b.arrayBuffer()));
  const cp1252 = new TextDecoder("windows-1252");
  type St = { b: boolean; i: boolean; u: boolean; skip: boolean; uc: number };
  const stack: St[] = [];
  let st: St = { b: false, i: false, u: false, skip: false, uc: 1 };
  const paras: string[] = [];
  let cur = "";
  let skipChars = 0;
  const skipDest = new Set(["fonttbl", "colortbl", "stylesheet", "info", "pict", "header", "footer", "headerl", "headerr", "footerl", "footerr", "object", "themedata", "colorschememapping", "latentstyles", "datastore", "xmlnstbl", "listtable", "listoverridetable", "rsidtbl", "generator", "fldinst"]);
  const put = (t: string) => {
    if (skipChars > 0) { skipChars--; return; }
    if (st.skip) return;
    let h = esc(pua(t));
    if (st.b) h = `<strong>${h}</strong>`;
    if (st.i) h = `<em>${h}</em>`;
    if (st.u) h = `<u>${h}</u>`;
    cur += h;
  };
  let i = 0;
  let groupStart = false;
  while (i < src.length) {
    const c = src[i];
    if (c === "{") { stack.push({ ...st }); groupStart = true; i++; continue; }
    if (c === "}") { st = stack.pop() ?? st; i++; groupStart = false; skipChars = 0; continue; }
    if (c === "\\") {
      const nx = src[i + 1];
      if (nx === "\\" || nx === "{" || nx === "}") { put(nx); i += 2; groupStart = false; continue; }
      if (nx === "'") { put(cp1252.decode(new Uint8Array([parseInt(src.substr(i + 2, 2), 16)]))); i += 4; groupStart = false; continue; }
      if (nx === "*") { st.skip = true; i += 2; continue; }
      if (nx === "~") { put("\u00a0"); i += 2; continue; }
      if (nx === "\n" || nx === "\r") { if (!st.skip) { paras.push(cur); cur = ""; } i += 2; continue; }
      const m = /^\\([a-zA-Z]+)(-?\d+)? ?/.exec(src.slice(i, i + 40));
      if (!m) { i++; continue; }
      i += m[0].length;
      const w = m[1], n = m[2] !== undefined ? Number(m[2]) : undefined;
      if (groupStart && skipDest.has(w)) st.skip = true;
      groupStart = false;
      switch (w) {
        case "par": case "sect": if (!st.skip) { paras.push(cur); cur = ""; } break;
        case "line": if (!st.skip) cur += "<br>"; break;
        case "tab": put("\t"); break;
        case "cell": put(" \t "); break;
        case "row": if (!st.skip) { paras.push(cur); cur = ""; } break;
        case "b": st.b = n !== 0; break;
        case "i": st.i = n !== 0; break;
        case "ul": st.u = n !== 0; break;
        case "ulnone": st.u = false; break;
        case "plain": st.b = st.i = st.u = false; break;
        case "uc": st.uc = n ?? 1; break;
        case "u": if (n !== undefined) { put(String.fromCharCode(n < 0 ? n + 65536 : n)); skipChars = st.uc; } break;
        case "emdash": put("—"); break;
        case "endash": put("–"); break;
        case "bullet": put("•"); break;
        case "lquote": put("‘"); break;
        case "rquote": put("’"); break;
        case "ldblquote": put("“"); break;
        case "rdblquote": put("”"); break;
      }
      continue;
    }
    if (c === "\r" || c === "\n") { i++; continue; }
    groupStart = false;
    put(c);
    i++;
  }
  if (cur) paras.push(cur);
  return paras.map((p) => `<p>${p || "&nbsp;"}</p>`).join("\n");
}

/** PPTX: título, textos e imagens de cada slide, na ordem da apresentação. */
export async function pptxToHtml(b: Blob): Promise<string> {
  const zip = unzip(new Uint8Array(await b.arrayBuffer()), "PPTX");
  const xml = (p: string) => zip[p] ? new DOMParser().parseFromString(strFromU8(zip[p]), "application/xml") : null;
  const rels = (p: string) => {
    const dir = p.slice(0, p.lastIndexOf("/"));
    const r = xml(`${dir}/_rels/${p.slice(p.lastIndexOf("/") + 1)}.rels`);
    const map = new Map<string, string>();
    r?.querySelectorAll("Relationship").forEach((x) => {
      const t = x.getAttribute("Target") ?? "";
      map.set(x.getAttribute("Id") ?? "", t.startsWith("/") ? t.slice(1) : normPath(`${dir}/${t}`));
    });
    return map;
  };
  const pres = xml("ppt/presentation.xml");
  if (!pres) throw new AppError("Arquivo PPTX inválido.");
  const prel = rels("ppt/presentation.xml");
  const ids = Array.from(pres.getElementsByTagName("p:sldId")).map((e) => e.getAttribute("r:id") ?? "");
  let out = "";
  ids.forEach((rid, idx) => {
    const path = prel.get(rid);
    const doc = path ? xml(path) : null;
    if (!path || !doc) return;
    const srel = rels(path);
    let title = "";
    let body = "";
    for (const sp of Array.from(doc.getElementsByTagName("p:sp"))) {
      const ph = sp.getElementsByTagName("p:ph")[0]?.getAttribute("type") ?? "";
      const paras = Array.from(sp.getElementsByTagName("a:p")).map((p) => Array.from(p.getElementsByTagName("a:t")).map((t) => t.textContent ?? "").join("")).filter((t) => t.trim());
      if (!paras.length) continue;
      if ((ph === "title" || ph === "ctrTitle") && !title) { title = paras.join(" "); continue; }
      const bullets = paras.length > 1 && ph !== "subTitle";
      body += bullets ? `<ul>${paras.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>` : paras.map((p) => `<p>${esc(p)}</p>`).join("");
    }
    for (const tbl of Array.from(doc.getElementsByTagName("a:tbl"))) {
      body += "<table>" + Array.from(tbl.getElementsByTagName("a:tr")).map((tr) => "<tr>" + Array.from(tr.getElementsByTagName("a:tc")).map((tc) => `<td>${esc(Array.from(tc.getElementsByTagName("a:t")).map((t) => t.textContent).join(" "))}</td>`).join("") + "</tr>").join("") + "</table>";
    }
    for (const blip of Array.from(doc.getElementsByTagName("a:blip"))) {
      const target = srel.get(blip.getAttribute("r:embed") ?? "");
      const m = target ? imgMime(target) : "";
      if (target && zip[target] && (m === "image/png" || m === "image/jpeg" || m === "image/gif")) body += `<p><img src="${dataUri(zip[target], m)}" alt=""></p>`;
    }
    out += `<section class="slide"><h2>Slide ${idx + 1}${title ? ` — ${esc(title)}` : ""}</h2>${body}</section>\n`;
  });
  if (!out) throw new AppError("Nenhum slide encontrado na apresentação.");
  return out;
}

function normPath(p: string): string {
  const parts: string[] = [];
  for (const s of p.split("/")) { if (s === "..") parts.pop(); else if (s && s !== ".") parts.push(s); }
  return parts.join("/");
}

// ───────────── HTML → saídas ─────────────

export function htmlToText(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("br").forEach((b) => b.replaceWith("\n"));
  doc.querySelectorAll("li").forEach((li) => li.prepend("• "));
  doc.querySelectorAll("td,th").forEach((c) => c.append("\t"));
  const blocks = "p,h1,h2,h3,h4,h5,h6,li,tr,div,section,pre,blockquote";
  doc.querySelectorAll(blocks).forEach((el) => el.append("\n"));
  return (doc.body.textContent ?? "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

export async function htmlToMarkdown(html: string): Promise<string> {
  const TurndownService = (await import("turndown")).default;
  const td = new TurndownService({ headingStyle: "atx", bulletListMarker: "-", codeBlockStyle: "fenced" });
  // Tabelas simples no formato GFM
  td.addRule("table", {
    filter: "table",
    replacement: (_c: string, node: any) => {
      const rows = Array.from(node.querySelectorAll("tr")).map((tr: any) => Array.from(tr.children).map((c: any) => (c.textContent ?? "").trim().replace(/\|/g, "\\|").replace(/\n+/g, " ")));
      if (!rows.length) return "";
      const n = Math.max(...rows.map((r) => r.length));
      const line = (r: string[]) => `| ${Array.from({ length: n }, (_, i) => r[i] ?? "").join(" | ")} |`;
      return `\n\n${line(rows[0])}\n| ${Array(n).fill("---").join(" | ")} |\n${rows.slice(1).map(line).join("\n")}\n\n`;
    },
  });
  td.remove(["script", "style"]);
  return td.turndown(html);
}

/** Converte imagens que o pdfmake/docx não aceitam (GIF, WebP, SVG…) para PNG. */
async function normalizeImages(doc: Document, accept = ["image/png", "image/jpeg"]): Promise<void> {
  for (const img of Array.from(doc.querySelectorAll("img"))) {
    const src = img.getAttribute("src") ?? "";
    const m = /^data:([^;,]+)/.exec(src)?.[1];
    if (m && accept.includes(m)) continue;
    if (!src.startsWith("data:")) { img.remove(); continue; }
    try {
      const el = new Image();
      el.src = src;
      await el.decode();
      const c = document.createElement("canvas");
      c.width = el.naturalWidth || 300; c.height = el.naturalHeight || 150;
      c.getContext("2d")!.drawImage(el, 0, 0);
      img.setAttribute("src", c.toDataURL("image/png"));
    } catch { img.remove(); }
  }
}

async function imgSize(src: string): Promise<{ w: number; h: number }> {
  const el = new Image();
  el.src = src;
  try { await el.decode(); } catch { return { w: 300, h: 200 }; }
  return { w: el.naturalWidth || 300, h: el.naturalHeight || 200 };
}

export async function htmlToPdf(html: string, title = "Documento"): Promise<Blob> {
  const pdfMake = await loadPdfMake();
  const htmlToPdfmake = (await import("html-to-pdfmake")).default as any;
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  await normalizeImages(doc);
  // Tabelas largas pedem página deitada
  const maxCols = Math.max(0, ...Array.from(doc.querySelectorAll("tr")).map((r) => r.children.length));
  const landscape = maxCols > 7;
  const pageW = landscape ? 842 - 80 : 595 - 80, pageH = landscape ? 595 - 80 : 842 - 80;
  for (const img of Array.from(doc.querySelectorAll("img"))) {
    const { w, h } = await imgSize(img.getAttribute("src") ?? "");
    const k = Math.min(1, pageW / w, pageH / h);
    img.setAttribute("width", String(Math.round(w * k)));
    img.setAttribute("height", String(Math.round(h * k)));
  }
  const content = htmlToPdfmake(doc.body.innerHTML, {
    window,
    tableAutoSize: true,
    defaultStyles: { h1: { fontSize: 22, bold: true, marginBottom: 8 }, h2: { fontSize: 18, bold: true, marginBottom: 6 }, h3: { fontSize: 15, bold: true, marginBottom: 5 }, p: { margin: [0, 2, 0, 8] }, td: { fontSize: maxCols > 10 ? 7 : maxCols > 6 ? 8.5 : 10 }, th: { fontSize: maxCols > 10 ? 7 : maxCols > 6 ? 8.5 : 10, bold: true, fillColor: "#eeeeee" } },
  });
  const def = {
    info: { title },
    pageSize: "A4",
    pageOrientation: landscape ? "landscape" : "portrait",
    pageMargins: [40, 40, 40, 40],
    content,
    defaultStyle: { font: "Roboto", fontSize: 11, lineHeight: 1.2 },
  };
  try {
    return await pdfMake.createPdf(def).getBlob();
  } catch (e) {
    throw new AppError(`Falha ao gerar o PDF: ${(e as Error).message}`);
  }
}

/** HTML → DOCX com títulos, parágrafos, negrito/itálico/sublinhado, links, listas, tabelas e imagens. */
export async function htmlToDocx(html: string, title = "Documento"): Promise<Blob> {
  const D = await import("docx");
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  await normalizeImages(doc);
  type Fmt = { bold?: boolean; italics?: boolean; underline?: boolean; strike?: boolean; link?: string; code?: boolean; sup?: boolean; sub?: boolean };
  const headings = [D.HeadingLevel.HEADING_1, D.HeadingLevel.HEADING_2, D.HeadingLevel.HEADING_3, D.HeadingLevel.HEADING_4, D.HeadingLevel.HEADING_5, D.HeadingLevel.HEADING_6];
  const MAXW = 600; // px (~16 cm)

  const runs = async (node: Node, f: Fmt = {}): Promise<any[]> => {
    const out: any[] = [];
    for (const c of Array.from(node.childNodes)) {
      if (c.nodeType === 3) {
        const t = (c.textContent ?? "").replace(/\s+/g, " ");
        if (!t) continue;
        const r = new D.TextRun({ text: t, bold: f.bold, italics: f.italics, underline: f.underline ? {} : undefined, strike: f.strike, font: f.code ? "Consolas" : undefined, superScript: f.sup, subScript: f.sub, style: f.link ? "Hyperlink" : undefined });
        out.push(f.link ? new D.ExternalHyperlink({ link: f.link, children: [r] }) : r);
        continue;
      }
      if (c.nodeType !== 1) continue;
      const el = c as HTMLElement;
      const tag = el.tagName.toLowerCase();
      if (tag === "br") { out.push(new D.TextRun({ text: "", break: 1 })); continue; }
      if (tag === "img") { const im = await image(el); if (im) out.push(im); continue; }
      const nf: Fmt = { ...f };
      if (tag === "b" || tag === "strong") nf.bold = true;
      if (tag === "i" || tag === "em") nf.italics = true;
      if (tag === "u" || tag === "ins") nf.underline = true;
      if (tag === "s" || tag === "del" || tag === "strike") nf.strike = true;
      if (tag === "code") nf.code = true;
      if (tag === "sup") nf.sup = true;
      if (tag === "sub") nf.sub = true;
      if (tag === "a" && /^(https?:|mailto:)/i.test(el.getAttribute("href") ?? "")) nf.link = el.getAttribute("href")!;
      out.push(...(await runs(el, nf)));
    }
    return out;
  };

  const image = async (el: HTMLElement): Promise<any | null> => {
    const src = el.getAttribute("src") ?? "";
    const m = /^data:(image\/(png|jpeg));base64,(.*)$/.exec(src);
    if (!m) return null;
    const bin = atob(m[3]);
    const data = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i);
    const { w, h } = await imgSize(src);
    const k = Math.min(1, MAXW / w);
    return new D.ImageRun({ type: m[2] === "png" ? "png" : "jpg", data, transformation: { width: Math.round(w * k), height: Math.round(h * k) } });
  };

  const blocks = async (node: Node, listLevel = -1, ordered = false): Promise<any[]> => {
    const out: any[] = [];
    let inlineBuf: Node[] = [];
    const flush = async () => {
      if (!inlineBuf.length) return;
      const holder = document.createElement("span");
      inlineBuf.forEach((n) => holder.appendChild(n.cloneNode(true)));
      inlineBuf = [];
      if (!(holder.textContent ?? "").trim() && !holder.querySelector("img")) return;
      out.push(new D.Paragraph({ children: await runs(holder) }));
    };
    for (const c of Array.from(node.childNodes)) {
      const el = c as HTMLElement;
      const tag = c.nodeType === 1 ? el.tagName.toLowerCase() : "";
      const isBlock = /^(p|h[1-6]|ul|ol|li|table|div|section|article|header|footer|main|blockquote|pre|hr|figure|figcaption|dl|dt|dd)$/.test(tag);
      if (!isBlock) { inlineBuf.push(c); continue; }
      await flush();
      if (/^h[1-6]$/.test(tag)) out.push(new D.Paragraph({ heading: headings[Number(tag[1]) - 1], children: await runs(el) }));
      else if (tag === "p" || tag === "figcaption" || tag === "dt" || tag === "dd") out.push(new D.Paragraph({ children: await runs(el), alignment: el.style.textAlign === "center" ? D.AlignmentType.CENTER : el.style.textAlign === "right" ? D.AlignmentType.RIGHT : undefined }));
      else if (tag === "pre") out.push(...(el.textContent ?? "").split("\n").map((l) => new D.Paragraph({ children: [new D.TextRun({ text: l, font: "Consolas" })] })));
      else if (tag === "blockquote") out.push(new D.Paragraph({ children: await runs(el), indent: { left: 720 } }));
      else if (tag === "hr") out.push(new D.Paragraph({ thematicBreak: true, children: [] }));
      else if (tag === "ul" || tag === "ol") out.push(...(await blocks(el, listLevel + 1, tag === "ol")));
      else if (tag === "li") {
        const own = document.createElement("span");
        const nested: HTMLElement[] = [];
        el.childNodes.forEach((n) => { const t = (n as HTMLElement).tagName?.toLowerCase(); if (t === "ul" || t === "ol") nested.push(n as HTMLElement); else own.appendChild(n.cloneNode(true)); });
        const lvl = Math.max(0, Math.min(8, listLevel));
        out.push(new D.Paragraph({ children: await runs(own), ...(ordered ? { numbering: { reference: "num", level: lvl } } : { bullet: { level: lvl } }) }));
        for (const n of nested) out.push(...(await blocks(n, listLevel + 1, n.tagName.toLowerCase() === "ol")));
      } else if (tag === "table") {
        const rows = Array.from(el.querySelectorAll("tr")).filter((r) => r.closest("table") === el);
        if (!rows.length) continue;
        const cols = Math.max(...rows.map((r) => r.children.length));
        out.push(new D.Table({
          width: { size: 100, type: D.WidthType.PERCENTAGE },
          rows: await Promise.all(rows.map(async (r) => new D.TableRow({
            children: await Promise.all(Array.from({ length: cols }, async (_, i) => {
              const cell = r.children[i] as HTMLElement | undefined;
              const kids = cell ? await blocks(cell) : [];
              const isTh = cell?.tagName.toLowerCase() === "th";
              return new D.TableCell({
                children: kids.length ? kids : [new D.Paragraph({ children: [] })],
                shading: isTh ? { fill: "EEEEEE", type: D.ShadingType.CLEAR, color: "auto" } : undefined,
              });
            })),
          }))),
        }));
      } else out.push(...(await blocks(el, listLevel, ordered)));
    }
    await flush();
    return out;
  };

  const children = await blocks(doc.body);
  const file = new D.Document({
    creator: "MediaTools",
    title,
    numbering: { config: [{ reference: "num", levels: Array.from({ length: 9 }, (_, l) => ({ level: l, format: D.LevelFormat.DECIMAL, text: `%${l + 1}.`, alignment: D.AlignmentType.START, style: { paragraph: { indent: { left: 720 * (l + 1), hanging: 360 } } } })) }] },
    styles: { default: { document: { run: { font: "Calibri", size: 22 } } } },
    sections: [{ children: children.length ? children : [new D.Paragraph({ children: [] })] }],
  });
  return D.Packer.toBlob(file);
}
