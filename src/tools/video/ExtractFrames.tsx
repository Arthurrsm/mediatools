"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { MediaInput, mediaReady } from "@/components/tool/MediaInput";
import { JobStatus } from "@/components/tool/JobStatus";
import { Results, type ResultItem } from "@/components/tool/Results";
import { Section } from "@/components/ui/Card";
import { Field, NumberInput, Range, Segmented, TimeInput } from "@/components/ui/Fields";
import { Button } from "@/components/ui/Button";
import { useJob } from "@/hooks/useJob";
import { useMediaFile } from "@/hooks/useMediaFile";
import { engine } from "@/lib/engine/engine";
import { ts } from "@/lib/engine/presets";
import { baseName, formatTimecode } from "@/lib/format";
import { limits } from "@/config/limits";
import { decodeImage, drawToCanvas, encodeImage } from "@/lib/image/codec";
import { setPendingImage } from "@/lib/image/handoff";

type Mode = "single" | "interval" | "count" | "all";
type Fmt = "png" | "jpg" | "webp";

export default function ExtractFrames() {
  const m = useMediaFile();
  const job = useJob<ResultItem[]>();
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("single");
  const [at, setAt] = useState(0);
  const [interval, setInterval_] = useState(1);
  const [count, setCount] = useState(10);
  const [rangeStart, setRangeStart] = useState(0);
  const [rangeEnd, setRangeEnd] = useState(2);
  const [fmt, setFmt] = useState<Fmt>("png");
  const [quality, setQuality] = useState(92);
  const videoRef = useRef<HTMLVideoElement>(null);
  const info = m.info;

  useEffect(() => { if (info) { setAt(0); setRangeStart(0); setRangeEnd(info.duration); } }, [info]);

  const fps = info?.fps ?? 30;
  const len = Math.max(0, rangeEnd - rangeStart);
  const estimated = !info ? 0 : mode === "single" ? 1
    // o último frame do vídeo fica 1 quadro antes do fim: um instante exatamente no fim não existe
    : mode === "interval" ? Math.floor((Math.min(rangeEnd, info.duration - 1 / fps) - rangeStart) / Math.max(0.04, interval) + 1e-9) + 1
    : mode === "count" ? count : Math.ceil(len * fps);
  const tooMany = estimated > limits.maxFrames;
  const rangeBad = mode !== "single" && !(len > 0);
  const playerTime = () => videoRef.current?.currentTime ?? 0;

  const run = () => job.run(async ({ onProgress, onLoad }) => {
    if (!m.file || !info) return [];
    const base = baseName(m.file.name).replace(/%/g, "");
    const pattern = (o: string) => `${o}/${base}_%04d.png`;
    // O FFmpeg sempre gera PNG; JPG e WebP são codificados depois pelo Canvas do navegador
    // (o codificador mjpeg do núcleo WASM trava).
    let args: (c: { inputs: string[]; out: string }) => string[];
    let duration = len;
    let label: (i: number) => string;
    if (mode === "single") {
      duration = 0;
      label = () => formatTimecode(at);
      args = ({ inputs, out }) => ["-ss", ts(at), "-i", inputs[0], "-frames:v", "1", `${out}/${base}_${formatTimecode(at).replace(/[:.]/g, "-")}.png`];
    } else if (mode === "all") {
      label = (i) => `#${i + 1} · ${formatTimecode(rangeStart + i / fps)}`;
      args = ({ inputs, out }) => ["-ss", ts(rangeStart), "-t", ts(len), "-i", inputs[0], "-fps_mode", "passthrough", "-frames:v", String(limits.maxFrames), pattern(out)];
    } else {
      // Pega o primeiro frame em (ou logo depois de) cada instante: início, início + passo, …
      const step = mode === "interval" ? interval : len / count;
      const max = Math.min(limits.maxFrames, mode === "interval" ? estimated : count);
      label = (i) => `#${i + 1} · ${formatTimecode(rangeStart + i * step)}`;
      const select = `select='isnan(prev_selected_t)+gte(t-prev_selected_t\\,${(step - 0.001).toFixed(4)})'`;
      args = ({ inputs, out }) => ["-ss", ts(rangeStart), "-t", ts(len + 0.5), "-i", inputs[0], "-vf", select, "-fps_mode", "vfr", "-frames:v", String(max), pattern(out)];
    }
    const encodeShare = fmt === "png" ? 1 : 0.8;
    const { files } = await engine.run({ label: "Extraindo frames", inputs: [{ data: m.file, name: m.file.name }], duration, args }, { onProgress: (p) => onProgress(p * encodeShare), onLoad });
    if (fmt === "png") return files.map((f, i) => ({ ...f, note: label(i) }));
    const out: ResultItem[] = [];
    for (let i = 0; i < files.length; i++) {
      const d = await decodeImage(files[i].blob, files[i].name);
      const blob = await encodeImage(drawToCanvas(d), fmt, quality);
      if ("close" in d.bitmap) d.bitmap.close();
      out.push({ name: files[i].name.replace(/\.png$/, `.${fmt}`), blob, note: label(i) });
      onProgress(0.8 + 0.2 * ((i + 1) / files.length));
    }
    return out;
  });

  const edit = (item: ResultItem) => {
    setPendingImage(item.blob, item.name);
    router.push("/image/editor");
  };

  return (
    <>
      <MediaInput m={m} kind="video" disabled={job.running} onChange={job.reset} requireVideo />
      <Section title="2. Quais frames">
        <div className="space-y-5">
          <Segmented value={mode} onChange={setMode} disabled={job.running}
            options={[{ value: "single", label: "Um instante" }, { value: "interval", label: "A cada X segundos" }, { value: "count", label: "N frames distribuídos" }, { value: "all", label: "Todos de um trecho" }]} />
          {info && m.url && <video ref={videoRef} src={m.url} controls className="max-h-80 w-full rounded-lg bg-black" onSeeked={(e) => { if (mode === "single") setAt(e.currentTarget.currentTime); }} />}
          {mode === "single" && info && (
            <div className="flex flex-wrap items-end gap-3">
              <Field label="Instante" htmlFor="at"><TimeInput id="at" value={at} max={info.duration} onChange={(v) => { setAt(v); if (videoRef.current) videoRef.current.currentTime = v; }} disabled={job.running} /></Field>
              <Button variant="secondary" onClick={() => setAt(playerTime())}>Usar posição do player</Button>
            </div>
          )}
          {mode !== "single" && info && (
            <div className="grid gap-5 sm:grid-cols-2">
              <div className="flex items-end gap-2">
                <div className="flex-1"><Field label="Início" htmlFor="rs"><TimeInput id="rs" value={rangeStart} max={info.duration} onChange={setRangeStart} disabled={job.running} /></Field></div>
                <Button variant="secondary" onClick={() => setRangeStart(playerTime())} disabled={job.running} title="Usar posição do player">Marcar</Button>
              </div>
              <div className="flex items-end gap-2">
                <div className="flex-1"><Field label="Fim" htmlFor="re"><TimeInput id="re" value={rangeEnd} max={info.duration} onChange={setRangeEnd} disabled={job.running} /></Field></div>
                <Button variant="secondary" onClick={() => setRangeEnd(playerTime())} disabled={job.running} title="Usar posição do player">Marcar</Button>
              </div>
            </div>
          )}
          {mode === "interval" && <Field label="Intervalo" htmlFor="iv"><NumberInput id="iv" value={interval} onChange={setInterval_} min={0.1} step={0.5} suffix="segundos" disabled={job.running} /></Field>}
          {mode === "count" && <Field label="Quantidade" htmlFor="ct"><NumberInput id="ct" value={count} onChange={setCount} min={1} max={limits.maxFrames} disabled={job.running} /></Field>}
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Formato"><Segmented value={fmt} onChange={setFmt} disabled={job.running} options={[{ value: "png", label: "PNG (sem perdas)" }, { value: "jpg", label: "JPG" }, { value: "webp", label: "WebP" }]} /></Field>
            {fmt !== "png" && <Field label="Qualidade" htmlFor="jq"><Range id="jq" value={quality} onChange={setQuality} min={40} max={100} disabled={job.running} format={(v) => `${v}%`} /></Field>}
          </div>
          {info && (
            <p className={`text-sm ${tooMany || rangeBad ? "text-danger" : "text-muted"}`}>
              {rangeBad ? "O fim precisa ser depois do início."
                : `Serão extraídos ${mode === "all" ? "cerca de " : ""}${estimated} frame(s)${tooMany ? ` — o limite é ${limits.maxFrames}; somente os primeiros serão gerados.` : "."}`}
            </p>
          )}
        </div>
      </Section>
      <JobStatus job={job} onRun={run} runLabel="Extrair frames" disabled={!mediaReady(m, { video: true }) || rangeBad || (mode === "count" && !(count >= 1)) || (mode === "interval" && !(interval >= 0.04))} />
      {job.result && <Results items={job.result} gallery={job.result.length > 1} onEdit={edit} zipName={`${m.file ? baseName(m.file.name) : "frames"}_frames.zip`} />}
    </>
  );
}
