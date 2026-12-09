"use client";
import { useEffect, useMemo, useState } from "react";
import { MediaInput, mediaReady } from "@/components/tool/MediaInput";
import { JobStatus } from "@/components/tool/JobStatus";
import { Results } from "@/components/tool/Results";
import { FileDropzone } from "@/components/tool/FileDropzone";
import { Section } from "@/components/ui/Card";
import { Field, Range, Segmented, TimeInput, Checkbox } from "@/components/ui/Fields";
import { useJob } from "@/hooks/useJob";
import { useMediaFile } from "@/hooks/useMediaFile";
import { useObjectUrl } from "@/hooks/useObjectUrl";
import { engine, type OutputFile } from "@/lib/engine/engine";
import { audioEncodeArgsForVideo, containerFlags, ts, videoEncodeArgs } from "@/lib/engine/presets";
import { baseName } from "@/lib/format";
import { renderTextPng } from "@/lib/image/text";

type Pos = "tl" | "tc" | "tr" | "ml" | "mc" | "mr" | "bl" | "bc" | "br";
const grid: Pos[] = ["tl", "tc", "tr", "ml", "mc", "mr", "bl", "bc", "br"];

export default function VideoWatermark() {
  const m = useMediaFile();
  const job = useJob<OutputFile[]>();
  const [kind, setKind] = useState<"text" | "image">("text");
  const [text, setText] = useState("© Meu Canal");
  const [color, setColor] = useState("#ffffff");
  const [bold, setBold] = useState(true);
  const [shadow, setShadow] = useState(true);
  const [imgFiles, setImgFiles] = useState<File[]>([]);
  const [size, setSize] = useState(20); // % da largura do vídeo
  const [pos, setPos] = useState<Pos>("br");
  const [margin, setMargin] = useState(3); // % da largura
  const [opacity, setOpacity] = useState(80);
  const [whole, setWhole] = useState(true);
  const [tStart, setTStart] = useState(0);
  const [tEnd, setTEnd] = useState(5);
  const info = m.info;
  const imgUrl = useObjectUrl(imgFiles[0]);

  useEffect(() => { if (info) { setTStart(0); setTEnd(info.duration); } }, [info]);

  // PNG da marca (texto renderizado via Canvas ou imagem enviada), em tamanho final
  const W = info?.width ?? 1280, H = info?.height ?? 720;
  const [wmPreview, setWmPreview] = useState<string | null>(null);
  const targetW = Math.max(8, Math.round((W * size) / 100));
  const textOptions = useMemo(() => ({ text, color, bold, shadow, width: targetW }), [text, color, bold, shadow, targetW]);
  useEffect(() => {
    if (kind !== "text" || !text.trim()) { setWmPreview(null); return; }
    let url: string | null = null;
    renderTextPng(textOptions).then((b) => { url = URL.createObjectURL(b.blob); setWmPreview(url); });
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [kind, textOptions, text]);

  const posStyle = (p: Pos): React.CSSProperties => {
    const mg = `${margin}%`;
    const s: React.CSSProperties = { position: "absolute", width: `${size}%`, opacity: opacity / 100 };
    if (p[0] === "t") s.top = mg; else if (p[0] === "b") s.bottom = mg; else { s.top = "50%"; s.transform = "translateY(-50%)"; }
    if (p[1] === "l") s.left = mg; else if (p[1] === "r") s.right = mg; else { s.left = "50%"; s.transform = `${s.transform ?? ""} translateX(-50%)`; }
    return s;
  };

  const run = () => job.run(async ({ onProgress, onLoad }) => {
    if (!m.file || !info) return [];
    let png: Uint8Array;
    if (kind === "text") png = new Uint8Array(await (await renderTextPng(textOptions)).blob.arrayBuffer());
    else {
      if (!imgFiles[0]) throw new Error("Selecione a imagem da marca d'água.");
      png = new Uint8Array(await imgFiles[0].arrayBuffer());
    }
    const mx = Math.round((W * margin) / 100);
    const x = pos[1] === "l" ? `${mx}` : pos[1] === "r" ? `main_w-overlay_w-${mx}` : "(main_w-overlay_w)/2";
    const y = pos[0] === "t" ? `${mx}` : pos[0] === "b" ? `main_h-overlay_h-${mx}` : "(main_h-overlay_h)/2";
    const enable = whole ? "" : `:enable='between(t,${ts(tStart)},${ts(tEnd)})'`;
    const scale = kind === "image" ? `scale=${targetW}:-1,` : "";
    const filter = `[1:v]${scale}format=rgba,colorchannelmixer=aa=${(opacity / 100).toFixed(2)}[wm];[0:v][wm]overlay=${x}:${y}${enable}:format=auto,format=yuv420p[v]`;
    const wmName = kind === "image" ? `wm.${(imgFiles[0].name.split(".").pop() || "png").toLowerCase().replace(/[^a-z0-9]/g, "")}` : "wm.png";
    const outName = `${baseName(m.file.name)}_marca.mp4`;
    const { files } = await engine.run({
      label: "Aplicando marca d'água",
      inputs: [{ data: m.file, name: m.file.name }],
      extraFiles: [{ name: wmName, data: png }],
      duration: info.duration,
      outputs: [outName],
      args: ({ inputs, out, extra }) => ["-i", inputs[0], "-i", `${extra}/${wmName}`, "-filter_complex", filter, "-map", "[v]", "-map", "0:a:0?",
        ...videoEncodeArgs("mp4", "high"), "-c:a", "copy", ...containerFlags("mp4"), `${out}/${outName}`],
    }, { onProgress, onLoad });
    return files;
  });

  const previewSrc = kind === "text" ? wmPreview : imgUrl;

  return (
    <>
      <MediaInput m={m} kind="video" disabled={job.running} onChange={job.reset} requireVideo />
      <Section title="2. Marca d'água">
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-5">
            <Segmented value={kind} onChange={setKind} disabled={job.running} options={[{ value: "text", label: "Texto" }, { value: "image", label: "Imagem / logo" }]} />
            {kind === "text" ? (
              <>
                <Field label="Texto" htmlFor="wt"><input id="wt" className="field" value={text} maxLength={120} onChange={(e) => setText(e.target.value)} disabled={job.running} /></Field>
                <div className="flex flex-wrap items-center gap-5">
                  <label className="flex items-center gap-2 text-sm">Cor <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-8 w-12 rounded border border-border" /></label>
                  <Checkbox checked={bold} onChange={setBold} label="Negrito" />
                  <Checkbox checked={shadow} onChange={setShadow} label="Sombra" />
                </div>
              </>
            ) : (
              <FileDropzone kind="image" files={imgFiles} onFiles={setImgFiles} compact label="Selecione a imagem (PNG com transparência é o ideal)" disabled={job.running} />
            )}
            <Field label="Tamanho (largura relativa ao vídeo)" htmlFor="ws"><Range id="ws" value={size} onChange={setSize} min={3} max={80} format={(v) => `${v}%`} disabled={job.running} /></Field>
            <Field label="Transparência (opacidade)" htmlFor="wo"><Range id="wo" value={opacity} onChange={setOpacity} min={5} max={100} format={(v) => `${v}%`} disabled={job.running} /></Field>
            <Field label="Margem" htmlFor="wm"><Range id="wm" value={margin} onChange={setMargin} min={0} max={20} format={(v) => `${v}%`} disabled={job.running} /></Field>
            <Field label="Posição">
              <div className="grid w-36 grid-cols-3 gap-1" role="radiogroup" aria-label="Posição">
                {grid.map((p) => (
                  <button key={p} type="button" role="radio" aria-checked={pos === p} aria-label={p} onClick={() => setPos(p)}
                    className={`h-10 rounded border ${pos === p ? "border-brand bg-brand/30" : "border-border bg-surface-2 hover:border-brand/60"}`} />
                ))}
              </div>
            </Field>
            <Checkbox checked={whole} onChange={setWhole} label="Exibir durante todo o vídeo" disabled={job.running} />
            {!whole && info && (
              <div className="grid grid-cols-2 gap-4">
                <Field label="Exibir de" htmlFor="ws1"><TimeInput id="ws1" value={tStart} max={info.duration} onChange={setTStart} /></Field>
                <Field label="até" htmlFor="ws2"><TimeInput id="ws2" value={tEnd} max={info.duration} onChange={setTEnd} /></Field>
              </div>
            )}
          </div>
          <div>
            <p className="mb-2 text-sm font-medium">Pré-visualização</p>
            <div className="relative overflow-hidden rounded-lg bg-black" style={{ aspectRatio: `${W}/${H}` }}>
              {m.url && <video src={m.url} className="absolute inset-0 h-full w-full" muted playsInline preload="auto" onLoadedData={(e) => { e.currentTarget.currentTime = 0.5; }} />}
              {previewSrc && <img src={previewSrc} alt="" style={posStyle(pos)} />}
            </div>
          </div>
        </div>
      </Section>
      <JobStatus job={job} onRun={run} runLabel="Aplicar marca d'água" disabled={!mediaReady(m, { video: true }) || (kind === "text" ? !text.trim() : !imgFiles[0])} />
      {job.result && <Results items={job.result} />}
    </>
  );
}
