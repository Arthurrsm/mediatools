/** Carregamento preguiçoso das bibliotecas pesadas servidas em /vendor (fora do bundle). */
import { AppError } from "@/lib/errors";

const runtimeImport = (url: string): Promise<unknown> =>
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  (new Function("u", "return import(u)") as (u: string) => Promise<unknown>)(url);

const scripts = new Map<string, Promise<void>>();
function loadScript(src: string): Promise<void> {
  let p = scripts.get(src);
  if (!p) {
    p = new Promise<void>((res, rej) => {
      const s = document.createElement("script");
      s.src = src;
      s.async = true;
      s.onload = () => res();
      s.onerror = () => { scripts.delete(src); rej(new AppError("Falha ao carregar um componente do conversor. Verifique sua conexão e tente de novo.")); };
      document.head.appendChild(s);
    });
    scripts.set(src, p);
  }
  return p;
}

const vendor = (p: string) => `${location.origin}/vendor/${p}`;

/* eslint-disable @typescript-eslint/no-explicit-any */
export type PdfJs = any;
let pdfjsP: Promise<PdfJs> | null = null;
export function loadPdfJs(): Promise<PdfJs> {
  pdfjsP ??= runtimeImport(vendor("pdfjs/pdf.min.mjs")).then((m: any) => {
    m.GlobalWorkerOptions.workerSrc = vendor("pdfjs/pdf.worker.min.mjs");
    return m;
  }).catch((e) => { pdfjsP = null; throw e; });
  return pdfjsP;
}

export async function openPdf(data: Blob): Promise<any> {
  const pdfjs = await loadPdfJs();
  const task = pdfjs.getDocument({
    data: new Uint8Array(await data.arrayBuffer()),
    cMapUrl: vendor("pdfjs/cmaps/"), cMapPacked: true,
    standardFontDataUrl: vendor("pdfjs/standard_fonts/"),
    fontExtraProperties: true, // mantém o nome real da fonte (detecção de negrito)
    wasmUrl: vendor("pdfjs/wasm/"),
  });
  try {
    return await task.promise;
  } catch (e: any) {
    if (e?.name === "PasswordException") throw new AppError("Este PDF é protegido por senha. Remova a senha e tente novamente.");
    throw new AppError("Não foi possível abrir o PDF: o arquivo parece corrompido.");
  }
}

export async function loadPdfMake(): Promise<any> {
  await loadScript(vendor("pdfmake/pdfmake.min.js"));
  await loadScript(vendor("pdfmake/vfs_fonts.js"));
  return (window as any).pdfMake;
}

export async function loadMammoth(): Promise<any> {
  await loadScript(vendor("mammoth/mammoth.browser.min.js"));
  return (window as any).mammoth;
}
