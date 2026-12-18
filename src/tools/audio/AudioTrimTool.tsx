"use client";
import { useEffect, useState } from "react";
import { MediaInput, mediaReady } from "@/components/tool/MediaInput";
import { JobStatus } from "@/components/tool/JobStatus";
import { Results } from "@/components/tool/Results";
import { TrimEditor } from "@/components/tool/TrimEditor";
import { AudioOutput } from "@/components/tool/AudioOutput";
import { Section } from "@/components/ui/Card";
import { Field, Range, Checkbox } from "@/components/ui/Fields";
import { useJob } from "@/hooks/useJob";
import { useMediaFile } from "@/hooks/useMediaFile";
import { useWaveform } from "@/hooks/useWaveform";
import { engine, type OutputFile } from "@/lib/engine/engine";
import { audioEncodeArgs, audioExt, containerFlags, ts, type AudioFormat } from "@/lib/engine/presets";
import { baseName } from "@/lib/format";

const ringtoneFormats: { value: AudioFormat; label: string }[] = [
  { value: "m4r", label: "M4R — iPhone" },
  { value: "mp3", label: "MP3 — Android e outros" },
  { value: "ogg", label: "OGG — Android" },
  { value: "m4a", label: "M4A — AAC" },
];

/** Motor compartilhado: Cortador de áudio e Criador de toques. */
export default function AudioTrimTool({ variant }: { variant: "cutter" | "ringtone" }) {
  const ring = variant === "ringtone";
  const MAX = ring ? 40 : undefined;
  const m = useMediaFile();
  const job = useJob<OutputFile[]>();
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(0);
  const [fadeIn, setFadeIn] = useState(ring ? 1 : 0);
  const [fadeOut, setFadeOut] = useState(ring ? 2 : 0);
  const [normalize, setNormalize] = useState(ring);
  const [format, setFormat] = useState<AudioFormat>(ring ? "m4r" : "mp3");
  const [bitrate, setBitrate] = useState(ring ? 128 : 192);
  const info = m.info;
  const peaks = useWaveform(m.file, info?.duration);

  useEffect(() => { if (info) { setStart(0); setEnd(Math.min(info.duration, MAX ?? info.duration)); } }, [info, MAX]);

  const len = end - start;
  const run = () => job.run(async ({ onProgress, onLoad }) => {
    if (!m.file || !info) return [];
    const af: string[] = [];
    if (fadeIn > 0) af.push(`afade=t=in:st=0:d=${Math.min(fadeIn, len / 2).toFixed(2)}`);
    if (fadeOut > 0) af.push(`afade=t=out:st=${Math.max(0, len - fadeOut).toFixed(3)}:d=${Math.min(fadeOut, len / 2).toFixed(2)}`);
    if (normalize) af.push("loudnorm=I=-14:TP=-1:LRA=11");
    const outName = `${baseName(m.file.name)}_${ring ? "toque" : "trecho"}.${audioExt[format]}`;
    const { files } = await engine.run({
      label: ring ? "Criando toque" : "Cortando áudio",
      inputs: [{ data: m.file, name: m.file.name }],
      duration: len,
      outputs: [outName],
      args: ({ inputs, out }) => ["-ss", ts(start), "-t", ts(len), "-i", inputs[0], "-vn", "-map", "0:a:0", ...(af.length ? ["-af", af.join(",")] : []),
        ...audioEncodeArgs(format, bitrate, normalize ? 44100 : undefined), ...containerFlags(format), `${out}/${outName}`],
    }, { onProgress, onLoad });
    return files;
  });

  return (
    <>
      <MediaInput m={m} kind="media" disabled={job.running} onChange={job.reset} requireAudio />
      {info?.hasAudio && (
        <Section title={ring ? `2. Trecho do toque (máximo ${MAX} s)` : "2. Selecione o trecho"}>
          <TrimEditor src={m.url} kind="audio" duration={info.duration} start={start} end={end} peaks={peaks} maxLength={MAX}
            onChange={(s, e) => { setStart(s); setEnd(e); }} disabled={job.running} />
          {!peaks && <p className="mt-2 text-xs text-muted">Gerando forma de onda…</p>}
        </Section>
      )}
      <Section title="3. Acabamento e formato">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Fade in" info={"Tempo para o som crescer do silêncio até o volume normal no começo do trecho. 0 = começa direto."} htmlFor="fi"><Range id="fi" value={fadeIn} onChange={setFadeIn} min={0} max={5} step={0.5} format={(v) => `${v} s`} disabled={job.running} /></Field>
          <Field label="Fade out" info={"Tempo para o som ir sumindo até o silêncio no fim do trecho. 0 = termina direto."} htmlFor="fo"><Range id="fo" value={fadeOut} onChange={setFadeOut} min={0} max={5} step={0.5} format={(v) => `${v} s`} disabled={job.running} /></Field>
          <AudioOutput format={format} setFormat={setFormat} bitrate={bitrate} setBitrate={setBitrate} disabled={job.running} formats={ring ? ringtoneFormats : undefined} />
          <Checkbox checked={normalize} onChange={setNormalize} label="Normalizar volume (som mais alto e uniforme)" disabled={job.running} />
        </div>
        {ring && <p className="mt-4 text-xs text-muted">iPhone: importe o .m4r pelo Finder/iTunes ou pelo app GarageBand. Android: copie o .mp3/.ogg para a pasta “Ringtones”.</p>}
      </Section>
      <JobStatus job={job} onRun={run} runLabel={ring ? "Criar toque" : "Cortar áudio"} disabled={!mediaReady(m, { audio: true }) || len < 0.1 || (MAX !== undefined && len > MAX + 0.01)} />
      {job.result && <Results items={job.result} />}
    </>
  );
}
