"use client";
import { useEffect, useState } from "react";
import { FileDropzone } from "@/components/tool/FileDropzone";
import { JobStatus } from "@/components/tool/JobStatus";
import { Results, type ResultItem } from "@/components/tool/Results";
import { Section } from "@/components/ui/Card";
import { Field, Range, Select } from "@/components/ui/Fields";
import { useJob } from "@/hooks/useJob";
import { canvasSupports, drawToCanvas, encodeImage, imageExt, imageFormats, type ImageFormat } from "@/lib/image/codec";
import { processImages } from "@/lib/image/batch";
import { baseName } from "@/lib/format";

export default function ImageConverter() {
  const [files, setFiles] = useState<File[]>([]);
  const [fmt, setFmt] = useState<ImageFormat>("webp");
  const [quality, setQuality] = useState(90);
  const job = useJob<ResultItem[]>();
  const lossy = imageFormats.find((f) => f.value === fmt)?.lossy;
  // AVIF só é gerado se o navegador codificar nativamente (o FFmpeg.wasm não tem AV1)
  const [avifOk, setAvifOk] = useState<boolean | null>(null);
  useEffect(() => { canvasSupports("image/avif").then(setAvifOk); }, []);
  const formatOptions = imageFormats.map((f) => f.value === "avif" && avifOk === false ? { ...f, label: "AVIF (indisponível neste navegador)" } : f);

  const run = () => job.run(({ onProgress, setStage }) => processImages(files, async (d, f) => {
    const c = drawToCanvas(d);
    const blob = await encodeImage(c, fmt, quality, d);
    return { name: `${baseName(f.name)}.${imageExt(fmt)}`, blob, note: `${d.width}×${d.height}` };
  }, onProgress, setStage));

  return (
    <>
      <Section title="1. Imagens">
        <FileDropzone kind="image" multiple files={files} onFiles={(f) => { setFiles(f); job.reset(); }} disabled={job.running} label="Arraste uma ou várias imagens" />
      </Section>
      <Section title="2. Formato">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Converter para" htmlFor="if"><Select id="if" value={fmt} onChange={setFmt} options={formatOptions} disabled={job.running} /></Field>
          {lossy && <Field label="Qualidade" htmlFor="iq"><Range id="iq" value={quality} onChange={setQuality} min={10} max={100} format={(v) => `${v}%`} disabled={job.running} /></Field>}
        </div>
        <p className="mt-3 text-xs text-muted">
          {fmt === "jpg" && "JPG não suporta transparência: áreas transparentes ficam brancas."}
          {fmt === "ico" && "O ICO é gerado com 16, 32, 48, 64, 128 e 256 px (ideal para favicon e ícones do Windows)."}
          {fmt === "avif" && (avifOk === false
            ? "Este navegador não codifica AVIF e o motor local não inclui codificador AV1. Escolha WebP, que tem compressão parecida."
            : "AVIF oferece arquivos muito menores. Ele é gerado pelo próprio navegador.")}
          {(fmt === "gif" || fmt === "tiff") && "Gerado com FFmpeg.wasm no navegador."}
        </p>
      </Section>
      <JobStatus job={job} onRun={run} runLabel={files.length > 1 ? `Converter ${files.length} imagens` : "Converter"} disabled={!files.length || (fmt === "avif" && avifOk === false)} />
      {job.result && <Results items={job.result} originalSize={files.reduce((s, f) => s + f.size, 0)} zipName="imagens_convertidas.zip" />}
    </>
  );
}
