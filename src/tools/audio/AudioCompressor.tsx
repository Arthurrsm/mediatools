"use client";
import { useState } from "react";
import { MediaInput, mediaReady } from "@/components/tool/MediaInput";
import { JobStatus } from "@/components/tool/JobStatus";
import { Results } from "@/components/tool/Results";
import { Section } from "@/components/ui/Card";
import { Field, Segmented, Select, Checkbox } from "@/components/ui/Fields";
import { useJob } from "@/hooks/useJob";
import { useMediaFile } from "@/hooks/useMediaFile";
import { engine, type OutputFile } from "@/lib/engine/engine";
import { audioEncodeArgs, audioExt, containerFlags, type AudioFormat } from "@/lib/engine/presets";
import { baseName, formatBytes } from "@/lib/format";

type Q = "high" | "medium" | "low" | "min";
const kbps: Record<Q, number> = { high: 160, medium: 112, low: 64, min: 32 };

export default function AudioCompressor() {
  const m = useMediaFile();
  const job = useJob<OutputFile[]>();
  const [q, setQ] = useState<Q>("medium");
  const [format, setFormat] = useState<AudioFormat>("mp3");
  const [mono, setMono] = useState(false);
  const info = m.info;
  const br = format === "opus" ? Math.round(kbps[q] * 0.75) : kbps[q];
  const estimate = info ? (br * 1000 * info.duration) / 8 : 0;

  const run = () => job.run(async ({ onProgress, onLoad }) => {
    if (!m.file || !info) return [];
    const outName = `${baseName(m.file.name)}_comprimido.${audioExt[format]}`;
    const sr = q === "min" || q === "low" ? (format === "opus" ? 24000 : 22050) : undefined;
    const { files } = await engine.run({
      label: "Comprimindo áudio",
      inputs: [{ data: m.file, name: m.file.name }],
      duration: info.duration,
      outputs: [outName],
      args: ({ inputs, out }) => ["-i", inputs[0], "-vn", "-map", "0:a:0", ...(mono || q === "min" ? ["-ac", "1"] : []), ...audioEncodeArgs(format, br, sr), ...containerFlags(format), `${out}/${outName}`],
    }, { onProgress, onLoad });
    return files;
  });

  return (
    <>
      <MediaInput m={m} kind="media" disabled={job.running} onChange={job.reset} requireAudio />
      <Section title="2. Compressão">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Qualidade" hint="Média é ótima para voz e música casual; baixa/mínima são indicadas para voz (podcasts, aulas).">
            <Segmented value={q} onChange={setQ} disabled={job.running}
              options={[{ value: "high", label: "Alta" }, { value: "medium", label: "Média" }, { value: "low", label: "Baixa" }, { value: "min", label: "Mínima" }]} />
          </Field>
          <Field label="Formato" htmlFor="cf">
            <Select id="cf" value={format} onChange={setFormat} disabled={job.running}
              options={[{ value: "mp3", label: "MP3 (compatível com tudo)" }, { value: "m4a", label: "M4A/AAC (melhor que MP3 no mesmo tamanho)" }, { value: "opus", label: "Opus (o mais eficiente)" }, { value: "ogg", label: "OGG Vorbis" }]} />
          </Field>
          <Checkbox checked={mono} onChange={setMono} label="Converter para mono (reduz ~metade para voz)" disabled={job.running || q === "min"} />
        </div>
        {info && <p className="mt-4 text-sm text-muted">Bitrate alvo: {br} kb/s · tamanho estimado: {formatBytes(estimate)} (original: {formatBytes(m.file!.size)})</p>}
      </Section>
      <JobStatus job={job} onRun={run} runLabel="Comprimir áudio" disabled={!mediaReady(m, { audio: true })} />
      {job.result && <Results items={job.result} originalSize={m.file?.size} />}
    </>
  );
}
