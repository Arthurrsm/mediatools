"use client";
import { useState } from "react";
import { MediaInput, mediaReady } from "@/components/tool/MediaInput";
import { JobStatus } from "@/components/tool/JobStatus";
import { Results } from "@/components/tool/Results";
import { AudioOutput } from "@/components/tool/AudioOutput";
import { Section } from "@/components/ui/Card";
import { Field, Segmented, Select, Checkbox } from "@/components/ui/Fields";
import { useJob } from "@/hooks/useJob";
import { useMediaFile } from "@/hooks/useMediaFile";
import { engine, type OutputFile } from "@/lib/engine/engine";
import { audioEncodeArgs, audioExt, containerFlags, type AudioFormat } from "@/lib/engine/presets";
import { baseName } from "@/lib/format";

type Strength = "light" | "medium" | "strong";
type Algo = "fft" | "nlm";

export default function NoiseRemoval() {
  const m = useMediaFile();
  const job = useJob<OutputFile[]>();
  const [strength, setStrength] = useState<Strength>("medium");
  const [algo, setAlgo] = useState<Algo>("fft");
  const [highpass, setHighpass] = useState(true);
  const [hum, setHum] = useState<0 | 50 | 60>(0);
  const [lowpass, setLowpass] = useState(false);
  const [format, setFormat] = useState<AudioFormat>("wav");
  const [bitrate, setBitrate] = useState(192);
  const info = m.info;

  const buildFilter = () => {
    const f: string[] = [];
    if (highpass) f.push("highpass=f=80");
    if (hum) for (let k = 1; k <= 4; k++) f.push(`bandreject=f=${hum * k}:width_type=q:w=30`);
    if (algo === "fft") {
      const p = { light: { nr: 10, nf: -50 }, medium: { nr: 18, nf: -42 }, strong: { nr: 30, nf: -35 } }[strength];
      f.push(`afftdn=nr=${p.nr}:nf=${p.nf}:tn=1`);
    } else {
      const s = { light: 0.00005, medium: 0.0002, strong: 0.0008 }[strength];
      f.push(`anlmdn=s=${s}:p=0.002:r=0.006`);
    }
    if (lowpass) f.push("lowpass=f=12000");
    return f.join(",");
  };

  const run = () => job.run(async ({ onProgress, onLoad }) => {
    if (!m.file || !info) return [];
    const outName = `${baseName(m.file.name)}_limpo.${audioExt[format]}`;
    const { files } = await engine.run({
      label: "Reduzindo ruído", inputs: [{ data: m.file, name: m.file.name }], duration: info.duration, outputs: [outName],
      args: ({ inputs, out }) => ["-i", inputs[0], "-vn", "-map", "0:a:0", "-af", buildFilter(), ...audioEncodeArgs(format, bitrate), ...containerFlags(format), `${out}/${outName}`],
    }, { onProgress, onLoad });
    return files;
  });

  return (
    <>
      <MediaInput m={m} kind="media" disabled={job.running} onChange={job.reset} requireAudio />
      <Section title="2. Redução de ruído">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Intensidade" hint="Intensidades maiores removem mais ruído, mas podem deixar a voz “metálica”.">
            <Segmented value={strength} onChange={setStrength} disabled={job.running} options={[{ value: "light", label: "Leve" }, { value: "medium", label: "Média" }, { value: "strong", label: "Forte" }]} />
          </Field>
          <Field label="Algoritmo" hint={algo === "fft" ? "FFT adaptativo (afftdn): rápido, ideal para chiado e ruído constante." : "Non-local means (anlmdn): preserva melhor a voz, porém bem mais lento."}>
            <Segmented value={algo} onChange={setAlgo} disabled={job.running} options={[{ value: "fft", label: "Espectral (FFT)" }, { value: "nlm", label: "NLM" }]} />
          </Field>
          <Field label="Zumbido da rede elétrica" info={"Remove o ruído grave e constante (“hum”) que vem da tomada. No Brasil a rede é de 60 Hz; 50 Hz é usado na Europa e em boa parte do mundo."} htmlFor="hum">
            <Select id="hum" value={hum} onChange={setHum} disabled={job.running} options={[{ value: 0, label: "Não remover" }, { value: 60, label: "60 Hz (Brasil, EUA)" }, { value: 50, label: "50 Hz (Europa, maior parte do mundo)" }]} />
          </Field>
          <div className="flex flex-col justify-end gap-2">
            <Checkbox checked={highpass} onChange={setHighpass} label="Remover graves indesejados (< 80 Hz: vento, vibração)" disabled={job.running} />
            <Checkbox checked={lowpass} onChange={setLowpass} label="Cortar agudos acima de 12 kHz (chiado agudo)" disabled={job.running} />
          </div>
          <AudioOutput format={format} setFormat={setFormat} bitrate={bitrate} setBitrate={setBitrate} disabled={job.running} />
        </div>
      </Section>
      <JobStatus job={job} onRun={run} runLabel="Remover ruído" disabled={!mediaReady(m, { audio: true })} />
      {job.result && <Results items={job.result} />}
    </>
  );
}
