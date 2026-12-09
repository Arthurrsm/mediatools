"use client";
import { useState } from "react";
import { MediaInput, mediaReady } from "@/components/tool/MediaInput";
import { JobStatus } from "@/components/tool/JobStatus";
import { Results } from "@/components/tool/Results";
import { Section } from "@/components/ui/Card";
import { Field, Select, Checkbox } from "@/components/ui/Fields";
import { useJob } from "@/hooks/useJob";
import { useMediaFile } from "@/hooks/useMediaFile";
import { engine, type OutputFile } from "@/lib/engine/engine";
import { audioEncodeArgs, audioExt, audioFormats, containerFlags, losslessAudio, type AudioFormat } from "@/lib/engine/presets";
import { baseName } from "@/lib/format";

/** Codecs que podem ser copiados diretamente para cada formato */
const copyMap: Partial<Record<AudioFormat, string[]>> = { mp3: ["mp3"], m4a: ["aac", "alac"], aac: ["aac"], ogg: ["vorbis", "opus"], opus: ["opus"], flac: ["flac"], ac3: ["ac3"] };

export const bitrateOptions = [64, 96, 128, 160, 192, 256, 320].map((v) => ({ value: v, label: `${v} kb/s` }));

export default function ExtractAudio() {
  const m = useMediaFile();
  const job = useJob<OutputFile[]>();
  const [format, setFormat] = useState<AudioFormat>("mp3");
  const [bitrate, setBitrate] = useState(192);
  const [copy, setCopy] = useState(true);
  const info = m.info;
  const copyOk = !!info?.audioCodec && (copyMap[format] ?? []).includes(info.audioCodec);

  const run = () => job.run(async ({ onProgress, onLoad }) => {
    if (!m.file || !info) return [];
    const outName = `${baseName(m.file.name)}.${audioExt[format]}`;
    const { files } = await engine.run({
      label: "Extraindo áudio",
      inputs: [{ data: m.file, name: m.file.name }],
      duration: info.duration,
      outputs: [outName],
      args: ({ inputs, out }) => [
        "-i", inputs[0], "-vn", "-sn", "-map", "0:a:0",
        ...(copy && copyOk ? ["-c:a", "copy", ...(format === "aac" ? ["-f", "adts"] : [])] : audioEncodeArgs(format, bitrate)),
        ...containerFlags(format), `${out}/${outName}`,
      ],
    }, { onProgress, onLoad });
    return files;
  });

  return (
    <>
      <MediaInput m={m} kind="video" disabled={job.running} onChange={job.reset} requireAudio />
      <Section title="2. Formato do áudio">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Formato" htmlFor="fmt"><Select id="fmt" value={format} onChange={setFormat} options={audioFormats} disabled={job.running} /></Field>
          <Field label="Qualidade (bitrate)" htmlFor="br" hint={losslessAudio.has(format) ? "Formato sem perdas: bitrate não se aplica." : undefined}>
            <Select id="br" value={bitrate} onChange={setBitrate} options={bitrateOptions} disabled={job.running || losslessAudio.has(format) || (copy && copyOk)} />
          </Field>
          <div className="sm:col-span-2">
            <Checkbox checked={copy} onChange={setCopy} disabled={job.running}
              label={<>Copiar a faixa original sem recodificar quando possível {info && <span className="text-muted">({copyOk ? `disponível: o áudio já é ${info.audioCodec?.toUpperCase()}` : "indisponível para este formato"})</span>}</>} />
          </div>
        </div>
      </Section>
      <JobStatus job={job} onRun={run} runLabel="Extrair áudio" disabled={!mediaReady(m, { audio: true })} />
      {job.result && <Results items={job.result} />}
    </>
  );
}
