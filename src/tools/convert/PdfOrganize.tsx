"use client";
import { useEffect, useState } from "react";
import { RotateCcw, RotateCw, Trash2, Undo2 } from "lucide-react";
import { FileDropzone } from "@/components/tool/FileDropzone";
import { JobStatus } from "@/components/tool/JobStatus";
import { Results, type ResultItem } from "@/components/tool/Results";
import { Section } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { useJob } from "@/hooks/useJob";
import { baseName } from "@/lib/format";
import { toUserMessage } from "@/lib/errors";
import { openPdf } from "@/lib/convert/loaders";
import { loadPdfLib, openPdfLib, pdfBlob } from "./pdfkit";

interface Pg { src: number; rot: number; thumb: string; deleted: boolean }

export default function PdfOrganize() {
  const [files, setFiles] = useState<File[]>([]);
  const file = files[0];
  const [pages, setPages] = useState<Pg[]>([]);
  const [loading, setLoading] = useState(0);
  const [err, setErr] = useState("");
  const [drag, setDrag] = useState<number | null>(null);
  const job = useJob<ResultItem[]>();

  useEffect(() => {
    setPages([]); setErr("");
    if (!file) return;
    let alive = true;
    (async () => {
      try {
        const pdf = await openPdf(file);
        const n = Math.min(pdf.numPages, 500);
        const out: Pg[] = [];
        for (let i = 1; i <= n && alive; i++) {
          const page = await pdf.getPage(i);
          const vp0 = page.getViewport({ scale: 1 });
          const vp = page.getViewport({ scale: 160 / Math.max(vp0.width, vp0.height) });
          const c = document.createElement("canvas"); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
          const ctx = c.getContext("2d")!; ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
          await page.render({ canvasContext: ctx, canvas: c, viewport: vp }).promise;
          out.push({ src: i - 1, rot: 0, thumb: c.toDataURL("image/jpeg", 0.7), deleted: false });
          setLoading(i / n);
          if (i % 8 === 0 || i === n) setPages([...out]);
        }
      } catch (e) { if (alive) setErr(toUserMessage(e)); }
    })();
    return () => { alive = false; };
  }, [file]);

  const upd = (i: number, f: (p: Pg) => Pg) => { setPages(pages.map((p, j) => (j === i ? f(p) : p))); job.reset(); };
  const kept = pages.filter((p) => !p.deleted);
  const dropOn = (i: number) => { if (drag === null || drag === i) return; const x = [...pages]; const [m] = x.splice(drag, 1); x.splice(i, 0, m); setPages(x); setDrag(i); job.reset(); };

  const run = () => job.run(async ({ setStage }) => {
    const { PDFDocument, degrees } = await loadPdfLib();
    const src = await openPdfLib(file, file.name);
    const out = await PDFDocument.create();
    setStage("Montando o novo PDF");
    const copied = await out.copyPages(src, kept.map((p) => p.src));
    copied.forEach((p, i) => { p.setRotation(degrees((p.getRotation().angle + kept[i].rot + 360) % 360)); out.addPage(p); });
    return [{ name: `${baseName(file.name)}_organizado.pdf`, blob: pdfBlob(await out.save()), note: `${kept.length} páginas` }];
  });

  return (
    <>
      <Section title="1. PDF">
        <FileDropzone kind="any" files={files} onFiles={(f) => { setFiles(f); job.reset(); }} disabled={job.running} label="Arraste o PDF que quer organizar" />
        {err && <p role="alert" className="mt-3 text-sm text-danger">{err}</p>}
      </Section>
      {pages.length > 0 && (
        <Section title={`2. Páginas (${kept.length} de ${pages.length})`} actions={<div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={() => setPages(pages.map((p) => ({ ...p, rot: (p.rot + 270) % 360 })))}><RotateCcw size={15} /> Girar todas</Button>
          <Button variant="secondary" size="sm" onClick={() => setPages(pages.map((p) => ({ ...p, rot: (p.rot + 90) % 360 })))}><RotateCw size={15} /> Girar todas</Button>
        </div>}>
          <p className="mb-3 text-xs text-muted">Arraste as miniaturas para mudar a ordem. {loading < 1 && `Carregando… ${Math.round(loading * 100)}%`}</p>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6" data-testid="pages">
            {pages.map((p, i) => (
              <li key={p.src} draggable onDragStart={() => setDrag(i)} onDragOver={(e) => { e.preventDefault(); dropOn(i); }} onDragEnd={() => setDrag(null)}
                className={`flex cursor-grab flex-col items-center gap-2 rounded-lg border p-2 ${p.deleted ? "border-danger/40 opacity-40" : "border-border"} ${drag === i ? "ring-2 ring-brand" : ""}`}>
                <div className="flex h-40 w-full items-center justify-center overflow-hidden">
                  <img src={p.thumb} alt={`Página ${p.src + 1}`} className="max-h-full max-w-full shadow transition-transform" style={{ transform: `rotate(${p.rot}deg)` }} draggable={false} />
                </div>
                <span className="text-xs text-muted">Página {p.src + 1}</span>
                <div className="flex gap-1">
                  <Button variant="ghost" size="sm" aria-label="Girar à esquerda" onClick={() => upd(i, (x) => ({ ...x, rot: (x.rot + 270) % 360 }))}><RotateCcw size={14} /></Button>
                  <Button variant="ghost" size="sm" aria-label="Girar à direita" onClick={() => upd(i, (x) => ({ ...x, rot: (x.rot + 90) % 360 }))}><RotateCw size={14} /></Button>
                  <Button variant="ghost" size="sm" aria-label={p.deleted ? "Restaurar" : "Excluir"} onClick={() => upd(i, (x) => ({ ...x, deleted: !x.deleted }))}>{p.deleted ? <Undo2 size={14} /> : <Trash2 size={14} />}</Button>
                </div>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <JobStatus job={job} onRun={run} runLabel="Salvar PDF" disabled={!kept.length || loading < 1} />
      {job.result && <Results items={job.result} />}
    </>
  );
}
