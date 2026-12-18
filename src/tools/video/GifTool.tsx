"use client";
import { useEffect, useState } from "react";
import { MediaInput, mediaReady } from "@/components/tool/MediaInput";
import { JobStatus } from "@/components/tool/JobStatus";
import { Results } from "@/components/tool/Results";
import { TrimEditor } from "@/components/tool/TrimEditor";
import { Section } from "@/components/ui/Card";
import { Field, NumberInput, Range, Segmented, Select, TimeInput, Checkbox } from "@/components/ui/Fields";
import { useJob } from "@/hooks/useJob";
import { useMediaFile } from "@/hooks/useMediaFile";
import { useVideoThumbs } from "@/hooks/useVideoThumbs";
import { engine, type OutputFile } from "@/lib/engine/engine";
import { ts } from "@/lib/engine/presets";
import { baseName, formatBytes } from "@/lib/format";

type GifQuality = "high" | "medium" | "low";
const MAX_GIF_SECONDS = 60;

/**
 * Motor compartilhado das ferramentas "Vídeo para GIF" (campos de início/fim)
 * e "GIF por trecho" (timeline + duração + pré-visualização).
 */
export default function GifTool({ variant }: { variant: "convert" | "segment" }) {
  const m = useMediaFile();
  const job = useJob<OutputFile[]>();
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(5);
  const [fps, setFps] = useState(12);
  const [width, setWidth] = useState(480);
  const [quality, setQuality] = useState<GifQuality>("high");
  const [loop, setLoop] = useState(true);
  const info = m.info;
  const thumbs = useVideoThumbs(variant === "segment" ? m.url : null, info?.duration ?? 0);

  useEffect(() => {
    if (info) { setStart(0); setEnd(Math.min(info.duration, variant === "segment" ? 4 : 6)); }
  }, [info, variant]);

  const len = Math.max(0, end - start);
  const outH = info?.width && info?.height ? Math.round((width / info.width) * info.height) : 0;
  // Estimativa grosseira para o usuário (GIF ~ 0.15 a 0.6 bytes/pixel/quadro)
  const est = len * fps * width * outH * ({ high: 0.35, medium: 0.22, low: 0.12 }[quality]);

  const run = () => job.run(async ({ onProgress, onLoad }) => {
    if (!m.file || !info) return [];
    const colors = { high: 256, medium: 128, low: 64 }[quality];
    const dither = { high: "sierra2_4a", medium: "bayer:bayer_scale=3", low: "bayer:bayer_scale=5" }[quality];
    const filter = `fps=${fps},scale=${width}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=${colors}:stats_mode=diff[p];[b][p]paletteuse=dither=${dither}:diff_mode=rectangle`;
    const outName = `${baseName(m.file.name)}.gif`;
    const { files } = await engine.run({
      label: "Gerando GIF com paleta otimizada",
      inputs: [{ data: m.file, name: m.file.name }],
      duration: len,
      outputs: [outName],
      args: ({ inputs, out }) => ["-ss", ts(start), "-t", ts(len), "-i", inputs[0], "-filter_complex", filter, "-loop", loop ? "0" : "-1", `${out}/${outName}`],
    }, { onProgress, onLoad });
    return files;
  });

  return (
    <>
      <MediaInput m={m} kind="video" disabled={job.running} onChange={job.reset} requireVideo />
      {info && (
        <Section title="2. Trecho do vídeo">
          {variant === "segment" ? (
            <div className="space-y-4">
              <TrimEditor src={m.url} kind="video" duration={info.duration} start={start} end={end} thumbs={thumbs}
                maxLength={MAX_GIF_SECONDS} onChange={(s, e) => { setStart(s); setEnd(e); }} disabled={job.running} />
              <Field label="Duração do GIF" htmlFor="gdur" hint={`Ajusta o fim a partir do início (máximo ${MAX_GIF_SECONDS} s).`}>
                <NumberInput id="gdur" value={Number(len.toFixed(2))} min={0.2} max={MAX_GIF_SECONDS} step={0.1} suffix="segundos" disabled={job.running}
                  onChange={(v) => { if (v > 0) setEnd(Math.min(info.duration, start + Math.min(v, MAX_GIF_SECONDS))); }} />
              </Field>
            </div>
          ) : (
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="Início" htmlFor="gs"><TimeInput id="gs" value={start} max={info.duration} onChange={(v) => setStart(Math.min(v, end - 0.1))} disabled={job.running} /></Field>
              <Field label="Fim" htmlFor="ge"><TimeInput id="ge" value={end} max={info.duration} onChange={(v) => setEnd(Math.max(v, start + 0.1))} disabled={job.running} /></Field>
              {len > MAX_GIF_SECONDS && <p className="text-sm text-danger sm:col-span-2">GIFs longos ficam enormes. Use no máximo {MAX_GIF_SECONDS} segundos.</p>}
            </div>
          )}
        </Section>
      )}
      <Section title={info ? "3. Configurações do GIF" : "2. Configurações do GIF"}>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Quadros por segundo (FPS)" info={"Quantas imagens por segundo o GIF mostra. 10–15 já fica fluido e mantém o arquivo leve; 24–30 é mais suave, mas bem mais pesado."} htmlFor="fps"><Range id="fps" value={fps} onChange={setFps} min={5} max={30} disabled={job.running} format={(v) => `${v} fps`} /></Field>
          <Field label="Largura" htmlFor="gw">
            <Select id="gw" value={width} onChange={setWidth} disabled={job.running}
              options={[240, 320, 400, 480, 600, 720, 800, 1080].map((v) => ({ value: v, label: `${v}px${info?.width === v ? " (original)" : ""}` }))} />
          </Field>
          <Field label="Qualidade" hint="Alta usa 256 cores com difusão de erro; baixa usa menos cores e gera arquivo menor.">
            <Segmented value={quality} onChange={setQuality} disabled={job.running}
              options={[{ value: "high", label: "Alta" }, { value: "medium", label: "Média" }, { value: "low", label: "Baixa" }]} />
          </Field>
          <div className="flex items-end"><Checkbox checked={loop} onChange={setLoop} label="Repetir em loop infinito" disabled={job.running} /></div>
        </div>
        {info && <p className="mt-4 text-sm text-muted">Saída: {width}×{outH}px · {len.toFixed(1)} s · {Math.round(len * fps)} quadros · tamanho estimado ~{formatBytes(est)}</p>}
      </Section>
      <JobStatus job={job} onRun={run} runLabel={variant === "segment" ? "Criar e pré-visualizar GIF" : "Converter para GIF"}
        disabled={!mediaReady(m, { video: true }) || len < 0.1 || len > MAX_GIF_SECONDS} />
      {job.result && <Results items={job.result} title="GIF gerado (pré-visualização)" />}
    </>
  );
}
