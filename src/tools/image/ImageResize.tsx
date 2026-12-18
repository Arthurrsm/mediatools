"use client";
import { useEffect, useState } from "react";
import { FileDropzone } from "@/components/tool/FileDropzone";
import { JobStatus } from "@/components/tool/JobStatus";
import { Results, type ResultItem } from "@/components/tool/Results";
import { Section } from "@/components/ui/Card";
import { Field, NumberInput, Range, Segmented, Select, Checkbox } from "@/components/ui/Fields";
import { useJob } from "@/hooks/useJob";
import { decodeImage, encodeImage, imageExt, resizeHQ, type ImageFormat } from "@/lib/image/codec";
import { processImages } from "@/lib/image/batch";
import { baseName, extOf } from "@/lib/format";

type Mode = "px" | "percent";
type Fit = "stretch" | "contain" | "cover";

export default function ImageResize() {
  const [files, setFiles] = useState<File[]>([]);
  const [mode, setMode] = useState<Mode>("px");
  const [w, setW] = useState(1280);
  const [h, setH] = useState(720);
  const [pct, setPct] = useState(50);
  const [lock, setLock] = useState(true);
  const [fit, setFit] = useState<Fit>("contain");
  const [bg, setBg] = useState("#ffffff");
  const [fmt, setFmt] = useState<"same" | ImageFormat>("same");
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);
  const job = useJob<ResultItem[]>();

  useEffect(() => {
    setDims(null);
    if (!files[0]) return;
    decodeImage(files[0], files[0].name).then((d) => { setDims({ w: d.width, h: d.height }); setW(d.width); setH(d.height); }).catch(() => undefined);
  }, [files]);

  const ratio = dims ? dims.w / dims.h : 16 / 9;
  const changeW = (v: number) => { setW(v); if (lock && v) setH(Math.round(v / ratio)); };
  const changeH = (v: number) => { setH(v); if (lock && v) setW(Math.round(v * ratio)); };

  const run = () => job.run(({ onProgress, setStage }) => processImages(files, async (d, f) => {
    let tw: number, th: number;
    if (mode === "percent") { tw = Math.round((d.width * pct) / 100); th = Math.round((d.height * pct) / 100); }
    else if (lock) { const s = Math.min(w / d.width, h / d.height); tw = Math.round(d.width * s); th = Math.round(d.height * s); if (files.length === 1) { tw = w; th = h; } }
    else { tw = w; th = h; }
    tw = Math.max(1, tw); th = Math.max(1, th);
    let canvas: HTMLCanvasElement;
    if (mode === "px" && !lock && fit !== "stretch") {
      const s = fit === "contain" ? Math.min(tw / d.width, th / d.height) : Math.max(tw / d.width, th / d.height);
      const inner = resizeHQ(d, d.width * s, d.height * s);
      canvas = document.createElement("canvas");
      canvas.width = tw; canvas.height = th;
      const ctx = canvas.getContext("2d")!;
      if (fit === "contain" && bg !== "transparent") { ctx.fillStyle = bg; ctx.fillRect(0, 0, tw, th); }
      ctx.drawImage(inner, (tw - inner.width) / 2, (th - inner.height) / 2);
    } else canvas = resizeHQ(d, tw, th);
    const srcExt = extOf(f.name);
    const outFmt: ImageFormat = fmt === "same" ? ((["png", "jpg", "webp", "avif", "bmp", "gif", "tiff", "ico"].includes(srcExt) ? srcExt : srcExt === "jpeg" ? "jpg" : "png") as ImageFormat) : fmt;
    const blob = await encodeImage(canvas, outFmt, 92);
    return { name: `${baseName(f.name)}_${canvas.width}x${canvas.height}.${imageExt(outFmt)}`, blob, note: `${d.width}×${d.height} → ${canvas.width}×${canvas.height}` };
  }, onProgress, setStage));

  return (
    <>
      <Section title="1. Imagens">
        <FileDropzone kind="image" multiple files={files} onFiles={(f) => { setFiles(f); job.reset(); }} disabled={job.running} label="Arraste uma ou várias imagens" />
        {dims && <p className="mt-2 text-xs text-muted">Primeira imagem: {dims.w}×{dims.h}px</p>}
      </Section>
      <Section title="2. Novas dimensões">
        <div className="space-y-5">
          <Segmented value={mode} onChange={setMode} disabled={job.running} options={[{ value: "px", label: "Pixels" }, { value: "percent", label: "Porcentagem" }]} />
          {mode === "percent" ? (
            <Field label="Escala" info={"Porcentagem do tamanho original: 50% = metade, 200% = o dobro."} htmlFor="pc"><Range id="pc" value={pct} onChange={setPct} min={1} max={400} format={(v) => `${v}%`} disabled={job.running} /></Field>
          ) : (
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="Largura" htmlFor="rw"><NumberInput id="rw" value={w} onChange={changeW} min={1} max={16000} suffix="px" disabled={job.running} /></Field>
              <Field label="Altura" htmlFor="rh"><NumberInput id="rh" value={h} onChange={changeH} min={1} max={16000} suffix="px" disabled={job.running} /></Field>
              <div className="sm:col-span-2"><Checkbox checked={lock} onChange={setLock} label={files.length > 1 ? "Preservar proporção (cada imagem cabe dentro da largura × altura)" : "Preservar proporção"} disabled={job.running} /></div>
              {!lock && (
                <Field label="Encaixe" info={"O que fazer quando a nova proporção é diferente da original: Esticar distorce a imagem; Caber mostra a imagem inteira com fundo nas sobras; Preencher ocupa tudo e corta o que passar."}>
                  <Segmented value={fit} onChange={setFit} disabled={job.running} options={[{ value: "stretch", label: "Esticar" }, { value: "contain", label: "Caber (com fundo)" }, { value: "cover", label: "Preencher (cortar)" }]} />
                </Field>
              )}
              {!lock && fit === "contain" && (
                <Field label="Fundo" htmlFor="rbg">
                  <div className="flex items-center gap-3">
                    <input id="rbg" type="color" value={bg === "transparent" ? "#ffffff" : bg} onChange={(e) => setBg(e.target.value)} className="h-9 w-14 rounded border border-border" />
                    <Checkbox checked={bg === "transparent"} onChange={(v) => setBg(v ? "transparent" : "#ffffff")} label="Transparente" />
                  </div>
                </Field>
              )}
            </div>
          )}
          <Field label="Formato de saída" htmlFor="rf">
            <Select id="rf" value={fmt} onChange={setFmt} disabled={job.running}
              options={[{ value: "same", label: "Mesmo do original" }, { value: "png", label: "PNG" }, { value: "jpg", label: "JPG" }, { value: "webp", label: "WebP" }]} />
          </Field>
        </div>
      </Section>
      <JobStatus job={job} onRun={run} runLabel="Redimensionar" disabled={!files.length || (mode === "px" && (!(w > 0) || !(h > 0)))} />
      {job.result && <Results items={job.result} zipName="imagens_redimensionadas.zip" />}
    </>
  );
}
