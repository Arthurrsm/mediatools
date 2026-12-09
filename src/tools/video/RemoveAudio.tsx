"use client";
import { MediaInput, mediaReady } from "@/components/tool/MediaInput";
import { JobStatus } from "@/components/tool/JobStatus";
import { Results } from "@/components/tool/Results";
import { useJob } from "@/hooks/useJob";
import { useMediaFile } from "@/hooks/useMediaFile";
import { engine, type OutputFile } from "@/lib/engine/engine";
import { containerFlags } from "@/lib/engine/presets";
import { baseName, extOf } from "@/lib/format";

export default function RemoveAudio() {
  const m = useMediaFile();
  const job = useJob<OutputFile[]>();
  const info = m.info;

  const run = () => job.run(async ({ onProgress, onLoad }) => {
    if (!m.file || !info) return [];
    const ext = extOf(m.file.name) || "mp4";
    const outName = `${baseName(m.file.name)}_sem_audio.${ext}`;
    const { files } = await engine.run({
      label: "Removendo faixa de áudio",
      inputs: [{ data: m.file, name: m.file.name }],
      duration: info.duration,
      outputs: [outName],
      // Copia o vídeo (sem recodificar) e descarta áudio; mantém legendas quando o container aceita
      args: ({ inputs, out }) => ["-i", inputs[0], "-map", "0:v", "-c:v", "copy", "-an", ...containerFlags(ext), `${out}/${outName}`],
    }, { onProgress, onLoad });
    return files;
  });

  return (
    <>
      <MediaInput m={m} kind="video" disabled={job.running} onChange={job.reset} requireVideo />
      {m.info && !m.info.hasAudio && <p className="text-sm text-muted">Este vídeo já não possui áudio.</p>}
      <JobStatus job={job} onRun={run} runLabel="Remover áudio" disabled={!mediaReady(m, { video: true })}
        hint="A imagem é copiada sem recodificação: qualidade idêntica e processo rápido." />
      {job.result && <Results items={job.result} originalSize={m.file?.size} />}
    </>
  );
}
