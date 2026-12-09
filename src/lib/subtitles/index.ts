/**
 * Leitura e escrita de legendas (SRT, VTT, ASS/SSA, SBV, LRC, TXT, JSON).
 * Implementação própria, sem dependências.
 */
export interface Cue { start: number; end: number; text: string }
export type SubFormat = "srt" | "vtt" | "ass" | "ssa" | "sbv" | "lrc" | "txt" | "json";

export const subFormats: { value: SubFormat; label: string }[] = [
  { value: "srt", label: "SRT (SubRip)" },
  { value: "vtt", label: "VTT (WebVTT)" },
  { value: "ass", label: "ASS (Advanced SubStation)" },
  { value: "ssa", label: "SSA (SubStation Alpha)" },
  { value: "sbv", label: "SBV (YouTube)" },
  { value: "lrc", label: "LRC (letras sincronizadas)" },
  { value: "txt", label: "TXT (somente texto)" },
  { value: "json", label: "JSON" },
];

// ───────── tempo ─────────
const pad = (n: number, l = 2) => String(Math.floor(n)).padStart(l, "0");
function split(t: number) {
  const ms = Math.round(Math.max(0, t) * 1000);
  return { h: Math.floor(ms / 3600000), m: Math.floor((ms % 3600000) / 60000), s: Math.floor((ms % 60000) / 1000), ms: ms % 1000 };
}
export const fmtSrtTime = (t: number) => { const x = split(t); return `${pad(x.h)}:${pad(x.m)}:${pad(x.s)},${pad(x.ms, 3)}`; };
export const fmtVttTime = (t: number) => { const x = split(t); return `${pad(x.h)}:${pad(x.m)}:${pad(x.s)}.${pad(x.ms, 3)}`; };
const fmtAssTime = (t: number) => { const x = split(t); return `${x.h}:${pad(x.m)}:${pad(x.s)}.${pad(Math.floor(x.ms / 10))}`; };
const fmtSbvTime = (t: number) => { const x = split(t); return `${x.h}:${pad(x.m)}:${pad(x.s)}.${pad(x.ms, 3)}`; };
const fmtLrcTime = (t: number) => { const x = split(t); return `${pad(x.h * 60 + x.m)}:${pad(x.s)}.${pad(Math.floor(x.ms / 10))}`; };

/** Aceita 00:01:02,500 | 01:02.5 | 1:02:03.45 */
export function parseTime(s: string): number {
  const m = s.trim().replace(",", ".").match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/);
  if (!m) return NaN;
  return (Number(m[1] ?? 0) * 3600) + Number(m[2]) * 60 + Number(m[3]);
}

// ───────── detecção ─────────
export function detectFormat(text: string, filename = ""): SubFormat {
  const ext = filename.split(".").pop()?.toLowerCase();
  const t = text.trimStart();
  if (t.startsWith("WEBVTT")) return "vtt";
  if (/^\[Script Info\]/im.test(t)) return /ScriptType:\s*v4\.00\+/i.test(t) || /\[V4\+ Styles\]/i.test(t) ? "ass" : "ssa";
  if (t.startsWith("[") && t.includes('"start"')) return "json";
  if (/^\[\d{1,3}:\d{2}(\.\d+)?\]/m.test(t)) return "lrc";
  if (/^\d+:\d{2}:\d{2}\.\d{3},\d+:\d{2}:\d{2}\.\d{3}/m.test(t)) return "sbv";
  if (/\d{2}:\d{2}:\d{2}[,.]\d{3}\s*-->/.test(t)) return "srt";
  if (ext && ["srt", "vtt", "ass", "ssa", "sbv", "lrc", "json", "txt"].includes(ext)) return ext as SubFormat;
  return "txt";
}

// ───────── parsers ─────────
function stripBom(s: string) { return s.replace(/^﻿/, "").replace(/\r\n?/g, "\n"); }

function parseSrtLike(text: string): Cue[] {
  const cues: Cue[] = [];
  for (const block of text.split(/\n{2,}/)) {
    const lines = block.split("\n").filter((l, i) => !(i === 0 && /^\d+$/.test(l.trim())));
    const idx = lines.findIndex((l) => l.includes("-->"));
    if (idx < 0) continue;
    const [a, b] = lines[idx].split("-->");
    const start = parseTime(a.trim().split(/\s+/)[0]);
    const end = parseTime(b.trim().split(/\s+/)[0]);
    const body = lines.slice(idx + 1).join("\n").trim();
    if (Number.isFinite(start) && Number.isFinite(end)) cues.push({ start, end, text: body });
  }
  return cues;
}

function parseVtt(text: string): Cue[] {
  const body = text.replace(/^WEBVTT[^\n]*\n/, "").split(/\n{2,}/).filter((b) => !/^(NOTE|STYLE|REGION)\b/.test(b.trim())).join("\n\n");
  return parseSrtLike(body).map((c) => ({ ...c, text: c.text.replace(/<\/?(c|v|lang|ruby|rt)[^>]*>/g, "").replace(/<\d{2}:\d{2}[^>]*>/g, "") }));
}

function parseAss(text: string): Cue[] {
  const cues: Cue[] = [];
  let fields: string[] = [];
  let inEvents = false;
  for (const line of text.split("\n")) {
    const l = line.trim();
    if (/^\[Events\]/i.test(l)) { inEvents = true; continue; }
    if (/^\[/.test(l)) { inEvents = false; continue; }
    if (!inEvents) continue;
    if (/^Format:/i.test(l)) { fields = l.slice(7).split(",").map((f) => f.trim().toLowerCase()); continue; }
    if (/^Dialogue:/i.test(l)) {
      const parts = l.slice(9).split(",");
      const n = fields.length || 10;
      const vals = [...parts.slice(0, n - 1), parts.slice(n - 1).join(",")];
      const get = (k: string) => vals[fields.indexOf(k)] ?? "";
      const start = parseTime(get("start"));
      const end = parseTime(get("end"));
      const t = get("text").replace(/\{[^}]*\}/g, "").replace(/\\N/gi, "\n").replace(/\\h/g, " ").trim();
      if (Number.isFinite(start) && Number.isFinite(end)) cues.push({ start, end, text: t });
    }
  }
  return cues;
}

function parseSbv(text: string): Cue[] {
  const cues: Cue[] = [];
  for (const block of text.split(/\n{2,}/)) {
    const [head, ...rest] = block.split("\n");
    const m = head?.match(/^([\d:.]+),([\d:.]+)$/);
    if (!m) continue;
    cues.push({ start: parseTime(m[1]), end: parseTime(m[2]), text: rest.join("\n").trim() });
  }
  return cues;
}

function parseLrc(text: string): Cue[] {
  const items: { t: number; text: string }[] = [];
  for (const line of text.split("\n")) {
    const tags = [...line.matchAll(/\[(\d{1,3}):(\d{2}(?:\.\d+)?)\]/g)];
    if (!tags.length) continue;
    const content = line.replace(/\[[^\]]*\]/g, "").trim();
    for (const tg of tags) items.push({ t: Number(tg[1]) * 60 + Number(tg[2]), text: content });
  }
  items.sort((a, b) => a.t - b.t);
  return items.map((it, i) => ({ start: it.t, end: items[i + 1]?.t ?? it.t + 4, text: it.text })).filter((c) => c.text);
}

function parseTxt(text: string): Cue[] {
  // Texto puro: cada linha não vazia vira um bloco de 3 s
  return text.split("\n").map((l) => l.trim()).filter(Boolean).map((t, i) => ({ start: i * 3, end: i * 3 + 3, text: t }));
}

function parseJson(text: string): Cue[] {
  const data = JSON.parse(text);
  const arr = Array.isArray(data) ? data : data.cues ?? data.segments ?? [];
  return arr.map((c: { start: number | string; end: number | string; text: string }) => ({
    start: typeof c.start === "number" ? c.start : parseTime(String(c.start)),
    end: typeof c.end === "number" ? c.end : parseTime(String(c.end)),
    text: String(c.text ?? "").trim(),
  })).filter((c: Cue) => Number.isFinite(c.start) && Number.isFinite(c.end));
}

export function parseSubtitles(raw: string, filename = ""): { cues: Cue[]; format: SubFormat } {
  const text = stripBom(raw);
  const format = detectFormat(text, filename);
  let cues: Cue[];
  switch (format) {
    case "vtt": cues = parseVtt(text); break;
    case "ass": case "ssa": cues = parseAss(text); break;
    case "sbv": cues = parseSbv(text); break;
    case "lrc": cues = parseLrc(text); break;
    case "json": cues = parseJson(text); break;
    case "txt": cues = parseTxt(text); break;
    default: cues = parseSrtLike(text);
  }
  return { cues: cues.sort((a, b) => a.start - b.start), format };
}

// ───────── escrita ─────────
const assEscape = (t: string) => t.replace(/<\/?i>/g, (m) => (m === "<i>" ? "{\\i1}" : "{\\i0}")).replace(/<\/?b>/g, (m) => (m === "<b>" ? "{\\b1}" : "{\\b0}")).replace(/<[^>]+>/g, "").replace(/\n/g, "\\N");
const plain = (t: string) => t.replace(/<[^>]+>/g, "");

export function serializeSubtitles(cues: Cue[], format: SubFormat, opts: { title?: string } = {}): string {
  switch (format) {
    case "srt":
      return cues.map((c, i) => `${i + 1}\n${fmtSrtTime(c.start)} --> ${fmtSrtTime(c.end)}\n${c.text}\n`).join("\n");
    case "vtt":
      return "WEBVTT\n\n" + cues.map((c) => `${fmtVttTime(c.start)} --> ${fmtVttTime(c.end)}\n${c.text}\n`).join("\n");
    case "sbv":
      return cues.map((c) => `${fmtSbvTime(c.start)},${fmtSbvTime(c.end)}\n${plain(c.text)}\n`).join("\n");
    case "lrc":
      return (opts.title ? `[ti:${opts.title}]\n` : "") + cues.map((c) => `[${fmtLrcTime(c.start)}]${plain(c.text).replace(/\n/g, " ")}`).join("\n") + "\n";
    case "txt":
      return cues.map((c) => plain(c.text)).join("\n") + "\n";
    case "json":
      return JSON.stringify(cues.map((c) => ({ start: Number(c.start.toFixed(3)), end: Number(c.end.toFixed(3)), text: c.text })), null, 2);
    case "ass":
    case "ssa": {
      const v4p = format === "ass";
      const head = `[Script Info]\nTitle: ${opts.title ?? "Legenda"}\nScriptType: ${v4p ? "v4.00+" : "v4.00"}\nPlayResX: 1920\nPlayResY: 1080\nWrapStyle: 0\n\n`;
      const styles = v4p
        ? "[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Default,Arial,64,&H00FFFFFF,&H000000FF,&H00000000,&H64000000,0,0,0,0,100,100,0,0,1,3,1,2,60,60,50,1\n\n"
        : "[V4 Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, TertiaryColour, BackColour, Bold, Italic, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, AlphaLevel, Encoding\nStyle: Default,Arial,64,16777215,255,0,0,0,0,1,3,1,2,60,60,50,0,1\n\n";
      const evHead = v4p ? "[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n" : "[Events]\nFormat: Marked, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n";
      const lines = cues.map((c) => `Dialogue: ${v4p ? 0 : "Marked=0"},${fmtAssTime(c.start)},${fmtAssTime(c.end)},Default,,0,0,0,,${assEscape(c.text)}`);
      return head + styles + evHead + lines.join("\n") + "\n";
    }
  }
}

export function shiftCues(cues: Cue[], offset: number, factor = 1): Cue[] {
  return cues.map((c) => ({ ...c, start: Math.max(0, c.start * factor + offset), end: Math.max(0, c.end * factor + offset) }));
}

export function validateCues(cues: Cue[]): string[] {
  const issues: string[] = [];
  cues.forEach((c, i) => {
    if (c.end <= c.start) issues.push(`Bloco ${i + 1}: fim antes do início.`);
    if (i > 0 && c.start < cues[i - 1].end - 0.001) issues.push(`Bloco ${i + 1}: sobrepõe o bloco anterior.`);
    if (!c.text.trim()) issues.push(`Bloco ${i + 1}: texto vazio.`);
  });
  return issues;
}

export const subMime: Record<SubFormat, string> = {
  srt: "application/x-subrip", vtt: "text/vtt", ass: "text/plain", ssa: "text/plain", sbv: "text/plain", lrc: "text/plain", txt: "text/plain", json: "application/json",
};

export function subtitleBlob(cues: Cue[], format: SubFormat, title?: string): Blob {
  return new Blob([serializeSubtitles(cues, format, { title })], { type: `${subMime[format]};charset=utf-8` });
}

/** Lê arquivo de texto detectando UTF-8 / UTF-16 / Windows-1252 (legendas antigas). */
export async function readTextFile(file: File): Promise<string> {
  const buf = new Uint8Array(await file.arrayBuffer());
  if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder("utf-16le").decode(buf);
  if (buf[0] === 0xfe && buf[1] === 0xff) return new TextDecoder("utf-16be").decode(buf);
  try { return new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch { return new TextDecoder("windows-1252").decode(buf); }
}
