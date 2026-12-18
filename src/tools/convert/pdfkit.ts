/** Utilidades de PDF compartilhadas pelas ferramentas Juntar, Dividir e Organizar. */
import type { PDFDocument as PDFDoc } from "pdf-lib";
import { AppError } from "@/lib/errors";

export async function loadPdfLib() { return import("pdf-lib"); }

export async function openPdfLib(file: Blob, name: string): Promise<PDFDoc> {
  const { PDFDocument } = await loadPdfLib();
  try {
    return await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: false, updateMetadata: false });
  } catch (e) {
    if (/encrypt/i.test(String(e))) throw new AppError(`“${name}” é protegido por senha. Remova a proteção antes.`);
    throw new AppError(`Não foi possível abrir “${name}”: o PDF parece corrompido.`);
  }
}

export function pdfBlob(bytes: Uint8Array): Blob {
  return new Blob([bytes as BlobPart], { type: "application/pdf" });
}

/** "1-3, 5, 8-10" → [[1,3],[5,5],[8,10]] (1-based, dentro de 1..total). */
export function parseRanges(s: string, total: number): [number, number][] {
  const out: [number, number][] = [];
  for (const part of s.split(/[,;]+/).map((x) => x.trim()).filter(Boolean)) {
    const m = /^(\d+)?\s*(?:-|a|até)\s*(\d+)?$/i.exec(part) ?? (/^\d+$/.test(part) ? [part, part, part] : null);
    if (!m) throw new AppError(`Intervalo inválido: “${part}”. Use, por exemplo, 1-3, 5, 8-10.`);
    const a = Number(m[1] ?? 1), b = Number(m[2] ?? total);
    if (a < 1 || b < 1 || a > total || b > total) throw new AppError(`O intervalo “${part}” está fora do documento (1 a ${total}).`);
    out.push(a <= b ? [a, b] : [b, a]);
  }
  if (!out.length) throw new AppError("Informe pelo menos um intervalo de páginas.");
  return out;
}
