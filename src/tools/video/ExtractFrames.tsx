"use client";
import { useEffect, useRef, useState } from "react";
import { MediaInput, mediaReady } from "@/components/tool/MediaInput";
import { JobStatus } from "@/components/tool/JobStatus";
import { Results } from "@/components/tool/Results";
import { Section } from "@/components/ui/Card";
import { Field, NumberInput, Range, Segmented, TimeInput } from "@/components/ui/Fields";
import { Button } from "@/components/ui/Button";
import { useJob } from "@/hooks/useJob";
import { useMediaFile } from "@/hooks/useMediaFile";
import { engine, type OutputFile } from "@/lib/engine/engine";
import { ts } from "@/lib/engine/presets";
import { baseName, formatTimecode } from "@/lib/format";
import { limits } from "@/config/limits";
import { decodeImage, drawToCanvas, encodeImage } from "@/lib/image/codec";

type Mode = "single" | "interval" | "count" | "all";

export default function ExtractFrames() {
  const m = useMediaFile();
  const job = useJob<OutputFile[]>();
  const [mode, setMode] = useState<Mode>("single");
  const [at, setAt] = useState(0);
  const [interval, setInterval_] = useState(1);
  const [count, setCount] = useState(10);
  const [rangeStart, setRangeStart] = useState(0);
  const [rangeEnd, setRangeEnd] = useState(2);
  const [fmt, setFmt] = useState<"png" | "jpg">("png");
  const [jpgQ, setJpgQ] = useState(92);
  const videoRef = useRef<HTMLVideoElement>(null);
  const info = m.info;

  useEffect(() => { if (info) { setAt(0); setRangeStart(0); setRangeEnd(Math.min(2, info.duration)); } }, [info]);

  const fps = info?.fps ?? 30;
  const estimated = !info ? 0 : mode === "single" ? 1 : mode === "interval" ? Math.floor(info.duration / Math.max(0.04, interval)) + 1
    : mode === "count" ? count : Math.ceil((rangeEnd - rangeStart) * fps);
  const tooMany = estimated > limits.maxFrames;

  const run = () => job.run(async ({ onProgress, onLoad }) => {
    if (!m.file || !info) return [];
    const base = baseName(m.file.name).replace(/%/g, "");
    // O FFmpeg sempre gera PNG; o JPG é codificado depois pelo Canvas do navegador
    // (o codificador mjpeg do núcleo WASM trava).
    const q: string[] = [];
    const pattern = (o: string) => `${o}/${base}_%04d.png`;
    let args: (c: { inputs: string[]; out: string }) => string[];
    let duration = info.duration;
    if (mode === "single") {
      duration = 0;
      args = ({ inputs, out }) => ["-ss", ts(at), "-i", inputs[0], "-frames:v", "1", ...q, `${out}/${base}_${formatTimecode(at).replace(/[:.]/g, "-")}.png`];
    } else if (mode === "interval") {
      args = ({ inputs, out }) => ["-i", inputs[0], "-vf", `fps=1/${interval}`, ...q, "-frames:v", String(limits.maxFrames), pattern(out)];
    } else if (mode === "count") {
      const step = info.duration / count;
      args = ({ inputs, out }) => ["-i", inputs[0], "-vf", `fps=1/${step.toFixed(4)}`, ...q, "-frames:v", String(count), pattern(out)];
    } else {
      duration = rangeEnd - rangeStart;
      args = ({ inputs, out }) => ["-ss", ts(rangeStart), "-t", ts(rangeEnd - rangeStart), "-i", inputs[0], "-fps_mode", "passthrough", ...q, "-frames:v", String(limits.maxFrames), pattern(out)];
    }
    const { files } = await engine.run({ label: "Extraindo frames", inputs: [{ data: m.file, name: m.file.name }], duration, args }, { onProgress: (p) => onProgress(fmt === "jpg" ? p * 0.8 : p), onLoad });
    if (fmt === "png") return files;
    const out: OutputFile[] = [];
    for (let i = 0; i < files.length; i++) {
      const d = await decodeImage(files[i].blob, files[i].name);
      const blob = await encodeImage(drawToCanvas(d), "jpg", jpgQ);
      if ("close" in d.bitmap) d.bitmap.close();
      out.push({ name: files[i].name.replace(/\.png$/, ".jpg"), blob });
      onProgress(0.8 + 0.2 * ((i + 1) / files.length));
    }
    return out;
  });

  return (
    <>
      <MediaInput m={m} kind="video" disabled={job.running} onChange={job.reset} requireVideo />
      <Section title="2. Quais frames">
        <div className="space-y-5">
          <Segmented value={mode} onChange={setMode} disabled={job.running}
            options={[{ value: "single", label: "Um instante" }, { value: "interval", label: "A cada X segundos" }, { value: "count", label: "N frames distribuídos" }, { value: "all", label: "Todos de um trecho" }]} />
          {mode === "single" && info && (
            <div className="space-y-3">
              {m.url && <video ref={videoRef} src={m.url} controls className="max-h-80 w-full rounded-lg bg-black" onSeeked={(e) => setAt(e.currentTarget.currentTime)} />}
              <div className="flex flex-wrap items-end gap-3">
                <Field label="Instante" htmlFor="at"><TimeInput id="at" value={at} max={info.duration} onChange={(v) => { setAt(v); if (videoRef.current) videoRef.current.currentTime = v; }} disabled={job.running} /></Field>
                <Button variant="secondary" onClick={() => setAt(videoRef.current?.currentTime ?? 0)}>Usar posição do player</Button>
              </div>
            </div>
          )}
          {mode === "interval" && <Field label="Intervalo" htmlFor="iv"><NumberInput id="iv" value={interval} onChange={setInterval_} min={0.1} step={0.5} suffix="segundos" disabled={job.running} /></Field>}
          {mode === "count" && <Field label="Quantidade" htmlFor="ct"><NumberInput id="ct" value={count} onChange={setCount} min={2} max={limits.maxFrames} disabled={job.running} /></Field>}
          {mode === "all" && info && (
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="Início" htmlFor="rs"><TimeInput id="rs" value={rangeStart} max={info.duration} onChange={setRangeStart} disabled={job.running} /></Field>
              <Field label="Fim" htmlFor="re"><TimeInput id="re" value={rangeEnd} max={info.duration} onChange={setRangeEnd} disabled={job.running} /></Field>
            </div>
          )}
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Formato"><Segmented value={fmt} onChange={setFmt} disabled={job.running} options={[{ value: "png", label: "PNG (sem perdas)" }, { value: "jpg", label: "JPG (menor)" }]} /></Field>
            {fmt === "jpg" && <Field label="Qualidade JPG" htmlFor="jq"><Range id="jq" value={jpgQ} onChange={setJpgQ} min={40} max={100} disabled={job.running} format={(v) => `${v}%`} /></Field>}
          </div>
          {info && <p className={`text-sm ${tooMany ? "text-danger" : "text-muted"}`}>Serão extraídos cerca de {estimated} frame(s){tooMany ? ` — o limite é ${limits.maxFrames}; somente os primeiros serão gerados.` : "."}</p>}
        </div>
      </Section>
      <JobStatus job={job} onRun={run} runLabel="Extrair frames" disabled={!mediaReady(m, { video: true })} />
      {job.result && <Results items={job.result} zipName={`${m.file ? baseName(m.file.name) : "frames"}_frames.zip`} />}
    </>
  );
}
