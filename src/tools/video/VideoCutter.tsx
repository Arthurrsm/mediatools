"use client";
import { useEffect, useState } from "react";
import { MediaInput, mediaReady } from "@/components/tool/MediaInput";
import { JobStatus } from "@/components/tool/JobStatus";
import { Results } from "@/components/tool/Results";
import { TrimEditor } from "@/components/tool/TrimEditor";
import { PreviewNote } from "@/components/tool/NotPlayable";
import { Section } from "@/components/ui/Card";
import { Field, Segmented, Select } from "@/components/ui/Fields";
import { useJob } from "@/hooks/useJob";
import { useMediaFile } from "@/hooks/useMediaFile";
import { useVideoThumbs } from "@/hooks/useVideoThumbs";
import { engine, type OutputFile } from "@/lib/engine/engine";
import { audioEncodeArgsForVideo, containerFlags, ts, videoEncodeArgs, type VideoFormat } from "@/lib/engine/presets";
import { baseName, extOf, formatTimecode } from "@/lib/format";

export default function VideoCutter() {
  const m = useMediaFile();
  const job = useJob<OutputFile[]>();
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(0);
  const [precise, setPrecise] = useState<"fast" | "precise">("precise");
  const [format, setFormat] = useState<"same" | VideoFormat>("same");
  const info = m.info;
  const thumbs = useVideoThumbs(m.url, info?.duration ?? 0);

  useEffect(() => { if (info) { setStart(0); setEnd(info.duration); } }, [info]);

  const run = () => job.run(async ({ onProgress, onLoad }) => {
    if (!m.file || !info) return [];
    const srcExt = extOf(m.file.name) || "mp4";
    const ext = format === "same" ? srcExt : format;
    const outName = `${baseName(m.file.name)}_${formatTimecode(start, false).replace(/:/g, "-")}.${ext}`;
    const fmt = (format === "same" ? (["webm", "mkv", "mov", "avi"].includes(srcExt) ? srcExt : "mp4") : format) as VideoFormat;
    const len = end - start;
    const copy = precise === "fast" && format === "same";
    const { files } = await engine.run({
      label: copy ? "Cortando (sem recodificar)" : "Cortando com precisão",
      inputs: [{ data: m.file, name: m.file.name }],
      duration: len,
      outputs: [outName],
      args: ({ inputs, out }) => copy
        ? ["-ss", ts(start), "-i", inputs[0], "-t", ts(len), "-map", "0:v?", "-map", "0:a?", "-c", "copy", "-avoid_negative_ts", "make_zero", ...containerFlags(ext), `${out}/${outName}`]
        : ["-ss", ts(start), "-i", inputs[0], "-t", ts(len), "-map", "0:v:0?", "-map", "0:a:0?", ...videoEncodeArgs(fmt, "high"), ...audioEncodeArgsForVideo(fmt, 192), ...containerFlags(ext), `${out}/${outName}`],
    }, { onProgress, onLoad });
    return files;
  });

  return (
    <>
      <MediaInput m={m} kind="video" disabled={job.running} onChange={job.reset} />
      {info && (
        <Section title="2. Selecione o trecho">
          <TrimEditor src={m.url} kind="video" duration={info.duration} start={start} end={end} thumbs={thumbs}
            onChange={(s, e) => { setStart(s); setEnd(e); }} disabled={job.running} />
          <div className="mt-2"><PreviewNote /></div>
        </Section>
      )}
      <Section title="3. Exportação">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Modo de corte" hint={precise === "fast" ? "Instantâneo e sem perda, mas o início pode ajustar para o quadro-chave mais próximo (até alguns segundos antes)." : "Corte exato no quadro escolhido; recodifica o trecho (mais lento)."}>
            <Segmented value={precise} onChange={setPrecise} disabled={job.running}
              options={[{ value: "precise", label: "Preciso" }, { value: "fast", label: "Rápido (sem perda)" }]} />
          </Field>
          <Field label="Formato" htmlFor="fmt">
            <Select id="fmt" value={format} onChange={setFormat} disabled={job.running || precise === "fast"}
              options={[{ value: "same", label: "Mesmo do original" }, { value: "mp4", label: "MP4" }, { value: "webm", label: "WebM" }, { value: "mkv", label: "MKV" }, { value: "mov", label: "MOV" }]} />
          </Field>
        </div>
      </Section>
      <JobStatus job={job} onRun={run} runLabel="Cortar vídeo" disabled={!mediaReady(m) || end - start < 0.1} />
      {job.result && <Results items={job.result} />}
    </>
  );
}
