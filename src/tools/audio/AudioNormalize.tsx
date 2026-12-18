"use client";
import { useState } from "react";
import { MediaInput, mediaReady } from "@/components/tool/MediaInput";
import { JobStatus } from "@/components/tool/JobStatus";
import { Results } from "@/components/tool/Results";
import { AudioOutput } from "@/components/tool/AudioOutput";
import { Section } from "@/components/ui/Card";
import { Field, Segmented, Select } from "@/components/ui/Fields";
import { useJob } from "@/hooks/useJob";
import { useMediaFile } from "@/hooks/useMediaFile";
import { engine, type OutputFile } from "@/lib/engine/engine";
import { audioEncodeArgs, audioExt, containerFlags, type AudioFormat } from "@/lib/engine/presets";
import { baseName } from "@/lib/format";

type Mode = "loudness" | "peak" | "dynamic";

export default function AudioNormalize() {
  const m = useMediaFile();
  const job = useJob<OutputFile[]>();
  const [mode, setMode] = useState<Mode>("loudness");
  const [target, setTarget] = useState(-14);
  const [peak, setPeak] = useState(-1);
  const [format, setFormat] = useState<AudioFormat>("mp3");
  const [bitrate, setBitrate] = useState(192);
  const [report, setReport] = useState<string | null>(null);
  const info = m.info;

  const run = () => job.run(async ({ onProgress, onLoad, setStage }) => {
    if (!m.file || !info) return [];
    const input = [{ data: m.file, name: m.file.name }];
    let af: string;
    setReport(null);
    if (mode === "loudness") {
      // Passo 1: medir (EBU R128)
      setStage("Passo 1/2: medindo loudness (EBU R128)");
      const { logs } = await engine.run({
        label: "Medindo loudness", inputs: input, duration: info.duration, allowEmpty: true,
        args: ({ inputs }) => ["-i", inputs[0], "-vn", "-map", "0:a:0", "-af", `loudnorm=I=${target}:TP=${peak}:LRA=11:print_format=json`, "-f", "null", "-"],
      }, { onLoad, onProgress: (p) => onProgress(p * 0.4) });
      const json = logs.join("\n").match(/\{[\s\S]*"input_i"[\s\S]*?\}/);
      if (!json) throw new Error("Não foi possível medir o áudio.");
      const ms = JSON.parse(json[0]);
      setReport(`Loudness original: ${Number(ms.input_i).toFixed(1)} LUFS · pico real ${Number(ms.input_tp).toFixed(1)} dBTP → alvo ${target} LUFS / ${peak} dBTP`);
      af = `loudnorm=I=${target}:TP=${peak}:LRA=11:measured_I=${ms.input_i}:measured_TP=${ms.input_tp}:measured_LRA=${ms.input_lra}:measured_thresh=${ms.input_thresh}:offset=${ms.target_offset}:linear=true`;
      setStage("Passo 2/2: aplicando normalização");
    } else if (mode === "peak") {
      setStage("Passo 1/2: medindo pico");
      const { logs } = await engine.run({
        label: "Medindo pico", inputs: input, duration: info.duration, allowEmpty: true,
        args: ({ inputs }) => ["-i", inputs[0], "-vn", "-map", "0:a:0", "-af", "volumedetect", "-f", "null", "-"],
      }, { onLoad, onProgress: (p) => onProgress(p * 0.4) });
      const mx = logs.join("\n").match(/max_volume:\s*(-?[\d.]+) dB/);
      const mean = logs.join("\n").match(/mean_volume:\s*(-?[\d.]+) dB/);
      if (!mx) throw new Error("Não foi possível medir o áudio.");
      const gain = peak - Number(mx[1]);
      setReport(`Pico original: ${mx[1]} dBFS · média ${mean?.[1] ?? "?"} dBFS → ganho aplicado ${gain >= 0 ? "+" : ""}${gain.toFixed(1)} dB`);
      af = `volume=${gain.toFixed(2)}dB,alimiter=limit=${Math.pow(10, peak / 20).toFixed(4)}:level=disabled`;
      setStage("Passo 2/2: aplicando ganho");
    } else {
      af = `dynaudnorm=f=250:g=15:p=${Math.pow(10, peak / 20).toFixed(3)}`;
    }
    const outName = `${baseName(m.file.name)}_normalizado.${audioExt[format]}`;
    const offset = mode === "dynamic" ? 0 : 0.4;
    const { files } = await engine.run({
      label: "Normalizando", inputs: input, duration: info.duration, outputs: [outName],
      args: ({ inputs, out }) => ["-i", inputs[0], "-vn", "-map", "0:a:0", "-af", af, ...audioEncodeArgs(format, bitrate, info.sampleRate && info.sampleRate <= 48000 ? info.sampleRate : 48000), ...containerFlags(format), `${out}/${outName}`],
    }, { onLoad, onProgress: (p) => onProgress(offset + p * (1 - offset)) });
    return files;
  });

  return (
    <>
      <MediaInput m={m} kind="media" disabled={job.running} onChange={job.reset} requireAudio />
      <Section title="2. Normalização">
        <div className="space-y-5">
          <Segmented value={mode} onChange={setMode} disabled={job.running}
            options={[{ value: "loudness", label: "Loudness (LUFS)" }, { value: "peak", label: "Pico" }, { value: "dynamic", label: "Dinâmica (nivelar volume)" }]} />
          <p className="text-sm text-muted">
            {mode === "loudness" && "Normalização em dois passos pelo padrão EBU R128: mede o volume percebido e ajusta para o alvo, com limite de pico real que evita clipping."}
            {mode === "peak" && "Ajusta o ganho para que o pico mais alto atinja o nível escolhido. Mantém a dinâmica original."}
            {mode === "dynamic" && "Nivela trechos baixos e altos ao longo do tempo (ótimo para gravações com volume irregular, como reuniões)."}
          </p>
          <div className="grid gap-5 sm:grid-cols-2">
            {mode === "loudness" && (
              <Field label="Alvo de loudness" info={"Volume médio percebido, em LUFS. Quanto mais perto de zero, mais alto. Referências: -14 LUFS para Spotify e YouTube, -16 para podcasts, -23 para TV."} htmlFor="lt">
                <Select id="lt" value={target} onChange={setTarget} disabled={job.running}
                  options={[{ value: -9, label: "-9 LUFS (muito alto)" }, { value: -14, label: "-14 LUFS (Spotify/YouTube)" }, { value: -16, label: "-16 LUFS (podcasts/Apple)" }, { value: -19, label: "-19 LUFS (podcast mono)" }, { value: -23, label: "-23 LUFS (TV, EBU R128)" }]} />
              </Field>
            )}
            <Field label="Pico máximo" info={"Limite do ponto mais alto do som, em dBTP. -1 dBTP evita distorção ao converter para MP3/AAC; use -2 se o áudio for comprimido de novo depois."} htmlFor="pk">
              <Select id="pk" value={peak} onChange={setPeak} disabled={job.running}
                options={[{ value: -0.1, label: "-0,1 dB" }, { value: -1, label: "-1 dB (recomendado)" }, { value: -2, label: "-2 dB" }, { value: -3, label: "-3 dB" }]} />
            </Field>
            <AudioOutput format={format} setFormat={setFormat} bitrate={bitrate} setBitrate={setBitrate} disabled={job.running} />
          </div>
        </div>
      </Section>
      <JobStatus job={job} onRun={run} runLabel="Normalizar" disabled={!mediaReady(m, { audio: true })} />
      {report && <p className="text-sm text-muted" data-testid="report">{report}</p>}
      {job.result && <Results items={job.result} />}
    </>
  );
}
