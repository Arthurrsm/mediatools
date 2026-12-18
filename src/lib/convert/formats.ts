/**
 * Formatos conhecidos pelo conversor universal: extensão, família e rótulo.
 * A compatibilidade entre eles é decidida pelo grafo de conversões (./index.ts).
 */
export type Family = "image" | "pdf" | "document" | "table" | "presentation" | "audio" | "video" | "subtitle";

export interface FormatDef {
  id: string;
  label: string;
  family: Family;
  mime: string;
  /** Extensões aceitas na entrada (a primeira é a usada na saída) */
  exts: string[];
  /** Só pode ser lido (não é gerado) */
  inputOnly?: boolean;
  /** Formato reconhecido mas não suportado: mensagem explicando o que fazer */
  unsupported?: string;
}

export const familyLabel: Record<Family, string> = {
  image: "Imagem", pdf: "PDF", document: "Documento", table: "Planilha e dados", presentation: "Apresentação",
  audio: "Áudio", video: "Vídeo", subtitle: "Legenda",
};

export const formats: FormatDef[] = [
  // Documentos
  { id: "pdf", label: "PDF", family: "pdf", mime: "application/pdf", exts: ["pdf"] },
  { id: "docx", label: "Word (DOCX)", family: "document", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", exts: ["docx"] },
  { id: "odt", label: "OpenDocument (ODT)", family: "document", mime: "application/vnd.oasis.opendocument.text", exts: ["odt"], inputOnly: true },
  { id: "rtf", label: "RTF", family: "document", mime: "application/rtf", exts: ["rtf"], inputOnly: true },
  { id: "txt", label: "Texto (TXT)", family: "document", mime: "text/plain", exts: ["txt", "text", "log"] },
  { id: "md", label: "Markdown (MD)", family: "document", mime: "text/markdown", exts: ["md", "markdown"] },
  { id: "html", label: "Página web (HTML)", family: "document", mime: "text/html", exts: ["html", "htm"] },
  { id: "doc", label: "Word 97-2003 (DOC)", family: "document", mime: "application/msword", exts: ["doc"], inputOnly: true,
    unsupported: "O formato .doc (Word 97-2003) é binário e fechado. Abra no Word, LibreOffice ou Google Docs e salve como .docx; depois converta aqui." },
  // Planilhas e dados
  { id: "xlsx", label: "Excel (XLSX)", family: "table", mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", exts: ["xlsx", "xlsm"] },
  { id: "ods", label: "OpenDocument (ODS)", family: "table", mime: "application/vnd.oasis.opendocument.spreadsheet", exts: ["ods"], inputOnly: true },
  { id: "csv", label: "CSV", family: "table", mime: "text/csv", exts: ["csv"] },
  { id: "tsv", label: "TSV", family: "table", mime: "text/tab-separated-values", exts: ["tsv", "tab"] },
  { id: "json", label: "JSON", family: "table", mime: "application/json", exts: ["json"] },
  { id: "xml", label: "XML", family: "table", mime: "application/xml", exts: ["xml"] },
  { id: "xls", label: "Excel 97-2003 (XLS)", family: "table", mime: "application/vnd.ms-excel", exts: ["xls"], inputOnly: true,
    unsupported: "O formato .xls (Excel 97-2003) é binário e fechado. Abra no Excel, LibreOffice ou Google Planilhas e salve como .xlsx; depois converta aqui." },
  // Apresentações
  { id: "pptx", label: "PowerPoint (PPTX)", family: "presentation", mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", exts: ["pptx"], inputOnly: true },
  { id: "ppt", label: "PowerPoint 97-2003 (PPT)", family: "presentation", mime: "application/vnd.ms-powerpoint", exts: ["ppt"], inputOnly: true,
    unsupported: "O formato .ppt (PowerPoint 97-2003) é binário e fechado. Salve como .pptx no PowerPoint, LibreOffice ou Google Apresentações e converta aqui." },
  // Imagens
  { id: "jpg", label: "JPG / JPEG", family: "image", mime: "image/jpeg", exts: ["jpg", "jpeg", "jfif", "jpe"] },
  { id: "png", label: "PNG", family: "image", mime: "image/png", exts: ["png"] },
  { id: "webp", label: "WebP", family: "image", mime: "image/webp", exts: ["webp"] },
  { id: "avif", label: "AVIF", family: "image", mime: "image/avif", exts: ["avif"] },
  { id: "gif", label: "GIF", family: "image", mime: "image/gif", exts: ["gif"] },
  { id: "bmp", label: "BMP", family: "image", mime: "image/bmp", exts: ["bmp", "dib"] },
  { id: "tiff", label: "TIFF", family: "image", mime: "image/tiff", exts: ["tiff", "tif"] },
  { id: "ico", label: "ICO (ícone)", family: "image", mime: "image/x-icon", exts: ["ico"] },
  { id: "svg", label: "SVG (vetor)", family: "image", mime: "image/svg+xml", exts: ["svg"] },
  { id: "psd", label: "Photoshop (PSD)", family: "image", mime: "image/vnd.adobe.photoshop", exts: ["psd"], inputOnly: true },
  { id: "heic", label: "HEIC (iPhone)", family: "image", mime: "image/heic", exts: ["heic", "heif"], inputOnly: true },
  // Áudio
  { id: "mp3", label: "MP3", family: "audio", mime: "audio/mpeg", exts: ["mp3"] },
  { id: "wav", label: "WAV", family: "audio", mime: "audio/wav", exts: ["wav", "wave"] },
  { id: "m4a", label: "M4A (AAC)", family: "audio", mime: "audio/mp4", exts: ["m4a"] },
  { id: "aac", label: "AAC", family: "audio", mime: "audio/aac", exts: ["aac"] },
  { id: "flac", label: "FLAC", family: "audio", mime: "audio/flac", exts: ["flac"] },
  { id: "ogg", label: "OGG (Vorbis)", family: "audio", mime: "audio/ogg", exts: ["ogg", "oga"] },
  { id: "opus", label: "Opus", family: "audio", mime: "audio/opus", exts: ["opus", "weba"] },
  { id: "aiff", label: "AIFF", family: "audio", mime: "audio/aiff", exts: ["aiff", "aif"] },
  { id: "wma", label: "WMA", family: "audio", mime: "audio/x-ms-wma", exts: ["wma"] },
  { id: "ac3", label: "AC3", family: "audio", mime: "audio/ac3", exts: ["ac3"] },
  { id: "amr", label: "AMR", family: "audio", mime: "audio/amr", exts: ["amr"], inputOnly: true },
  // Vídeo
  { id: "mp4", label: "MP4", family: "video", mime: "video/mp4", exts: ["mp4", "m4v"] },
  { id: "webm", label: "WebM", family: "video", mime: "video/webm", exts: ["webm"] },
  { id: "mkv", label: "MKV", family: "video", mime: "video/x-matroska", exts: ["mkv"] },
  { id: "mov", label: "MOV", family: "video", mime: "video/quicktime", exts: ["mov", "qt"] },
  { id: "avi", label: "AVI", family: "video", mime: "video/x-msvideo", exts: ["avi"] },
  { id: "wmv", label: "WMV", family: "video", mime: "video/x-ms-wmv", exts: ["wmv", "asf"], inputOnly: true },
  { id: "flv", label: "FLV", family: "video", mime: "video/x-flv", exts: ["flv"] },
  { id: "ts", label: "MPEG-TS", family: "video", mime: "video/mp2t", exts: ["ts", "mts", "m2ts"] },
  { id: "mpeg", label: "MPEG", family: "video", mime: "video/mpeg", exts: ["mpeg", "mpg", "vob"], inputOnly: true },
  { id: "3gp", label: "3GP", family: "video", mime: "video/3gpp", exts: ["3gp", "3g2"] },
  { id: "ogv", label: "OGV", family: "video", mime: "video/ogg", exts: ["ogv"] },
  // Legendas
  { id: "srt", label: "SRT", family: "subtitle", mime: "application/x-subrip", exts: ["srt"] },
  { id: "vtt", label: "WebVTT (VTT)", family: "subtitle", mime: "text/vtt", exts: ["vtt"] },
  { id: "ass", label: "ASS / SSA", family: "subtitle", mime: "text/x-ssa", exts: ["ass", "ssa"] },
  { id: "sbv", label: "SBV (YouTube)", family: "subtitle", mime: "text/plain", exts: ["sbv"] },
  { id: "lrc", label: "LRC (letras)", family: "subtitle", mime: "text/plain", exts: ["lrc"] },
];

export const formatById = Object.fromEntries(formats.map((f) => [f.id, f])) as Record<string, FormatDef>;

const byExt = new Map<string, FormatDef>();
for (const f of formats) for (const e of f.exts) if (!byExt.has(e)) byExt.set(e, f);

export function extFor(id: string): string {
  return formatById[id]?.exts[0] ?? id;
}

/** Reconhece o formato pela assinatura binária e, se não houver, pela extensão. */
export async function detectFormat(file: Blob & { name?: string }): Promise<FormatDef | null> {
  const name = (file.name ?? "").toLowerCase();
  const ext = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1) : "";
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const ascii = String.fromCharCode(...head);
  const hex = Array.from(head.slice(0, 4)).map((b) => b.toString(16).padStart(2, "0")).join("");
  if (ascii.startsWith("%PDF")) return formatById.pdf;
  if (hex === "89504e47") return formatById.png;
  if (hex.startsWith("ffd8ff")) return formatById.jpg;
  if (ascii.startsWith("GIF8")) return formatById.gif;
  if (ascii.startsWith("RIFF") && ascii.slice(8, 12) === "WEBP") return formatById.webp;
  if (ascii.startsWith("8BPS")) return formatById.psd;
  if (ascii.startsWith("{\\rtf")) return formatById.rtf;
  // ZIP (docx/xlsx/pptx/odt/ods) e OLE (doc/xls/ppt): a extensão decide
  return byExt.get(ext) ?? null;
}
