"use client";
import { useState } from "react";
import { FileDropzone } from "@/components/tool/FileDropzone";
import { JobStatus } from "@/components/tool/JobStatus";
import { Results } from "@/components/tool/Results";
import { AudioOutput } from "@/components/tool/AudioOutput";
import { Section } from "@/components/ui/Card";
import { Field, Select } from "@/components/ui/Fields";
import { useJob } from "@/hooks/useJob";
import { engine, type OutputFile } from "@/lib/engine/engine";
import { probe, summarize } from "@/lib/engine/probe";
import { audioEncodeArgs, audioExt, containerFlags, type AudioFormat } from "@/lib/engine/presets";
import { baseName } from "@/lib/format";

export default function AudioConverter() {
  const [files, setFiles] = useState<File[]>([]);
  const [format, setFormat] = useState<AudioFormat>("mp3");
  const [bitrate, setBitrate] = useState(192);
  const [sr, setSr] = useState(0);
  const [ch, setCh] = useState(0);
  const job = useJob<OutputFile[]>();

  const run = () => job.run(async ({ onProgress, onLoad, setStage }) => {
    const results: OutputFile[] = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      setStage(`Convertendo ${i + 1} de ${files.length}: ${f.name}`);
      const info = summarize(await probe(f, f.name));
      if (!info.hasAudio) throw new Error(`"${f.name}" não possui áudio.`);
      const outName = `${baseName(f.name)}.${audioExt[format]}`;
      const { files: out } = await engine.run({
        label: "Convertendo áudio",
        inputs: [{ data: f, name: f.name }],
        duration: info.duration,
        outputs: [outName],
        args: ({ inputs, out }) => ["-i", inputs[0], "-vn", "-sn", "-map", "0:a:0", ...(ch ? ["-ac", String(ch)] : []),
          ...audioEncodeArgs(format, bitrate, sr || undefined), ...containerFlags(format), `${out}/${outName}`],
      }, { onLoad, onProgress: (p) => onProgress((i + p) / files.length) });
      results.push(...out);
    }
    return results;
  });

  return (
    <>
      <Section title="1. Arquivos">
        <FileDropzone kind="media" multiple files={files} onFiles={(f) => { setFiles(f); job.reset(); }} disabled={job.running}
          label="Arraste um ou vários áudios (ou vídeos) aqui" />
      </Section>
      <Section title="2. Saída">
        <div className="grid gap-5 sm:grid-cols-2">
          <AudioOutput format={format} setFormat={setFormat} bitrate={bitrate} setBitrate={setBitrate} disabled={job.running} />
          <Field label="Taxa de amostragem" info={"Quantas vezes por segundo o som é medido. 44,1 kHz é o padrão de música (CD) e 48 kHz o de vídeo. “Manter original” não muda; valores menores (22/16 kHz) reduzem o tamanho, mas tiram os agudos."} htmlFor="sr">
            <Select id="sr" value={sr} onChange={setSr} disabled={job.running}
              options={[{ value: 0, label: "Manter original" }, ...[8000, 16000, 22050, 32000, 44100, 48000, 96000].map((v) => ({ value: v, label: `${v / 1000} kHz` }))]} />
          </Field>
          <Field label="Canais" info={"Estéreo tem lado esquerdo e direito; mono junta tudo num canal só (metade do tamanho, bom para voz). “Manter original” não muda."} htmlFor="ch">
            <Select id="ch" value={ch} onChange={setCh} disabled={job.running} options={[{ value: 0, label: "Manter original" }, { value: 1, label: "Mono" }, { value: 2, label: "Estéreo" }]} />
          </Field>
        </div>
      </Section>
      <JobStatus job={job} onRun={run} runLabel={files.length > 1 ? `Converter ${files.length} arquivos` : "Converter"} disabled={!files.length} />
      {job.result && <Results items={job.result} originalSize={files.reduce((s, f) => s + f.size, 0)} zipName="audios_convertidos.zip" />}
    </>
  );
}
