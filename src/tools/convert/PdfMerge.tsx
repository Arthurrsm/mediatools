"use client";
import { useState } from "react";
import { ArrowDown, ArrowUp, X } from "lucide-react";
import { FileDropzone } from "@/components/tool/FileDropzone";
import { JobStatus } from "@/components/tool/JobStatus";
import { Results, type ResultItem } from "@/components/tool/Results";
import { Section } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { useJob } from "@/hooks/useJob";
import { formatBytes, baseName } from "@/lib/format";
import { AppError } from "@/lib/errors";
import { detectFormat } from "@/lib/convert/formats";
import { decodeImage, drawToCanvas } from "@/lib/image/codec";
import { loadPdfLib, openPdfLib, pdfBlob } from "./pdfkit";

export default function PdfMerge() {
  const [files, setFiles] = useState<File[]>([]);
  const job = useJob<ResultItem[]>();
  const move = (i: number, d: number) => { const x = [...files]; const j = i + d; if (j < 0 || j >= x.length) return; [x[i], x[j]] = [x[j], x[i]]; setFiles(x); job.reset(); };

  const run = () => job.run(async ({ onProgress, setStage }) => {
    const { PDFDocument } = await loadPdfLib();
    const out = await PDFDocument.create();
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      setStage(`Adicionando ${f.name}`);
      const fmt = await detectFormat(f);
      if (fmt?.id === "pdf") {
        const src = await openPdfLib(f, f.name);
        (await out.copyPages(src, src.getPageIndices())).forEach((p) => out.addPage(p));
      } else if (fmt?.family === "image") {
        const d = await decodeImage(f, f.name);
        const c = drawToCanvas(d, d.width, d.height, "#fff");
        const jpg = new Uint8Array(await (await new Promise<Blob>((r) => c.toBlob((b) => r(b!), "image/jpeg", 0.92))).arrayBuffer());
        const img = await out.embedJpg(jpg);
        let [pw, ph] = [595.28, 841.89];
        if (img.width > img.height) [pw, ph] = [ph, pw];
        const page = out.addPage([pw, ph]);
        const k = Math.min((pw - 40) / img.width, (ph - 40) / img.height, 1);
        page.drawImage(img, { x: (pw - img.width * k) / 2, y: (ph - img.height * k) / 2, width: img.width * k, height: img.height * k });
      } else throw new AppError(`“${f.name}” não é PDF nem imagem. Para juntar documentos do Word ou Excel, converta-os para PDF primeiro no Conversor de arquivos.`);
      onProgress((i + 1) / (files.length + 0.5));
    }
    setStage("Salvando");
    const bytes = await out.save();
    return [{ name: `${baseName(files[0].name)}_juntado.pdf`, blob: pdfBlob(bytes), note: `${out.getPageCount()} páginas` }];
  });

  return (
    <>
      <Section title="1. PDFs e imagens (na ordem em que serão juntados)">
        <FileDropzone kind="any" multiple maxFiles={100} files={files} onFiles={(f) => { setFiles(f); job.reset(); }} disabled={job.running} label="Arraste os PDFs (ou imagens) que quer juntar" />
        {files.length > 1 && (
          <ol className="mt-4 space-y-2" data-testid="order">
            {files.map((f, i) => (
              <li key={`${f.name}-${i}`} className="flex items-center gap-2 rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm">
                <span className="w-6 text-muted">{i + 1}.</span><span className="min-w-0 flex-1 truncate">{f.name}</span><span className="text-xs text-muted">{formatBytes(f.size)}</span>
                <Button variant="ghost" size="sm" aria-label="Subir" disabled={i === 0 || job.running} onClick={() => move(i, -1)}><ArrowUp size={15} /></Button>
                <Button variant="ghost" size="sm" aria-label="Descer" disabled={i === files.length - 1 || job.running} onClick={() => move(i, 1)}><ArrowDown size={15} /></Button>
                <Button variant="ghost" size="sm" aria-label="Remover" disabled={job.running} onClick={() => setFiles(files.filter((_, j) => j !== i))}><X size={15} /></Button>
              </li>
            ))}
          </ol>
        )}
      </Section>
      <JobStatus job={job} onRun={run} runLabel={`Juntar ${files.length || ""} arquivos`} disabled={files.length < 2} hint={files.length < 2 ? "Escolha pelo menos 2 arquivos." : undefined} />
      {job.result && <Results items={job.result} originalSize={files.reduce((s, f) => s + f.size, 0)} />}
    </>
  );
}
