"use client";
import { useState } from "react";
import { MediaInput, mediaReady } from "@/components/tool/MediaInput";
import { JobStatus } from "@/components/tool/JobStatus";
import { Results } from "@/components/tool/Results";
import { Section } from "@/components/ui/Card";
import { Field, Range, Segmented } from "@/components/ui/Fields";
import { useJob } from "@/hooks/useJob";
import { useMediaFile } from "@/hooks/useMediaFile";
import { engine, type OutputFile } from "@/lib/engine/engine";
import { audioEncodeArgsForVideo, containerFlags, videoEncodeArgs } from "@/lib/engine/presets";
import { baseName, formatDuration } from "@/lib/format";

type AudioMode = "pitch" | "chipmunk" | "remove";

/** Encadeia atempo (cada estágio aceita 0.5–2.0) para qualquer fator. */
export function atempoChain(f: number): string {
  const parts: string[] = [];
  let r = f;
  while (r > 2) { parts.push("atempo=2.0"); r /= 2; }
  while (r < 0.5) { parts.push("atempo=0.5"); r /= 0.5; }
  parts.push(`atempo=${r.toFixed(4)}`);
  return parts.join(",");
}

export default function VideoSpeed() {
  const m = useMediaFile();
  const job = useJob<OutputFile[]>();
  const [factor, setFactor] = useState(2);
  const [audio, setAudio] = useState<AudioMode>("pitch");
  const info = m.info;

  const run = () => job.run(async ({ onProgress, onLoad }) => {
    if (!m.file || !info) return [];
    const f = factor;
    const outName = `${baseName(m.file.name)}_${String(f).replace(".", ",")}x.mp4`;
    const hasA = info.hasAudio && audio !== "remove";
    const sr = info.sampleRate || 44100;
    const af = audio === "pitch" ? atempoChain(f) : `asetrate=${Math.round(sr * f)},aresample=${sr}`;
    const { files } = await engine.run({
      label: "Alterando velocidade",
      inputs: [{ data: m.file, name: m.file.name }],
      duration: info.duration / f,
      outputs: [outName],
      args: ({ inputs, out }) => [
        "-i", inputs[0], "-map", "0:v:0", ...(hasA ? ["-map", "0:a:0"] : []),
        "-filter:v", `setpts=PTS/${f}`,
        ...(hasA ? ["-filter:a", af, ...audioEncodeArgsForVideo("mp4", 192)] : ["-an"]),
        ...videoEncodeArgs("mp4", "high"), ...containerFlags("mp4"), `${out}/${outName}`,
      ],
    }, { onProgress, onLoad });
    return files;
  });

  return (
    <>
      <MediaInput m={m} kind="video" disabled={job.running} onChange={job.reset} requireVideo />
      <Section title="2. Velocidade">
        <div className="space-y-5">
          <Segmented value={String(factor)} onChange={(v) => setFactor(Number(v))} disabled={job.running} ariaLabel="Presets"
            options={["0.25", "0.5", "0.75", "1.25", "1.5", "2", "3", "4"].map((v) => ({ value: v, label: `${v.replace(".", ",")}x` }))} />
          <Field label="Fator personalizado" info={"Multiplicador da velocidade: 2 = duas vezes mais rápido (metade da duração), 0,5 = câmera lenta (o dobro da duração)."} htmlFor="fac"><Range id="fac" value={factor} onChange={setFactor} min={0.25} max={4} step={0.05} disabled={job.running} format={(v) => `${v.toFixed(2).replace(".", ",")}x`} /></Field>
          <Field label="Áudio" hint={audio === "pitch" ? "Ajusta o ritmo do áudio sem mudar o tom da voz." : audio === "chipmunk" ? "O tom acompanha a velocidade (mais agudo ao acelerar, mais grave ao desacelerar)." : "O vídeo final ficará sem som."}>
            <Segmented value={audio} onChange={setAudio} disabled={job.running || !info?.hasAudio}
              options={[{ value: "pitch", label: "Ajustar mantendo o tom" }, { value: "chipmunk", label: "Alterar o tom junto" }, { value: "remove", label: "Remover áudio" }]} />
          </Field>
          {info && <p className="text-sm text-muted">Duração: {formatDuration(info.duration)} → {formatDuration(info.duration / factor)}</p>}
        </div>
      </Section>
      <JobStatus job={job} onRun={run} runLabel="Aplicar velocidade" disabled={!mediaReady(m, { video: true }) || factor === 1} />
      {job.result && <Results items={job.result} />}
    </>
  );
}
