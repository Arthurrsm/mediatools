"use client";
import { useState } from "react";
import { MediaInput, mediaReady } from "@/components/tool/MediaInput";
import { JobStatus } from "@/components/tool/JobStatus";
import { Results } from "@/components/tool/Results";
import { Section } from "@/components/ui/Card";
import { Field, NumberInput, Segmented } from "@/components/ui/Fields";
import { useJob } from "@/hooks/useJob";
import { useMediaFile } from "@/hooks/useMediaFile";
import { engine, type OutputFile } from "@/lib/engine/engine";
import { audioEncodeArgsForVideo, videoEncodeArgs, type VideoFormat } from "@/lib/engine/presets";
import { baseName, extOf, formatDuration } from "@/lib/format";
import { limits } from "@/config/limits";
import { AppError } from "@/lib/errors";

type Mode = "count" | "duration";

export default function VideoSplit() {
  const m = useMediaFile();
  const job = useJob<OutputFile[]>();
  const [mode, setMode] = useState<Mode>("count");
  const [count, setCount] = useState(3);
  const [partSec, setPartSec] = useState(60);
  const [precise, setPrecise] = useState<"fast" | "precise">("fast");
  const info = m.info;

  const segLen = info ? (mode === "count" ? info.duration / Math.max(1, count) : Math.max(1, partSec)) : 0;
  const parts = info ? Math.ceil(info.duration / Math.max(0.5, segLen) - 1e-6) : 0;
  const tooMany = parts > limits.maxSplitParts;

  const run = () => job.run(async ({ onProgress, onLoad }) => {
    if (!m.file || !info) return [];
    if (tooMany) throw new AppError(`Máximo de ${limits.maxSplitParts} partes.`);
    const srcExt = extOf(m.file.name) || "mp4";
    const ext = precise === "fast" ? srcExt : (srcExt === "webm" ? "webm" : "mp4");
    const fmt = (ext === "webm" ? "webm" : "mp4") as VideoFormat;
    const base = baseName(m.file.name).replace(/%/g, "");
    const { files } = await engine.run({
      label: "Dividindo vídeo",
      inputs: [{ data: m.file, name: m.file.name }],
      duration: info.duration,
      args: ({ inputs, out }) => [
        "-i", inputs[0], "-map", "0:v:0?", "-map", "0:a:0?",
        ...(precise === "fast"
          ? ["-c", "copy"]
          : [...videoEncodeArgs(fmt, "high"), ...audioEncodeArgsForVideo(fmt, 192), "-force_key_frames", `expr:gte(t,n_forced*${segLen.toFixed(3)})`]),
        "-f", "segment", "-segment_time", segLen.toFixed(3), "-reset_timestamps", "1",
        `${out}/${base}_parte%03d.${ext}`,
      ],
    }, { onProgress, onLoad });
    return files.map((f, i) => ({ ...f, name: f.name.replace(/parte(\d+)/, () => `parte${String(i + 1).padStart(2, "0")}`) }));
  });

  return (
    <>
      <MediaInput m={m} kind="video" disabled={job.running} onChange={job.reset} />
      <Section title="2. Como dividir">
        <div className="space-y-5">
          <Segmented value={mode} onChange={setMode} disabled={job.running}
            options={[{ value: "count", label: "Quantidade de partes iguais" }, { value: "duration", label: "Duração de cada parte" }]} />
          <div className="grid gap-5 sm:grid-cols-2">
            {mode === "count" ? (
              <Field label="Quantidade de partes" htmlFor="cnt">
                <NumberInput id="cnt" value={count} onChange={setCount} min={2} max={limits.maxSplitParts} disabled={job.running} />
              </Field>
            ) : (
              <Field label="Duração de cada parte" htmlFor="dur">
                <NumberInput id="dur" value={partSec} onChange={setPartSec} min={1} step={1} decimal suffix="segundos" disabled={job.running} />
              </Field>
            )}
            <Field label="Precisão" hint={precise === "fast" ? "Sem recodificar (rápido e sem perda); os cortes caem nos quadros-chave mais próximos, então as partes podem variar alguns segundos." : "Recodifica para cortar exatamente nos tempos calculados."}>
              <Segmented value={precise} onChange={setPrecise} disabled={job.running}
                options={[{ value: "fast", label: "Rápido" }, { value: "precise", label: "Exato" }]} />
            </Field>
          </div>
          {info && (
            <p className={`text-sm ${tooMany ? "text-danger" : "text-muted"}`}>
              Resultado previsto: {parts} partes de aproximadamente {formatDuration(segLen)} cada.
            </p>
          )}
        </div>
      </Section>
      <JobStatus job={job} onRun={run} runLabel="Dividir" disabled={!mediaReady(m) || tooMany || !(segLen > 0)} />
      {job.result && <Results items={job.result} zipName={`${m.file ? baseName(m.file.name) : "video"}_partes.zip`} />}
    </>
  );
}
