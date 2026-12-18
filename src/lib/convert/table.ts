/** Planilhas e dados: XLSX, ODS, CSV, TSV, JSON e XML (leitura e escrita próprias, com fflate). */
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { AppError } from "@/lib/errors";
import { esc, readText } from "./doc";

export type Cell = string | number | boolean | null;
export interface Sheet { name: string; rows: Cell[][] }
export type Workbook = Sheet[];

const xmlDoc = (s: string) => new DOMParser().parseFromString(s, "application/xml");
const MAX_CELLS = 2_000_000;

// ───────────── CSV / TSV ─────────────

export function parseCsv(text: string, delim?: string): Cell[][] {
  text = text.replace(/^\uFEFF/, "");
  if (!delim) {
    const first = text.slice(0, 5000).split(/\r?\n/).slice(0, 5).join("\n");
    const count = (d: string) => first.split(d).length;
    delim = [";", ",", "\t", "|"].sort((a, b) => count(b) - count(a))[0];
  }
  const rows: Cell[][] = [];
  let row: Cell[] = [], field = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
      else field += c;
    } else if (c === '"' && field === "") q = true;
    else if (c === delim) { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); rows.push(row); row = []; field = "";
    } else field += c;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  return rows;
}

export function writeCsv(rows: Cell[][], delim: string): string {
  const cell = (v: Cell) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /["\r\n]/.test(s) || s.includes(delim) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  // BOM: o Excel reconhece UTF-8 (acentos corretos)
  return "\uFEFF" + rows.map((r) => r.map(cell).join(delim)).join("\r\n") + "\r\n";
}

// ───────────── XLSX ─────────────

const colIndex = (ref: string) => {
  const m = /^([A-Z]+)/.exec(ref);
  if (!m) return 0;
  let n = 0;
  for (const ch of m[1]) n = n * 26 + ch.charCodeAt(0) - 64;
  return n - 1;
};
const colName = (i: number) => { let s = ""; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };

function excelDate(serial: number): string {
  const ms = Math.round((serial - 25569) * 86400 * 1000);
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  const date = `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
  const hasTime = Math.abs(serial % 1) > 1e-8;
  return hasTime ? `${date} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}` : date;
}

export function readXlsx(buf: Uint8Array): Workbook {
  let zip: Record<string, Uint8Array>;
  try { zip = unzipSync(buf); } catch { throw new AppError("Não foi possível abrir a planilha: o arquivo parece corrompido ou protegido por senha."); }
  const get = (p: string) => (zip[p] ? xmlDoc(strFromU8(zip[p])) : null);
  const wb = get("xl/workbook.xml");
  if (!wb) throw new AppError("Arquivo XLSX inválido.");
  const rels = new Map<string, string>();
  get("xl/_rels/workbook.xml.rels")?.querySelectorAll("Relationship").forEach((r) => {
    const t = r.getAttribute("Target") ?? "";
    rels.set(r.getAttribute("Id") ?? "", t.startsWith("/") ? t.slice(1) : `xl/${t}`);
  });
  const shared = Array.from(get("xl/sharedStrings.xml")?.getElementsByTagName("si") ?? []).map((si) => Array.from(si.getElementsByTagName("t")).filter((t) => t.parentElement?.tagName !== "rPh").map((t) => t.textContent ?? "").join(""));
  // Estilos de data
  const styles = get("xl/styles.xml");
  const customFmt = new Map<number, string>();
  styles?.querySelectorAll("numFmts numFmt").forEach((n) => customFmt.set(Number(n.getAttribute("numFmtId")), n.getAttribute("formatCode") ?? ""));
  const xfDate = Array.from(styles?.querySelectorAll("cellXfs xf") ?? []).map((xf) => {
    const id = Number(xf.getAttribute("numFmtId") ?? 0);
    if ((id >= 14 && id <= 22) || (id >= 45 && id <= 47)) return true;
    const code = customFmt.get(id);
    return !!code && /[dmyhs]/i.test(code.replace(/"[^"]*"|\[[^\]]*\]/g, ""));
  });
  const sheets: Workbook = [];
  let cells = 0;
  for (const s of Array.from(wb.getElementsByTagName("sheet"))) {
    const path = rels.get(s.getAttribute("r:id") ?? "");
    const doc = path ? get(path) : null;
    if (!doc) continue;
    const rows: Cell[][] = [];
    for (const r of Array.from(doc.getElementsByTagName("row"))) {
      const ri = Number(r.getAttribute("r") ?? rows.length + 1) - 1;
      const row: Cell[] = [];
      let ci = 0;
      for (const c of Array.from(r.getElementsByTagName("c"))) {
        const ref = c.getAttribute("r");
        if (ref) ci = colIndex(ref);
        const t = c.getAttribute("t");
        const v = c.getElementsByTagName("v")[0]?.textContent ?? null;
        let val: Cell = null;
        if (t === "s") val = v !== null ? shared[Number(v)] ?? "" : "";
        else if (t === "inlineStr") val = Array.from(c.getElementsByTagName("t")).map((x) => x.textContent ?? "").join("");
        else if (t === "b") val = v === "1";
        else if (t === "str" || t === "e") val = v;
        else if (v !== null) {
          const n = Number(v);
          val = xfDate[Number(c.getAttribute("s") ?? 0)] && Number.isFinite(n) ? excelDate(n) : n;
        }
        row[ci] = val;
        ci++;
        if (++cells > MAX_CELLS) throw new AppError("Planilha grande demais para converter no navegador (mais de 2 milhões de células).");
      }
      rows[ri] = Array.from(row, (x) => x ?? null);
    }
    sheets.push({ name: s.getAttribute("name") ?? `Planilha${sheets.length + 1}`, rows: Array.from(rows, (r) => r ?? []) });
  }
  return trimBook(sheets);
}

export function readOds(buf: Uint8Array): Workbook {
  let zip: Record<string, Uint8Array>;
  try { zip = unzipSync(buf); } catch { throw new AppError("Não foi possível abrir a planilha ODS."); }
  if (!zip["content.xml"]) throw new AppError("Arquivo ODS inválido.");
  const doc = xmlDoc(strFromU8(zip["content.xml"]));
  const sheets: Workbook = [];
  for (const t of Array.from(doc.getElementsByTagName("table:table"))) {
    const rows: Cell[][] = [];
    for (const r of Array.from(t.getElementsByTagName("table:table-row"))) {
      const row: Cell[] = [];
      for (const c of Array.from(r.children).filter((x) => x.tagName === "table:table-cell" || x.tagName === "table:covered-table-cell")) {
        const type = c.getAttribute("office:value-type");
        let v: Cell = Array.from(c.getElementsByTagName("text:p")).map((p) => p.textContent ?? "").join("\n");
        if (type === "float" || type === "percentage" || type === "currency") v = Number(c.getAttribute("office:value"));
        else if (type === "boolean") v = c.getAttribute("office:boolean-value") === "true";
        if (v === "") v = null;
        const rep = Math.min(Number(c.getAttribute("table:number-columns-repeated") ?? 1), v === null ? 1 : 1000);
        for (let k = 0; k < rep; k++) row.push(v);
      }
      const rep = Math.min(Number(r.getAttribute("table:number-rows-repeated") ?? 1), row.some((x) => x !== null) ? 1000 : 1);
      for (let k = 0; k < rep; k++) rows.push(row);
    }
    sheets.push({ name: t.getAttribute("table:name") ?? `Planilha${sheets.length + 1}`, rows });
  }
  return trimBook(sheets);
}

/** Remove linhas e colunas vazias no fim de cada planilha. */
function trimBook(wb: Workbook): Workbook {
  return wb.map((s) => {
    const rows = s.rows.map((r) => { const x = [...r]; while (x.length && (x[x.length - 1] === null || x[x.length - 1] === "")) x.pop(); return x; });
    while (rows.length && !rows[rows.length - 1].length) rows.pop();
    return { name: s.name, rows };
  });
}

const xmlEsc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");

export function writeXlsx(wb: Workbook): Blob {
  const files: Record<string, Uint8Array> = {};
  const names = wb.map((s, i) => (s.name || `Planilha${i + 1}`).replace(/[\\/?*[\]:]/g, " ").slice(0, 31) || `Planilha${i + 1}`);
  files["[Content_Types].xml"] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${wb.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`);
  files["_rels/.rels"] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  files["xl/workbook.xml"] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${xmlEsc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`);
  files["xl/_rels/workbook.xml.rels"] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${wb.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${wb.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`);
  files["xl/styles.xml"] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf fontId="0"/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>`);
  wb.forEach((s, si) => {
    const rows = s.rows.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => {
      if (v === null || v === undefined || v === "") return "";
      const ref = `${colName(ci)}${ri + 1}`;
      const st = ri === 0 && si >= 0 && s.rows.length > 1 && typeof v === "string" ? ' s="1"' : "";
      if (typeof v === "number" && Number.isFinite(v)) return `<c r="${ref}"${st}><v>${v}</v></c>`;
      if (typeof v === "boolean") return `<c r="${ref}" t="b"${st}><v>${v ? 1 : 0}</v></c>`;
      return `<c r="${ref}" t="inlineStr"${st}><is><t xml:space="preserve">${xmlEsc(String(v))}</t></is></c>`;
    }).join("")}</row>`).join("");
    files[`xl/worksheets/sheet${si + 1}.xml`] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows}</sheetData></worksheet>`);
  });
  return new Blob([zipSync(files, { level: 6 }) as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

// ───────────── JSON / XML ─────────────

/** Números escritos como texto viram números (ex.: vindos de CSV). Mantém zeros à esquerda e CPF/telefone como texto. */
function typed(v: Cell): Cell {
  if (typeof v !== "string") return v;
  const t = v.trim();
  if (/^-?(0|[1-9]\d{0,14})(\.\d+)?$/.test(t)) return Number(t);
  return v;
}

function headersOf(rows: Cell[][]): string[] {
  const h = (rows[0] ?? []).map((x, i) => (x === null || x === "" ? `coluna${i + 1}` : String(x)));
  const seen = new Map<string, number>();
  return h.map((x) => { const n = seen.get(x) ?? 0; seen.set(x, n + 1); return n ? `${x}_${n + 1}` : x; });
}

export function writeJson(wb: Workbook): string {
  const sheetObjs = (s: Sheet) => {
    const h = headersOf(s.rows);
    return s.rows.slice(1).map((r) => Object.fromEntries(h.map((k, i) => [k, typed(r[i] ?? null)])));
  };
  const data = wb.length === 1 ? sheetObjs(wb[0]) : Object.fromEntries(wb.map((s) => [s.name, sheetObjs(s)]));
  return JSON.stringify(data, null, 2) + "\n";
}

export function readJson(text: string): Workbook {
  let data: unknown;
  try { data = JSON.parse(text.replace(/^\uFEFF/, "")); } catch (e) { throw new AppError(`JSON inválido: ${(e as Error).message}`); }
  const toRows = (arr: unknown): Cell[][] => {
    if (!Array.isArray(arr)) {
      if (arr && typeof arr === "object") arr = [arr];
      else return [["valor"], [arr as Cell]];
    }
    const a = arr as unknown[];
    if (a.every(Array.isArray)) return (a as unknown[][]).map((r) => r.map(cellOf));
    const keys: string[] = [];
    for (const o of a) if (o && typeof o === "object") for (const k of Object.keys(flatten(o as Record<string, unknown>))) if (!keys.includes(k)) keys.push(k);
    if (!keys.length) return [["valor"], ...a.map((x) => [cellOf(x)])];
    return [keys, ...a.map((o) => { const f = o && typeof o === "object" ? flatten(o as Record<string, unknown>) : { valor: o }; return keys.map((k) => cellOf(f[k])); })];
  };
  if (data && typeof data === "object" && !Array.isArray(data)) {
    const entries = Object.entries(data as Record<string, unknown>);
    if (entries.length && entries.every(([, v]) => Array.isArray(v))) return entries.map(([name, v]) => ({ name, rows: toRows(v) }));
  }
  return [{ name: "Dados", rows: toRows(data) }];
}

function flatten(o: Record<string, unknown>, prefix = "", out: Record<string, unknown> = {}): Record<string, unknown> {
  for (const [k, v] of Object.entries(o)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) flatten(v as Record<string, unknown>, key, out);
    else out[key] = v;
  }
  return out;
}
function cellOf(v: unknown): Cell {
  if (v === null || v === undefined) return null;
  if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") return v;
  return JSON.stringify(v);
}

const tagName = (s: string) => {
  let t = s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9_.-]+/g, "_");
  if (!/^[A-Za-z_]/.test(t)) t = `_${t}`;
  return t || "campo";
};

export function writeXml(wb: Workbook): string {
  let out = `<?xml version="1.0" encoding="UTF-8"?>\n<dados>\n`;
  for (const s of wb) {
    const h = headersOf(s.rows).map(tagName);
    out += `  <planilha nome="${xmlEsc(s.name)}">\n`;
    for (const r of s.rows.slice(1)) out += `    <linha>${h.map((k, i) => `<${k}>${xmlEsc(String(r[i] ?? ""))}</${k}>`).join("")}</linha>\n`;
    out += `  </planilha>\n`;
  }
  return out + "</dados>\n";
}

export function readXml(text: string): Workbook {
  const doc = xmlDoc(text);
  if (doc.getElementsByTagName("parsererror").length) throw new AppError("XML inválido: verifique se o arquivo está bem formado.");
  const root = doc.documentElement;
  // Nosso próprio formato (várias planilhas) ou genérico: os filhos repetidos do elemento mais "tabular"
  const sheetsEl = Array.from(root.children).filter((c) => c.tagName === "planilha");
  const tableFrom = (parent: Element): Cell[][] => {
    const recs = Array.from(parent.children);
    const keys: string[] = [];
    const objs = recs.map((r) => {
      const o: Record<string, string> = {};
      for (const a of Array.from(r.attributes)) o[`@${a.name}`] = a.value;
      if (!r.children.length && r.textContent?.trim()) o[r.tagName] = r.textContent.trim();
      for (const c of Array.from(r.children)) o[c.tagName] = c.children.length ? new XMLSerializer().serializeToString(c) : c.textContent ?? "";
      for (const k of Object.keys(o)) if (!keys.includes(k)) keys.push(k);
      return o;
    });
    return [keys, ...objs.map((o) => keys.map((k) => typed(o[k] ?? null)))];
  };
  if (sheetsEl.length) return sheetsEl.map((s, i) => ({ name: s.getAttribute("nome") ?? `Planilha${i + 1}`, rows: tableFrom(s) }));
  // Desce enquanto houver um único filho
  let el: Element = root;
  while (el.children.length === 1 && el.children[0].children.length) el = el.children[0];
  return [{ name: el.tagName, rows: tableFrom(el) }];
}

export function workbookToHtml(wb: Workbook): string {
  return wb.map((s) => {
    const n = Math.max(0, ...s.rows.map((r) => r.length));
    const cell = (v: Cell) => esc(v === null ? "" : String(v)).replace(/\n/g, "<br>");
    const head = s.rows[0] ?? [];
    return `${wb.length > 1 ? `<h2>${esc(s.name)}</h2>\n` : ""}<table><thead><tr>${Array.from({ length: n }, (_, i) => `<th>${cell(head[i] ?? null)}</th>`).join("")}</tr></thead><tbody>${s.rows.slice(1).map((r) => `<tr>${Array.from({ length: n }, (_, i) => `<td>${cell(r[i] ?? null)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  }).join("\n");
}

// ───────────── Entrada / saída genéricas ─────────────

export async function readTable(b: Blob, fmt: string): Promise<Workbook> {
  switch (fmt) {
    case "xlsx": return readXlsx(new Uint8Array(await b.arrayBuffer()));
    case "ods": return readOds(new Uint8Array(await b.arrayBuffer()));
    case "csv": return [{ name: "Planilha1", rows: parseCsv(await readText(b)).map((r) => r.map(typed)) }];
    case "tsv": return [{ name: "Planilha1", rows: parseCsv(await readText(b), "\t").map((r) => r.map(typed)) }];
    case "json": return readJson(await readText(b));
    case "xml": return readXml(await readText(b));
  }
  throw new AppError(`Formato de tabela desconhecido: ${fmt}`);
}

export function writeTable(wb: Workbook, fmt: string, csvDelim: string): Blob {
  const text = (s: string, type: string) => new Blob([s], { type });
  const multi = (f: (s: Sheet) => string) => wb.length === 1 ? f(wb[0]) : wb.map((s) => `# ${s.name}\n${f(s)}`).join("\n");
  switch (fmt) {
    case "xlsx": return writeXlsx(wb);
    case "csv": return text(wb.length === 1 ? writeCsv(wb[0].rows, csvDelim) : "\uFEFF" + multi((s) => writeCsv(s.rows, csvDelim).replace(/^\uFEFF/, "")), "text/csv");
    case "tsv": return text(multi((s) => writeCsv(s.rows, "\t").replace(/^\uFEFF/, "")), "text/tab-separated-values");
    case "json": return text(writeJson(wb), "application/json");
    case "xml": return text(writeXml(wb), "application/xml");
  }
  throw new AppError(`Formato de tabela desconhecido: ${fmt}`);
}
