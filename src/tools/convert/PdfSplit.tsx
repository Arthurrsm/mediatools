"use client";
import { useEffect, useState } from "react";
import { FileDropzone } from "@/components/tool/FileDropzone";
import { JobStatus } from "@/components/tool/JobStatus";
import { Results, type ResultItem } from "@/components/tool/Results";
import { Section } from "@/components/ui/Card";
import { Field, NumberInput, Segmented } from "@/components/ui/Fields";
import { useJob } from "@/hooks/useJob";
import { baseName } from "@/lib/format";
import { loadPdfLib, openPdfLib, parseRanges, pdfBlob } from "./pdfkit";

type Mode = "each" | "ranges" | "every" | "extract";

export default function PdfSplit() {
  const [files, setFiles] = useState<File[]>([]);
  const file = files[0];
  const [pages, setPages] = useState(0);
  const [mode, setMode] = useState<Mode>("each");
  const [ranges, setRanges] = useState("1-2, 3");
  const [every, setEvery] = useState(2);
  const [err, setErr] = useState("");
  const job = useJob<ResultItem[]>();

  useEffect(() => {
    setPages(0); setErr("");
    if (!file) return;
    openPdfLib(file, file.name).then((d) => setPages(d.getPageCount())).catch((e) => setErr(e.message));
  }, [file]);

  const run = () => job.run(async ({ onProgress, setStage }) => {
    const { PDFDocument } = await loadPdfLib();
    const src = await openPdfLib(file, file.name);
    const total = src.getPageCount();
    let groups: [number, number][];
    if (mode === "each") groups = Array.from({ length: total }, (_, i) => [i + 1, i + 1]);
    else if (mode === "every") groups = Array.from({ length: Math.ceil(total / every) }, (_, i) => [i * every + 1, Math.min(total, (i + 1) * every)]);
    else groups = parseRanges(ranges, total);
    const name = baseName(file.name);
    const out: ResultItem[] = [];
    const make = async (idx: number[]) => { const d = await PDFDocument.create(); (await d.copyPages(src, idx)).forEach((p) => d.addPage(p)); return pdfBlob(await d.save()); };
    if (mode === "extract") {
      const idx = groups.flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, k) => a - 1 + k));
      out.push({ name: `${name}_paginas.pdf`, blob: await make(idx), note: `${idx.length} páginas` });
    } else {
      for (let g = 0; g < groups.length; g++) {
        const [a, b] = groups[g];
        setStage(`Parte ${g + 1} de ${groups.length}`);
        out.push({ name: `${name}_${a === b ? `pagina-${a}` : `paginas-${a}-${b}`}.pdf`, blob: await make(Array.from({ length: b - a + 1 }, (_, k) => a - 1 + k)), note: a === b ? `página ${a}` : `páginas ${a} a ${b}` });
        onProgress((g + 1) / groups.length);
      }
    }
    return out;
  });

  return (
    <>
      <Section title="1. PDF">
        <FileDropzone kind="any" files={files} onFiles={(f) => { setFiles(f); job.reset(); }} disabled={job.running} label="Arraste o PDF que quer dividir" />
        {pages > 0 && <p className="mt-3 text-sm text-muted" data-testid="pages">{pages} páginas</p>}
        {err && <p role="alert" className="mt-3 text-sm text-danger">{err}</p>}
      </Section>
      <Section title="2. Como dividir">
        <Segmented value={mode} onChange={setMode} options={[{ value: "each", label: "Uma página por arquivo" }, { value: "ranges", label: "Por intervalos" }, { value: "every", label: "A cada N páginas" }, { value: "extract", label: "Extrair páginas num PDF" }]} />
        <div className="mt-4 max-w-md">
          {(mode === "ranges" || mode === "extract") && <Field label="Páginas" htmlFor="ps-r" hint={mode === "ranges" ? "Cada intervalo vira um arquivo. Ex.: 1-3, 4-6, 7" : "As páginas escolhidas vão para um único PDF. Ex.: 1, 3, 5-8"}><input id="ps-r" className="field" value={ranges} onChange={(e) => setRanges(e.target.value)} /></Field>}
          {mode === "every" && <Field label="Páginas por arquivo" htmlFor="ps-n"><NumberInput id="ps-n" value={every} onChange={(v) => setEvery(Math.max(1, Math.floor(v) || 1))} min={1} /></Field>}
        </div>
      </Section>
      <JobStatus job={job} onRun={run} runLabel="Dividir PDF" disabled={!file || !pages} />
      {job.result && <Results items={job.result} zipName={`${file ? baseName(file.name) : "pdf"}_dividido.zip`} />}
    </>
  );
}
