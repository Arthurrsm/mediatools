"use client";
import { useState } from "react";
import { FileDropzone } from "@/components/tool/FileDropzone";
import { JobStatus } from "@/components/tool/JobStatus";
import { Results, type ResultItem } from "@/components/tool/Results";
import { CompareSlider } from "@/components/tool/CompareSlider";
import { Section } from "@/components/ui/Card";
import { Field, Range, Select, Checkbox } from "@/components/ui/Fields";
import { useJob } from "@/hooks/useJob";
import { useObjectUrl } from "@/hooks/useObjectUrl";
import { encodeImage, resizeHQ, drawToCanvas, imageExt, type ImageFormat } from "@/lib/image/codec";
import { processImages } from "@/lib/image/batch";
import { baseName, extOf, formatBytes, percentChange } from "@/lib/format";

type Out = "same" | "jpg" | "webp" | "avif";

export default function ImageCompressor() {
  const [files, setFiles] = useState<File[]>([]);
  const [quality, setQuality] = useState(75);
  const [out, setOut] = useState<Out>("same");
  const [maxDim, setMaxDim] = useState(0);
  const [keepIfBigger, setKeepIfBigger] = useState(true);
  const job = useJob<ResultItem[]>();
  const firstUrl = useObjectUrl(files[0]);
  const resultUrl = useObjectUrl(job.result?.[0]?.blob);

  const run = () => job.run(({ onProgress, setStage }) => processImages(files, async (d, f) => {
    const srcExt = extOf(f.name);
    let fmt: ImageFormat = out === "same" ? (srcExt === "png" ? "png" : srcExt === "webp" ? "webp" : srcExt === "avif" ? "avif" : "jpg") : out;
    // PNG não tem "qualidade": comprime convertendo para WebP se o usuário escolheu "mesmo formato" e qualidade < 100
    let note = "";
    if (fmt === "png" && quality < 100) { fmt = "webp"; note = "PNG convertido para WebP (sem perda de transparência)"; }
    const scale = maxDim && Math.max(d.width, d.height) > maxDim ? maxDim / Math.max(d.width, d.height) : 1;
    const c = scale < 1 ? resizeHQ(d, d.width * scale, d.height * scale) : drawToCanvas(d);
    let blob = await encodeImage(c, fmt, quality, d);
    let name = `${baseName(f.name)}_comprimida.${imageExt(fmt)}`;
    if (keepIfBigger && blob.size >= f.size && scale === 1) { blob = f; name = f.name; note = "o original já era menor; mantido"; }
    return { name, blob, note: note || `${percentChange(f.size, blob.size)} (${formatBytes(f.size)} → ${formatBytes(blob.size)})` };
  }, onProgress, setStage));

  return (
    <>
      <Section title="1. Imagens">
        <FileDropzone kind="image" multiple files={files} onFiles={(f) => { setFiles(f); job.reset(); }} disabled={job.running} label="Arraste uma ou várias imagens" />
      </Section>
      <Section title="2. Compressão">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Qualidade" htmlFor="cq" hint="70–80% costuma reduzir bastante sem diferença visível."><Range id="cq" value={quality} onChange={setQuality} min={5} max={100} format={(v) => `${v}%`} disabled={job.running} /></Field>
          <Field label="Formato" htmlFor="co">
            <Select id="co" value={out} onChange={setOut} disabled={job.running}
              options={[{ value: "same", label: "Manter (PNG vira WebP)" }, { value: "jpg", label: "JPG" }, { value: "webp", label: "WebP (recomendado)" }, { value: "avif", label: "AVIF (menor, mais lento)" }]} />
          </Field>
          <Field label="Reduzir dimensões" htmlFor="cd">
            <Select id="cd" value={maxDim} onChange={setMaxDim} disabled={job.running}
              options={[{ value: 0, label: "Manter dimensões" }, ...[3840, 2560, 1920, 1600, 1280, 1024, 800].map((v) => ({ value: v, label: `Lado maior até ${v}px` }))]} />
          </Field>
          <div className="flex items-end"><Checkbox checked={keepIfBigger} onChange={setKeepIfBigger} label="Manter o original se o resultado ficar maior" disabled={job.running} /></div>
        </div>
      </Section>
      <JobStatus job={job} onRun={run} runLabel="Comprimir" disabled={!files.length} />
      {job.result && firstUrl && resultUrl && (
        <Section title={`Comparação: ${files[0].name}`}><CompareSlider before={firstUrl} after={resultUrl} /></Section>
      )}
      {job.result && <Results items={job.result} originalSize={files.reduce((s, f) => s + f.size, 0)} zipName="imagens_comprimidas.zip" preview={false} />}
    </>
  );
}
