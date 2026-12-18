"use client";
import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, GripVertical, X, Loader2 } from "lucide-react";
import { FileDropzone } from "@/components/tool/FileDropzone";
import { JobStatus } from "@/components/tool/JobStatus";
import { Results } from "@/components/tool/Results";
import { Section } from "@/components/ui/Card";
import { Field, Select, Segmented } from "@/components/ui/Fields";
import { useJob } from "@/hooks/useJob";
import { engine, type OutputFile } from "@/lib/engine/engine";
import { probe, summarize, type MediaSummary } from "@/lib/engine/probe";
import { audioEncodeArgsForVideo, containerFlags, even, videoEncodeArgs } from "@/lib/engine/presets";
import { extOf, formatBytes, formatDuration } from "@/lib/format";
import { limits } from "@/config/limits";
import { toUserMessage } from "@/lib/errors";

interface Item { id: string; file: File; info?: MediaSummary; error?: string }

function compatible(items: Item[]): boolean {
  if (items.length < 2 || items.some((i) => !i.info)) return false;
  const a = items[0].info!;
  const ext = extOf(items[0].file.name);
  return items.every(({ info: b, file }) => b && extOf(file.name) === ext && b.videoCodec === a.videoCodec && b.width === a.width && b.height === a.height
    && Math.abs((b.fps ?? 0) - (a.fps ?? 0)) < 0.01 && b.hasAudio === a.hasAudio && b.audioCodec === a.audioCodec && b.sampleRate === a.sampleRate && b.audioChannels === a.audioChannels);
}

export default function VideoMerge() {
  const [items, setItems] = useState<Item[]>([]);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [mode, setMode] = useState<"auto" | "reencode">("auto");
  const [res, setRes] = useState<string>("first");
  const [fps, setFps] = useState<number>(30);
  const job = useJob<OutputFile[]>();

  // Analisa cada vídeo novo (em fila, no motor compartilhado)
  useEffect(() => {
    const pending = items.filter((i) => !i.info && !i.error);
    if (!pending.length) return;
    let alive = true;
    (async () => {
      for (const it of pending) {
        try {
          const info = summarize(await probe(it.file, it.file.name));
          if (!info.hasVideo) throw new Error("sem faixa de vídeo");
          if (alive) setItems((cur) => cur.map((c) => (c.id === it.id ? { ...c, info } : c)));
        } catch (e) {
          if (alive) setItems((cur) => cur.map((c) => (c.id === it.id ? { ...c, error: toUserMessage(e) } : c)));
        }
      }
    })();
    return () => { alive = false; };
  }, [items]);

  const valid = items.filter((i) => i.info);
  const canCopy = compatible(items);
  const willCopy = mode === "auto" && canCopy;
  const totalDur = valid.reduce((s, i) => s + (i.info?.duration ?? 0), 0);
  const totalSize = items.reduce((s, i) => s + i.file.size, 0);

  const move = (from: number, to: number) => setItems((cur) => {
    if (to < 0 || to >= cur.length) return cur;
    const n = [...cur];
    const [x] = n.splice(from, 1);
    n.splice(to, 0, x);
    return n;
  });

  const run = () => job.run(async ({ onProgress, onLoad }) => {
    const list = items.filter((i) => i.info);
    if (list.length < 2) throw new Error("Adicione pelo menos dois vídeos válidos.");
    if (willCopy) {
      const ext = extOf(list[0].file.name) || "mp4";
      const outName = `videos_unidos.${ext}`;
      const { files } = await engine.run({
        label: "Unindo sem recodificar",
        inputs: list.map((i) => ({ data: i.file, name: i.file.name })),
        extraFiles: ({ inputs }) => [{ name: "list.txt", data: inputs.map((p) => `file '${p}'`).join("\n") }],
        duration: totalDur,
        outputs: [outName],
        args: ({ out, extra }) => ["-f", "concat", "-safe", "0", "-i", `${extra}/list.txt`, "-c", "copy", ...containerFlags(ext), `${out}/${outName}`],
      }, { onProgress, onLoad });
      return files;
    }
    const first = list[0].info!;
    const [W, H] = res === "first" ? [even(first.width ?? 1280), even(first.height ?? 720)] : res.split("x").map(Number);
    const parts: string[] = [];
    const labels: string[] = [];
    list.forEach((it, i) => {
      parts.push(`[${i}:v:0]scale=${W}:${H}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${fps},format=yuv420p[v${i}]`);
      if (it.info!.hasAudio) parts.push(`[${i}:a:0]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo[a${i}]`);
      else parts.push(`anullsrc=r=48000:cl=stereo,atrim=duration=${it.info!.duration.toFixed(3)},aformat=sample_fmts=fltp[a${i}]`);
      labels.push(`[v${i}][a${i}]`);
    });
    const filter = `${parts.join(";")};${labels.join("")}concat=n=${list.length}:v=1:a=1[v][a]`;
    const outName = "videos_unidos.mp4";
    const { files } = await engine.run({
      label: "Normalizando e unindo vídeos",
      inputs: list.map((i) => ({ data: i.file, name: i.file.name })),
      duration: totalDur,
      outputs: [outName],
      args: ({ inputs, out }) => [...inputs.flatMap((p) => ["-i", p]), "-filter_complex", filter, "-map", "[v]", "-map", "[a]",
        ...videoEncodeArgs("mp4", "high"), ...audioEncodeArgsForVideo("mp4", 192), ...containerFlags("mp4"), `${out}/${outName}`],
    }, { onProgress, onLoad });
    return files;
  });

  return (
    <>
      <Section title="1. Vídeos">
        <FileDropzone kind="video" multiple maxFiles={limits.maxMergeFiles} files={items.map((i) => i.file)} disabled={job.running}
          onFiles={(fs) => {
            job.reset();
            setItems((cur) => {
              const kept = cur.filter((c) => fs.includes(c.file));
              const added = fs.filter((f) => !cur.some((c) => c.file === f)).map((file) => ({ id: crypto.randomUUID(), file }));
              return [...kept, ...added];
            });
          }} label="Adicione os vídeos que deseja unir" />
      </Section>
      {items.length > 0 && (
        <Section title="2. Ordem (arraste ou use as setas)">
          <ol className="space-y-2">
            {items.map((it, i) => (
              <li key={it.id} draggable={!job.running}
                onDragStart={() => setDragIdx(i)} onDragOver={(e) => e.preventDefault()}
                onDrop={() => { if (dragIdx !== null) move(dragIdx, i); setDragIdx(null); }}
                className="flex items-center gap-3 rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm">
                <GripVertical size={16} className="cursor-grab text-muted" />
                <span className="w-6 text-muted">{i + 1}.</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{it.file.name}</span>
                  <span className="text-xs text-muted">
                    {it.error ? <span className="text-danger">{it.error}</span> : it.info
                      ? `${formatDuration(it.info.duration)} · ${it.info.width}×${it.info.height} · ${it.info.fps?.toFixed(2)} fps · ${it.info.videoCodec}${it.info.hasAudio ? ` + ${it.info.audioCodec}` : " · sem áudio"} · ${formatBytes(it.file.size)}`
                      : <span className="inline-flex items-center gap-1"><Loader2 size={12} className="animate-spin" /> analisando…</span>}
                  </span>
                </span>
                <button type="button" aria-label="Mover para cima" onClick={() => move(i, i - 1)} disabled={job.running || i === 0} className="rounded p-1 text-muted hover:text-text disabled:opacity-30"><ArrowUp size={16} /></button>
                <button type="button" aria-label="Mover para baixo" onClick={() => move(i, i + 1)} disabled={job.running || i === items.length - 1} className="rounded p-1 text-muted hover:text-text disabled:opacity-30"><ArrowDown size={16} /></button>
                <button type="button" aria-label="Remover" onClick={() => setItems((c) => c.filter((x) => x.id !== it.id))} disabled={job.running} className="rounded p-1 text-muted hover:text-danger"><X size={16} /></button>
              </li>
            ))}
          </ol>
          <p className="mt-3 text-sm text-muted">Total: {formatDuration(totalDur)} · {formatBytes(totalSize)}</p>
        </Section>
      )}
      <Section title="3. Configurações">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Modo" hint={canCopy ? "Os vídeos são compatíveis (mesmo codec, resolução e FPS): no modo automático serão unidos sem recodificar, sem perda e rapidamente." : "Os vídeos diferem em codec, resolução, FPS ou áudio: serão normalizados e recodificados."}>
            <Segmented value={mode} onChange={setMode} disabled={job.running} options={[{ value: "auto", label: "Automático" }, { value: "reencode", label: "Sempre recodificar" }]} />
          </Field>
          {!willCopy && (
            <>
              <Field label="Resolução final" info={"Tamanho do vídeo final. Vídeos de tamanhos diferentes são ajustados a ela, com faixas pretas quando a proporção não bate."} htmlFor="mres">
                <Select id="mres" value={res} onChange={setRes} disabled={job.running}
                  options={[{ value: "first", label: "Igual ao primeiro vídeo" }, { value: "1920x1080", label: "1920×1080" }, { value: "1280x720", label: "1280×720" }, { value: "1080x1920", label: "1080×1920 (vertical)" }, { value: "854x480", label: "854×480" }]} />
              </Field>
              <Field label="FPS final" info={"Quadros por segundo do vídeo final. 30 é o comum; 24 dá aspecto de cinema; 60 deixa movimentos mais suaves (e o arquivo maior)."} htmlFor="mfps">
                <Select id="mfps" value={fps} onChange={setFps} disabled={job.running} options={[24, 25, 30, 50, 60].map((v) => ({ value: v, label: `${v} fps` }))} />
              </Field>
            </>
          )}
        </div>
      </Section>
      <JobStatus job={job} onRun={run} runLabel="Unir vídeos" disabled={valid.length < 2 || items.some((i) => !i.info && !i.error)} />
      {job.result && <Results items={job.result} />}
    </>
  );
}
