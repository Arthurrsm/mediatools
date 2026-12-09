import { decodeImage, type Decoded } from "./codec";
import type { ResultItem } from "@/components/tool/Results";

/** Processa imagens uma a uma (libera memória entre elas) com progresso. */
export async function processImages(files: File[], fn: (d: Decoded, f: File) => Promise<ResultItem>, onProgress: (p: number) => void, setStage?: (s: string) => void): Promise<ResultItem[]> {
  const out: ResultItem[] = [];
  for (let i = 0; i < files.length; i++) {
    setStage?.(`Processando ${i + 1} de ${files.length}: ${files[i].name}`);
    const d = await decodeImage(files[i], files[i].name);
    try {
      out.push(await fn(d, files[i]));
    } finally {
      if ("close" in d.bitmap) d.bitmap.close();
    }
    onProgress((i + 1) / files.length);
  }
  return out;
}
