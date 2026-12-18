"use client";
import { useState } from "react";
import { MediaInput, mediaReady } from "@/components/tool/MediaInput";
import { JobStatus } from "@/components/tool/JobStatus";
import { Results } from "@/components/tool/Results";
import { Section } from "@/components/ui/Card";
import { Field, NumberInput, Segmented, Select } from "@/components/ui/Fields";
import { useJob } from "@/hooks/useJob";
import { useMediaFile } from "@/hooks/useMediaFile";
import { engine, type OutputFile } from "@/lib/engine/engine";
import { audioEncodeArgsForVideo, containerFlags, scaleFilter, videoEncodeArgs, type Quality } from "@/lib/engine/presets";
import { baseName, formatBytes } from "@/lib/format";

type Mode = "quality" | "bitrate" | "size";

const resolutions = [
  { value: 0, label: "Manter original" },
  { value: 1080, label: "1080p" },
  { value: 720, label: "720p" },
  { value: 480, label: "480p" },
  { value: 360, label: "360p" },
  { value: 240, label: "240p" },
];

export default function VideoCompressor() {
  const m = useMediaFile();
  const job = useJob<OutputFile[]>();
  const [mode, setMode] = useState<Mode>("quality");
  const [quality, setQuality] = useState<Quality>("medium");
  const [bitrate, setBitrate] = useState(1500);
  const [targetMB, setTargetMB] = useState(10);
  const [res, setRes] = useState(0);
  const [format, setFormat] = useState<"mp4" | "webm">("mp4");
  const [audioK, setAudioK] = useState(96);
  const info = m.info;

  // Bitrate de vídeo para atingir o tamanho alvo (descontando o áudio e ~2% de overhead)
  const sizeBitrate = info?.duration ? Math.max(50, Math.floor(((targetMB * 8 * 1024 * 0.98) / info.duration) - (info.hasAudio ? audioK : 0))) : 0;

  const run = () => job.run(async ({ onProgress, onLoad }) => {
    if (!m.file || !info) return [];
    const outName = `${baseName(m.file.name)}_comprimido.${format}`;
    const shortSide = info.width && info.height ? Math.min(info.width, info.height) : 0;
    const vf: string[] = [];
    if (res && shortSide > res) {
      // Reduz pelo menor lado (funciona para vídeos horizontais e verticais)
      vf.push(info.width! >= info.height! ? scaleFilter(-1, res) : scaleFilter(res, -1));
    }
    const br = mode === "bitrate" ? bitrate : mode === "size" ? sizeBitrate : undefined;
    const { files } = await engine.run({
      label: "Comprimindo vídeo",
      inputs: [{ data: m.file, name: m.file.name }],
      duration: info.duration,
      outputs: [outName],
      args: ({ inputs, out }) => [
        "-i", inputs[0], "-map", "0:v:0", "-map", "0:a:0?",
        ...(vf.length ? ["-vf", vf.join(",")] : []),
        ...videoEncodeArgs(format, quality, { bitrateK: br }),
        ...audioEncodeArgsForVideo(format, audioK),
        ...containerFlags(format),
        `${out}/${outName}`,
      ],
    }, { onProgress, onLoad });
    return files;
  });

  return (
    <>
      <MediaInput m={m} kind="video" disabled={job.running} onChange={job.reset} requireVideo />
      <Section title="2. Compressão">
        <div className="space-y-5">
          <Segmented value={mode} onChange={setMode} disabled={job.running} ariaLabel="Modo"
            options={[{ value: "quality", label: "Por qualidade" }, { value: "bitrate", label: "Por bitrate" }, { value: "size", label: "Por tamanho final" }]} />
          <div className="grid gap-5 sm:grid-cols-2">
            {mode === "quality" && (
              <Field label="Qualidade" hint="Alta: pouca perda visível. Baixa: arquivo bem menor.">
                <Segmented value={quality} onChange={setQuality} disabled={job.running}
                  options={[{ value: "high", label: "Alta" }, { value: "medium", label: "Média" }, { value: "low", label: "Baixa" }]} />
              </Field>
            )}
            {mode === "bitrate" && (
              <Field label="Bitrate de vídeo" info={"Quantidade de dados por segundo de vídeo. Mais kb/s = mais qualidade e arquivo maior. Referência: 1.000–2.500 kb/s para 720p e 2.500–5.000 kb/s para 1080p."} htmlFor="br">
                <NumberInput id="br" value={bitrate} onChange={setBitrate} min={100} max={50000} step={100} suffix="kb/s" disabled={job.running} />
              </Field>
            )}
            {mode === "size" && (
              <Field label="Tamanho final desejado" htmlFor="tmb" hint={info ? `Bitrate de vídeo estimado: ${sizeBitrate} kb/s (original: ${formatBytes(m.file!.size)})` : undefined}>
                <NumberInput id="tmb" value={targetMB} onChange={setTargetMB} min={1} max={4000} step={1} decimal suffix="MB" disabled={job.running} />
              </Field>
            )}
            <Field label="Resolução máxima" htmlFor="res" hint="Reduzir a resolução diminui bastante o tamanho.">
              <Select id="res" value={res} onChange={setRes} options={resolutions} disabled={job.running} />
            </Field>
            <Field label="Formato" htmlFor="fmt">
              <Select id="fmt" value={format} onChange={setFormat} disabled={job.running}
                options={[{ value: "mp4", label: "MP4 (H.264) — mais compatível" }, { value: "webm", label: "WebM (VP8) — formato aberto" }]} />
            </Field>
            <Field label="Áudio" htmlFor="ak">
              <Select id="ak" value={audioK} onChange={setAudioK} disabled={job.running}
                options={[{ value: 64, label: "64 kb/s" }, { value: 96, label: "96 kb/s" }, { value: 128, label: "128 kb/s" }, { value: 192, label: "192 kb/s" }]} />
            </Field>
          </div>
        </div>
      </Section>
      <JobStatus job={job} onRun={run} runLabel="Comprimir" disabled={!mediaReady(m, { video: true })} />
      {job.result && <Results items={job.result} originalSize={m.file?.size} />}
    </>
  );
}
