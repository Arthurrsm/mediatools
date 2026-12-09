"use client";
import { useState } from "react";
import { FileDropzone } from "@/components/tool/FileDropzone";
import { JobStatus } from "@/components/tool/JobStatus";
import { Results } from "@/components/tool/Results";
import { MediaInfoBar } from "@/components/tool/MediaInfoBar";
import { Section } from "@/components/ui/Card";
import { Field, Select, Segmented, Checkbox } from "@/components/ui/Fields";
import { useJob } from "@/hooks/useJob";
import { useMediaInfo } from "@/hooks/useMediaInfo";
import { engine, type OutputFile } from "@/lib/engine/engine";
import { audioEncodeArgsForVideo, canCopy, containerFlags, videoEncodeArgs, videoFormats, type Quality, type VideoFormat } from "@/lib/engine/presets";
import { baseName } from "@/lib/format";

export default function VideoConverter() {
  const [files, setFiles] = useState<File[]>([]);
  const file = files[0] ?? null;
  const media = useMediaInfo(file);
  const [format, setFormat] = useState<VideoFormat>("mp4");
  const [quality, setQuality] = useState<Quality>("high");
  const [preferCopy, setPreferCopy] = useState(true);
  const job = useJob<OutputFile[]>();

  const info = media.info;
  const copyPossible = !!info && canCopy(format, info.videoCodec, info.audioCodec);
  const willCopy = preferCopy && copyPossible;

  const run = () => job.run(async ({ onProgress, onLoad }) => {
    if (!file || !info) throw new Error("Selecione um arquivo.");
    const outName = `${baseName(file.name)}.${format}`;
    const { files } = await engine.run({
      label: willCopy ? "Copiando fluxos (sem perda)" : "Convertendo",
      inputs: [{ data: file, name: file.name }],
      duration: info.duration,
      outputs: [outName],
      args: ({ inputs, out }) => [
        "-i", inputs[0],
        "-map", "0:v:0?", "-map", "0:a:0?",
        ...(willCopy ? ["-c", "copy"] : [...videoEncodeArgs(format, quality), ...audioEncodeArgsForVideo(format, quality === "low" ? 96 : quality === "medium" ? 128 : 192)]),
        ...containerFlags(format),
        `${out}/${outName}`,
      ],
    }, { onProgress, onLoad });
    return files;
  });

  return (
    <>
      <Section title="1. Arquivo">
        <FileDropzone kind="video" files={files} onFiles={(f) => { setFiles(f); job.reset(); }} disabled={job.running} />
        {file && <div className="mt-3"><MediaInfoBar {...media} /></div>}
      </Section>
      <Section title="2. Configurações">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Formato de saída" htmlFor="fmt">
            <Select id="fmt" value={format} onChange={setFormat} options={videoFormats} disabled={job.running} />
          </Field>
          <Field label="Qualidade" hint={willCopy ? "Os fluxos serão copiados sem recodificação: qualidade 100% preservada e processo muito rápido." : "Alta mantém mais detalhes (arquivo maior); baixa gera arquivos menores."}>
            <Segmented value={quality} onChange={setQuality} disabled={job.running || willCopy}
              options={[{ value: "high", label: "Alta" }, { value: "medium", label: "Média" }, { value: "low", label: "Baixa" }]} />
          </Field>
          <div className="sm:col-span-2">
            <Checkbox checked={preferCopy} onChange={setPreferCopy} disabled={job.running}
              label={<>Preservar qualidade copiando os fluxos quando compatível {info && <span className="text-muted">({copyPossible ? "compatível com este arquivo" : "não compatível: será recodificado"})</span>}</>} />
          </div>
        </div>
      </Section>
      <JobStatus job={job} onRun={run} runLabel="Converter" disabled={!info} />
      {job.result && <Results items={job.result} originalSize={file?.size} />}
    </>
  );
}
