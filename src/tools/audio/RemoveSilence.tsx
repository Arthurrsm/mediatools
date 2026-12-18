"use client";
import { useState } from "react";
import { MediaInput, mediaReady } from "@/components/tool/MediaInput";
import { JobStatus } from "@/components/tool/JobStatus";
import { Results } from "@/components/tool/Results";
import { AudioOutput } from "@/components/tool/AudioOutput";
import { Section } from "@/components/ui/Card";
import { Field, Range, Segmented } from "@/components/ui/Fields";
import { Button } from "@/components/ui/Button";
import { useJob } from "@/hooks/useJob";
import { useMediaFile } from "@/hooks/useMediaFile";
import { engine, type OutputFile } from "@/lib/engine/engine";
import { audioEncodeArgs, audioExt, containerFlags, type AudioFormat } from "@/lib/engine/presets";
import { baseName, formatDuration, formatTimecode } from "@/lib/format";
import { toUserMessage } from "@/lib/errors";

interface Silence { start: number; end: number }

export function parseSilences(logs: string[], total: number): Silence[] {
  const out: Silence[] = [];
  let cur: number | null = null;
  for (const l of logs) {
    const s = l.match(/silence_start:\s*(-?[\d.]+)/);
    const e = l.match(/silence_end:\s*([\d.]+)/);
    if (s) cur = Math.max(0, Number(s[1]));
    if (e && cur !== null) { out.push({ start: cur, end: Number(e[1]) }); cur = null; }
  }
  if (cur !== null) out.push({ start: cur, end: total });
  return out;
}

export default function RemoveSilence() {
  const m = useMediaFile();
  const job = useJob<OutputFile[]>();
  const [threshold, setThreshold] = useState(-40);
  const [minDur, setMinDur] = useState(0.5);
  const [mode, setMode] = useState<"remove" | "shorten">("shorten");
  const [keep, setKeep] = useState(0.25);
  const [format, setFormat] = useState<AudioFormat>("mp3");
  const [bitrate, setBitrate] = useState(192);
  const [found, setFound] = useState<Silence[] | null>(null);
  const [detecting, setDetecting] = useState(false);
  const [detErr, setDetErr] = useState<string | null>(null);
  const info = m.info;

  const detect = async () => {
    if (!m.file || !info) return;
    setDetecting(true); setDetErr(null);
    try {
      const { logs } = await engine.run({
        label: "Detectando silêncios", inputs: [{ data: m.file, name: m.file.name }], duration: info.duration, allowEmpty: true,
        args: ({ inputs }) => ["-i", inputs[0], "-vn", "-map", "0:a:0", "-af", `silencedetect=noise=${threshold}dB:d=${minDur}`, "-f", "null", "-"],
      });
      setFound(parseSilences(logs, info.duration));
    } catch (e) { setDetErr(toUserMessage(e)); } finally { setDetecting(false); }
  };

  const total = found?.reduce((s, x) => s + (x.end - x.start), 0) ?? 0;

  const run = () => job.run(async ({ onProgress, onLoad }) => {
    if (!m.file || !info) return [];
    const keepSec = mode === "remove" ? 0 : keep;
    // Remove silêncios no início e ao longo de todo o arquivo
    const af = `silenceremove=start_periods=1:start_duration=0:start_threshold=${threshold}dB:start_silence=${keepSec}:stop_periods=-1:stop_duration=${minDur}:stop_threshold=${threshold}dB:stop_silence=${keepSec}:detection=peak`;
    const outName = `${baseName(m.file.name)}_sem_silencio.${audioExt[format]}`;
    const { files } = await engine.run({
      label: "Removendo silêncios", inputs: [{ data: m.file, name: m.file.name }], duration: Math.max(1, info.duration - total), outputs: [outName],
      args: ({ inputs, out }) => ["-i", inputs[0], "-vn", "-map", "0:a:0", "-af", af, ...audioEncodeArgs(format, bitrate), ...containerFlags(format), `${out}/${outName}`],
    }, { onProgress, onLoad });
    return files;
  });

  return (
    <>
      <MediaInput m={m} kind="media" disabled={job.running} onChange={() => { job.reset(); setFound(null); }} requireAudio />
      <Section title="2. Detecção">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Limite de silêncio" htmlFor="th" hint="Sons abaixo deste nível contam como silêncio. Aumente (ex.: -30 dB) se houver ruído de fundo.">
            <Range id="th" value={threshold} onChange={(v) => { setThreshold(v); setFound(null); }} min={-70} max={-15} format={(v) => `${v} dB`} disabled={job.running} />
          </Field>
          <Field label="Duração mínima do silêncio" info={"Só trechos silenciosos mais longos que isso são cortados. Valores maiores preservam as pausas naturais da fala."} htmlFor="md">
            <Range id="md" value={minDur} onChange={(v) => { setMinDur(v); setFound(null); }} min={0.1} max={5} step={0.1} format={(v) => `${v.toFixed(1)} s`} disabled={job.running} />
          </Field>
          <Field label="O que fazer">
            <Segmented value={mode} onChange={setMode} disabled={job.running} options={[{ value: "shorten", label: "Reduzir silêncios" }, { value: "remove", label: "Remover totalmente" }]} />
          </Field>
          {mode === "shorten" && (
            <Field label="Manter de silêncio" info={"Quanto de silêncio deixar no lugar de cada trecho cortado, para a fala não ficar emendada."} htmlFor="kp"><Range id="kp" value={keep} onChange={setKeep} min={0.05} max={2} step={0.05} format={(v) => `${v.toFixed(2)} s`} disabled={job.running} /></Field>
          )}
          <AudioOutput format={format} setFormat={setFormat} bitrate={bitrate} setBitrate={setBitrate} disabled={job.running} />
        </div>
        <div className="mt-5">
          <Button variant="secondary" onClick={detect} disabled={!mediaReady(m, { audio: true }) || detecting || job.running} data-testid="detect">
            {detecting ? "Detectando…" : "Detectar silêncios (pré-visualizar)"}
          </Button>
          {detErr && <p className="mt-2 text-sm text-danger">{detErr}</p>}
          {found && (
            <div className="mt-3 text-sm" data-testid="silences">
              <p>{found.length} intervalo(s) de silêncio encontrados, somando {formatDuration(total)} de {formatDuration(info?.duration ?? 0)}.</p>
              {found.length > 0 && (
                <ul className="mt-2 max-h-40 overflow-auto rounded-lg bg-surface-2 p-2 font-mono text-xs text-muted">
                  {found.slice(0, 200).map((s, i) => <li key={i}>{formatTimecode(s.start)} → {formatTimecode(s.end)} ({(s.end - s.start).toFixed(2)} s)</li>)}
                </ul>
              )}
            </div>
          )}
        </div>
      </Section>
      <JobStatus job={job} onRun={run} runLabel="Remover silêncios" disabled={!mediaReady(m, { audio: true })} />
      {job.result && <Results items={job.result} originalSize={m.file?.size} />}
    </>
  );
}
