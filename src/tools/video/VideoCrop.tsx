"use client";
import { useEffect, useState } from "react";
import { MediaInput, mediaReady } from "@/components/tool/MediaInput";
import { JobStatus } from "@/components/tool/JobStatus";
import { Results } from "@/components/tool/Results";
import { CropBox, type Rect } from "@/components/tool/CropBox";
import { PreviewNote } from "@/components/tool/NotPlayable";
import { Section } from "@/components/ui/Card";
import { Field, NumberInput, Segmented } from "@/components/ui/Fields";
import { useJob } from "@/hooks/useJob";
import { useMediaFile } from "@/hooks/useMediaFile";
import { engine, type OutputFile } from "@/lib/engine/engine";
import { audioEncodeArgsForVideo, containerFlags, even, videoEncodeArgs } from "@/lib/engine/presets";
import { baseName, clamp } from "@/lib/format";

const ratios = [
  { value: "free", label: "Livre" }, { value: "16:9", label: "16:9" }, { value: "9:16", label: "9:16" },
  { value: "1:1", label: "1:1" }, { value: "4:5", label: "4:5" }, { value: "4:3", label: "4:3" },
];

export default function VideoCrop() {
  const m = useMediaFile();
  const job = useJob<OutputFile[]>();
  const info = m.info;
  const W = info?.width ?? 0, H = info?.height ?? 0;
  const [ratio, setRatio] = useState("free");
  const [rect, setRect] = useState<Rect>({ x: 0, y: 0, w: 0, h: 0 });

  const r = ratio === "free" ? undefined : (() => { const [a, b] = ratio.split(":").map(Number); return a / b; })();

  useEffect(() => {
    if (!W || !H) return;
    if (!r) { setRect({ x: Math.round(W * 0.1), y: Math.round(H * 0.1), w: Math.round(W * 0.8), h: Math.round(H * 0.8) }); return; }
    let w = W, h = W / r;
    if (h > H) { h = H; w = H * r; }
    setRect({ x: Math.round((W - w) / 2), y: Math.round((H - h) / 2), w: Math.round(w), h: Math.round(h) });
  }, [W, H, r]);

  const setNum = (k: keyof Rect) => (v: number) => {
    if (!Number.isFinite(v)) return;
    const n = { ...rect, [k]: Math.round(v) };
    n.x = clamp(n.x, 0, W - 16); n.y = clamp(n.y, 0, H - 16);
    n.w = clamp(n.w, 16, W - n.x); n.h = clamp(n.h, 16, H - n.y);
    setRect(n);
  };

  const run = () => job.run(async ({ onProgress, onLoad }) => {
    if (!m.file || !info) return [];
    const cw = even(rect.w) > W - rect.x ? even(rect.w) - 2 : even(rect.w);
    const ch = even(rect.h) > H - rect.y ? even(rect.h) - 2 : even(rect.h);
    const outName = `${baseName(m.file.name)}_recortado.mp4`;
    const { files } = await engine.run({
      label: "Recortando enquadramento",
      inputs: [{ data: m.file, name: m.file.name }],
      duration: info.duration,
      outputs: [outName],
      args: ({ inputs, out }) => ["-i", inputs[0], "-map", "0:v:0", "-map", "0:a:0?", "-vf", `crop=${cw}:${ch}:${rect.x}:${rect.y},setsar=1`,
        ...videoEncodeArgs("mp4", "high"), ...audioEncodeArgsForVideo("mp4", 192), ...containerFlags("mp4"), `${out}/${outName}`],
    }, { onProgress, onLoad });
    return files;
  });

  return (
    <>
      <MediaInput m={m} kind="video" disabled={job.running} onChange={job.reset} requireVideo />
      {info?.hasVideo && m.url && (
        <Section title="2. Área de recorte">
          <div className="space-y-4">
            <Segmented value={ratio} onChange={setRatio} options={ratios} disabled={job.running} ariaLabel="Proporção" />
            <div className="mx-auto max-w-3xl">
              <CropBox W={W} H={H} rect={rect} onChange={setRect} ratio={r}>
                <video src={m.url} className="block w-full bg-black" muted playsInline controls={false} preload="auto"
                  style={{ aspectRatio: `${W}/${H}` }} onLoadedData={(e) => { e.currentTarget.currentTime = Math.min(1, (info.duration || 2) / 2); }} />
              </CropBox>
            </div>
            <PreviewNote />
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Field label="X" info={"Distância, em pixels, da borda esquerda do vídeo até o início do recorte."} htmlFor="cx"><NumberInput id="cx" value={rect.x} onChange={setNum("x")} min={0} max={W} disabled={job.running} /></Field>
              <Field label="Y" info={"Distância, em pixels, do topo do vídeo até o início do recorte."} htmlFor="cy"><NumberInput id="cy" value={rect.y} onChange={setNum("y")} min={0} max={H} disabled={job.running} /></Field>
              <Field label="Largura" htmlFor="cw"><NumberInput id="cw" value={rect.w} onChange={setNum("w")} min={16} max={W} disabled={job.running || !!r} /></Field>
              <Field label="Altura" htmlFor="ch"><NumberInput id="ch" value={rect.h} onChange={setNum("h")} min={16} max={H} disabled={job.running || !!r} /></Field>
            </div>
            <p className="text-sm text-muted">Resultado: {even(rect.w)}×{even(rect.h)} px (original {W}×{H}).</p>
          </div>
        </Section>
      )}
      <JobStatus job={job} onRun={run} runLabel="Recortar" disabled={!mediaReady(m, { video: true }) || rect.w < 16} />
      {job.result && <Results items={job.result} />}
    </>
  );
}
