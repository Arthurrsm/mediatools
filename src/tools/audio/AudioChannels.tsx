"use client";
import { useState } from "react";
import { MediaInput, mediaReady } from "@/components/tool/MediaInput";
import { JobStatus } from "@/components/tool/JobStatus";
import { Results } from "@/components/tool/Results";
import { AudioOutput } from "@/components/tool/AudioOutput";
import { Section } from "@/components/ui/Card";
import { Field, Select } from "@/components/ui/Fields";
import { useJob } from "@/hooks/useJob";
import { useMediaFile } from "@/hooks/useMediaFile";
import { engine, type OutputFile } from "@/lib/engine/engine";
import { audioEncodeArgs, audioExt, containerFlags, type AudioFormat } from "@/lib/engine/presets";
import { baseName } from "@/lib/format";

type Op = "mix-mono" | "left" | "right" | "to-stereo" | "swap" | "dual-mono";

const ops: { value: Op; label: string; af: string; suffix: string }[] = [
  { value: "mix-mono", label: "Estéreo → Mono (mixar os dois canais)", af: "pan=mono|c0=0.5*c0+0.5*c1", suffix: "mono" },
  { value: "left", label: "Estéreo → Mono (somente canal esquerdo)", af: "pan=mono|c0=c0", suffix: "mono_esq" },
  { value: "right", label: "Estéreo → Mono (somente canal direito)", af: "pan=mono|c0=c1", suffix: "mono_dir" },
  { value: "to-stereo", label: "Mono → Estéreo (duplicar canal)", af: "pan=stereo|c0=c0|c1=c0", suffix: "estereo" },
  { value: "dual-mono", label: "Corrigir áudio só de um lado (copiar esquerdo para os dois)", af: "pan=stereo|c0=c0|c1=c0", suffix: "corrigido" },
  { value: "swap", label: "Inverter esquerdo e direito", af: "pan=stereo|c0=c1|c1=c0", suffix: "invertido" },
];

export default function AudioChannels() {
  const m = useMediaFile();
  const job = useJob<OutputFile[]>();
  const [op, setOp] = useState<Op>("mix-mono");
  const [format, setFormat] = useState<AudioFormat>("mp3");
  const [bitrate, setBitrate] = useState(192);
  const info = m.info;
  const sel = ops.find((o) => o.value === op)!;
  const needsStereo = op !== "to-stereo";
  const mismatch = info?.hasAudio && (needsStereo ? (info.audioChannels ?? 2) < 2 : false);

  const run = () => job.run(async ({ onProgress, onLoad }) => {
    if (!m.file || !info) return [];
    // Para fontes mono, "c1" não existe: primeiro garante 2 canais quando necessário
    const pre = (info.audioChannels ?? 2) < 2 && needsStereo ? "pan=stereo|c0=c0|c1=c0," : "";
    const outName = `${baseName(m.file.name)}_${sel.suffix}.${audioExt[format]}`;
    const { files } = await engine.run({
      label: "Convertendo canais", inputs: [{ data: m.file, name: m.file.name }], duration: info.duration, outputs: [outName],
      args: ({ inputs, out }) => ["-i", inputs[0], "-vn", "-map", "0:a:0", "-af", pre + sel.af, ...audioEncodeArgs(format, bitrate), ...containerFlags(format), `${out}/${outName}`],
    }, { onProgress, onLoad });
    return files;
  });

  return (
    <>
      <MediaInput m={m} kind="media" disabled={job.running} onChange={job.reset} requireAudio />
      <Section title="2. Conversão de canais">
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field label="Operação" htmlFor="op"><Select id="op" value={op} onChange={setOp} options={ops} disabled={job.running} /></Field>
          </div>
          <AudioOutput format={format} setFormat={setFormat} bitrate={bitrate} setBitrate={setBitrate} disabled={job.running} />
        </div>
        {mismatch && <p className="mt-3 text-sm text-warning">Este arquivo já é mono; a operação usará o único canal disponível.</p>}
        {info && <p className="mt-3 text-sm text-muted">Canais do arquivo: {info.audioChannels}.</p>}
      </Section>
      <JobStatus job={job} onRun={run} runLabel="Converter canais" disabled={!mediaReady(m, { audio: true })} />
      {job.result && <Results items={job.result} />}
    </>
  );
}
