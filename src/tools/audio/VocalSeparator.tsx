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
import { extractPcm } from "@/lib/audio/pcm";
import { audioEncodeArgs } from "@/lib/engine/presets";
import { baseName, formatDuration } from "@/lib/format";
import { limits } from "@/config/limits";
import { AppError, CancelledError } from "@/lib/errors";

const SR = 44100;

export default function VocalSeparator() {
  const m = useMediaFile();
  const job = useJob<OutputFile[]>();
  const [strength, setStrength] = useState(0.6);
  const [format, setFormat] = useState<"wav" | "mp3">("mp3");
  const info = m.info;
  const tooLong = !!info && info.duration > limits.maxSeparateMinutes * 60;
  const mono = info?.hasAudio && (info.audioChannels ?? 2) < 2;

  const run = () => job.run(async ({ onProgress, onLoad, setStage, signal }) => {
    if (!m.file || !info) return [];
    if (tooLong) throw new AppError(`Use áudios de até ${limits.maxSeparateMinutes} minutos.`);
    setStage("1/3 Decodificando áudio estéreo");
    const pcm = await extractPcm(m.file, m.file.name, { sampleRate: SR, channels: 2, duration: info.duration }, { onProgress: (p) => onProgress(p * 0.2) });
    setStage("2/3 Separando voz e instrumental (Web Worker)");
    const worker = new Worker(new URL("../../workers/vocal.worker.ts", import.meta.url), { type: "module" });
    const { vocals, instrumental } = await new Promise<{ vocals: Blob; instrumental: Blob }>((resolve, reject) => {
      signal.addEventListener("abort", () => { worker.terminate(); reject(new CancelledError()); });
      worker.onmessage = (e) => {
        if (e.data.type === "progress") onProgress(0.2 + e.data.p * 0.6);
        else if (e.data.type === "done") { worker.terminate(); resolve(e.data); }
        else if (e.data.type === "error") { worker.terminate(); reject(new Error(e.data.message)); }
      };
      worker.onerror = (e) => { worker.terminate(); reject(new Error(e.message)); };
      worker.postMessage({ interleaved: pcm, sampleRate: SR, strength, lowHz: 140, highHz: 9000 }, [pcm.buffer]);
    });
    const base = baseName(m.file.name);
    if (format === "wav") {
      return [{ name: `${base}_voz.wav`, blob: vocals }, { name: `${base}_instrumental.wav`, blob: instrumental }];
    }
    setStage("3/3 Codificando MP3");
    const out: OutputFile[] = [];
    for (const [i, [label, blob]] of ([["voz", vocals], ["instrumental", instrumental]] as const).entries()) {
      const name = `${base}_${label}.mp3`;
      const r = await engine.run({ label: "Codificando", inputs: [{ data: blob, name: "in.wav" }], duration: info.duration, outputs: [name],
        args: ({ inputs, out }) => ["-i", inputs[0], ...audioEncodeArgs("mp3", 256), `${out}/${name}`] }, { onLoad, onProgress: (p) => onProgress(0.8 + (i + p) * 0.1) });
      out.push(...r.files);
    }
    return out;
  });

  return (
    <>
      <MediaInput m={m} kind="media" disabled={job.running} onChange={job.reset} requireAudio />
      {mono && <p className="text-sm text-danger">Este áudio é mono: a separação depende da diferença entre os canais esquerdo e direito e não funciona em arquivos mono.</p>}
      {tooLong && <p className="text-sm text-danger">Arquivo com {formatDuration(info!.duration)}: o limite é {limits.maxSeparateMinutes} minutos (o áudio inteiro precisa caber na memória).</p>}
      <Section title="2. Separação">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Intensidade da extração" htmlFor="st" hint="Mais alta remove mais voz do instrumental, mas puxa outros instrumentos centralizados para a faixa de voz.">
            <Range id="st" value={strength} onChange={setStrength} min={0.1} max={1} step={0.05} format={(v) => `${Math.round(v * 100)}%`} disabled={job.running} />
          </Field>
          <Field label="Formato">
            <Segmented value={format} onChange={setFormat} disabled={job.running} options={[{ value: "mp3", label: "MP3 256 kb/s" }, { value: "wav", label: "WAV (sem perdas)" }]} />
          </Field>
        </div>
        <p className="mt-4 text-xs text-muted">Como funciona: o áudio é analisado em um espectrograma (STFT) e, em cada frequência, o som idêntico nos dois canais — normalmente a voz principal — é isolado. Funciona melhor em músicas de estúdio com voz centralizada.</p>
      </Section>
      <JobStatus job={job} onRun={run} runLabel="Separar voz e instrumental" disabled={!mediaReady(m, { audio: true }) || tooLong || !!mono} />
      {job.result && <Results items={job.result} zipName="separacao.zip" />}
    </>
  );
}
