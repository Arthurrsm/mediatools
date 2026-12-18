"use client";
import { useEffect, useState } from "react";
import { MediaInput, mediaReady } from "@/components/tool/MediaInput";
import { JobStatus } from "@/components/tool/JobStatus";
import { Results } from "@/components/tool/Results";
import { Section } from "@/components/ui/Card";
import { Field, NumberInput, Segmented, Select, Checkbox } from "@/components/ui/Fields";
import { useJob } from "@/hooks/useJob";
import { useMediaFile } from "@/hooks/useMediaFile";
import { engine, type OutputFile } from "@/lib/engine/engine";
import { audioEncodeArgsForVideo, containerFlags, even, videoEncodeArgs, type Quality } from "@/lib/engine/presets";
import { baseName } from "@/lib/format";

const presets = [
  { value: "custom", label: "Personalizado" },
  { value: "3840x2160", label: "4K UHD — 3840×2160 (16:9)" },
  { value: "2560x1440", label: "1440p — 2560×1440 (16:9)" },
  { value: "1920x1080", label: "1080p — 1920×1080 (16:9)" },
  { value: "1280x720", label: "720p — 1280×720 (16:9)" },
  { value: "854x480", label: "480p — 854×480 (16:9)" },
  { value: "640x360", label: "360p — 640×360 (16:9)" },
  { value: "1080x1920", label: "Vertical — 1080×1920 (9:16, Reels/Shorts/TikTok)" },
  { value: "720x1280", label: "Vertical — 720×1280 (9:16)" },
  { value: "1080x1080", label: "Quadrado — 1080×1080 (1:1)" },
  { value: "1080x1350", label: "Retrato — 1080×1350 (4:5, feed Instagram)" },
  { value: "1440x1080", label: "4:3 — 1440×1080" },
];

const aspects = [
  { value: "", label: "—" },
  { value: "16:9", label: "16:9" },
  { value: "9:16", label: "9:16" },
  { value: "1:1", label: "1:1" },
  { value: "4:5", label: "4:5" },
  { value: "4:3", label: "4:3" },
];

type Fit = "pad" | "crop" | "stretch";

export default function VideoResize() {
  const m = useMediaFile();
  const job = useJob<OutputFile[]>();
  const [preset, setPreset] = useState("1280x720");
  const [w, setW] = useState(1280);
  const [h, setH] = useState(720);
  const [lock, setLock] = useState(true);
  const [fit, setFit] = useState<Fit>("pad");
  const [padColor, setPadColor] = useState("#000000");
  const [quality, setQuality] = useState<Quality>("high");
  const info = m.info;
  const srcRatio = info?.width && info?.height ? info.width / info.height : 16 / 9;

  useEffect(() => {
    if (preset !== "custom") { const [a, b] = preset.split("x").map(Number); setW(a); setH(b); }
  }, [preset]);

  const applyAspect = (a: string) => {
    if (!a) return;
    const [x, y] = a.split(":").map(Number);
    setPreset("custom");
    setLock(false);
    const base = Math.max(w, h);
    if (x >= y) { setW(even(base)); setH(even((base * y) / x)); } else { setH(even(base)); setW(even((base * x) / y)); }
  };

  const changeW = (v: number) => { setPreset("custom"); setW(v); if (lock && v) setH(even(v / srcRatio)); };
  const changeH = (v: number) => { setPreset("custom"); setH(v); if (lock && v) setW(even(v * srcRatio)); };

  const valid = w >= 16 && h >= 16 && w <= 7680 && h <= 7680;
  const sameRatio = Math.abs(w / h - srcRatio) < 0.01;

  const run = () => job.run(async ({ onProgress, onLoad }) => {
    if (!m.file || !info) return [];
    const W = even(w), H = even(h);
    const color = /^#[0-9a-f]{6}$/i.test(padColor) ? padColor.replace("#", "0x") : "black";
    const vf = sameRatio || fit === "stretch"
      ? `scale=${W}:${H}:flags=lanczos,setsar=1`
      : fit === "pad"
        ? `scale=${W}:${H}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=${color},setsar=1`
        : `scale=${W}:${H}:force_original_aspect_ratio=increase:flags=lanczos,crop=${W}:${H},setsar=1`;
    const outName = `${baseName(m.file.name)}_${W}x${H}.mp4`;
    const { files } = await engine.run({
      label: "Redimensionando",
      inputs: [{ data: m.file, name: m.file.name }],
      duration: info.duration,
      outputs: [outName],
      args: ({ inputs, out }) => ["-i", inputs[0], "-map", "0:v:0", "-map", "0:a:0?", "-vf", vf, ...videoEncodeArgs("mp4", quality), ...audioEncodeArgsForVideo("mp4", 192), ...containerFlags("mp4"), `${out}/${outName}`],
    }, { onProgress, onLoad });
    return files;
  });

  return (
    <>
      <MediaInput m={m} kind="video" disabled={job.running} onChange={job.reset} requireVideo />
      <Section title="2. Nova resolução">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Preset" info={"Tamanhos prontos e comuns (1080p, 720p, Stories, quadrado…). Escolher um preenche largura e altura."} htmlFor="preset"><Select id="preset" value={preset} onChange={setPreset} options={presets} disabled={job.running} /></Field>
          <Field label="Proporção" info={"Ajusta largura e altura para a proporção escolhida, mantendo o lado maior: 16:9 (YouTube, TV), 9:16 (Stories, Reels, TikTok), 1:1 (feed quadrado), 4:5 (feed vertical)."} htmlFor="aspect"><Select id="aspect" value="" onChange={applyAspect} options={aspects} disabled={job.running} /></Field>
          <Field label="Largura" htmlFor="w"><NumberInput id="w" value={w} onChange={changeW} min={16} max={7680} step={2} suffix="px" disabled={job.running} /></Field>
          <Field label="Altura" htmlFor="h"><NumberInput id="h" value={h} onChange={changeH} min={16} max={7680} step={2} suffix="px" disabled={job.running} /></Field>
          <div className="sm:col-span-2"><Checkbox checked={lock} onChange={setLock} label="Manter proporção do original ao editar medidas" disabled={job.running} /></div>
          {!sameRatio && (
            <Field label="Quando a proporção for diferente" hint={fit === "pad" ? "Adiciona barras para caber sem cortar." : fit === "crop" ? "Preenche todo o quadro cortando as bordas." : "Distorce a imagem para caber."}>
              <Segmented value={fit} onChange={setFit} disabled={job.running}
                options={[{ value: "pad", label: "Ajustar (barras)" }, { value: "crop", label: "Preencher (cortar)" }, { value: "stretch", label: "Esticar" }]} />
            </Field>
          )}
          {!sameRatio && fit === "pad" && (
            <Field label="Cor das barras" htmlFor="pc"><input id="pc" type="color" value={padColor} onChange={(e) => setPadColor(e.target.value)} className="h-10 w-20 rounded border border-border bg-surface-2" /></Field>
          )}
          <Field label="Qualidade">
            <Segmented value={quality} onChange={setQuality} disabled={job.running}
              options={[{ value: "high", label: "Alta" }, { value: "medium", label: "Média" }, { value: "low", label: "Baixa" }]} />
          </Field>
        </div>
        {info && <p className="mt-4 text-sm text-muted">Original: {info.width}×{info.height} → Novo: {even(w)}×{even(h)} (dimensões pares, exigidas pelo H.264).</p>}
      </Section>
      <JobStatus job={job} onRun={run} runLabel="Redimensionar" disabled={!mediaReady(m, { video: true }) || !valid} />
      {job.result && <Results items={job.result} originalSize={m.file?.size} />}
    </>
  );
}
