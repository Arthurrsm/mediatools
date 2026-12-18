// Copia os motores WebAssembly/JS para /public/vendor, para que sejam servidos
// como arquivos estáticos (sem passar pelo bundler). Executado no postinstall,
// funciona igual no Windows, Linux e na Vercel.
import { cpSync, mkdirSync, existsSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const nm = (p) => join(root, "node_modules", p);
const out = (p) => join(root, "public", "vendor", p);

const jobs = [
  // Classe FFmpeg + worker (ESM)
  { from: nm("@ffmpeg/ffmpeg/dist/esm"), to: out("ffmpeg") },
  // Núcleo FFmpeg single-thread (não exige SharedArrayBuffer/COOP/COEP)
  { from: nm("@ffmpeg/core/dist/esm"), to: out("ffmpeg-core") },
  // Transformers.js (Whisper) — bundle de navegador autocontido
  {
    from: nm("@huggingface/transformers/dist/transformers.min.js"),
    to: out("transformers/transformers.min.js"),
  },
  // Conversor de arquivos: PDF.js (leitura/renderização de PDF), pdfmake (gera PDF) e mammoth (lê DOCX)
  { from: nm("pdfjs-dist/build/pdf.min.mjs"), to: out("pdfjs/pdf.min.mjs") },
  { from: nm("pdfjs-dist/build/pdf.worker.min.mjs"), to: out("pdfjs/pdf.worker.min.mjs") },
  { from: nm("pdfjs-dist/cmaps"), to: out("pdfjs/cmaps") },
  { from: nm("pdfjs-dist/standard_fonts"), to: out("pdfjs/standard_fonts") },
  { from: nm("pdfjs-dist/wasm"), to: out("pdfjs/wasm") },
  { from: nm("pdfmake/build/pdfmake.min.js"), to: out("pdfmake/pdfmake.min.js") },
  { from: nm("pdfmake/build/vfs_fonts.js"), to: out("pdfmake/vfs_fonts.js") },
  { from: nm("mammoth/mammoth.browser.min.js"), to: out("mammoth/mammoth.browser.min.js") },
];

for (const { from, to } of jobs) {
  if (!existsSync(from)) {
    console.warn(`[copy-wasm] não encontrado: ${from}`);
    continue;
  }
  rmSync(to, { recursive: true, force: true });
  mkdirSync(dirname(to), { recursive: true });
  cpSync(from, to, { recursive: true });
  console.log(`[copy-wasm] ${from.replace(root, ".")} -> ${to.replace(root, ".")}`);
}
