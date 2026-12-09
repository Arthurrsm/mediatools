"use client";
import { useEffect, useState } from "react";
import { MediaInput } from "@/components/tool/MediaInput";
import { JobStatus } from "@/components/tool/JobStatus";
import { Results } from "@/components/tool/Results";
import { Section } from "@/components/ui/Card";
import { Field, Segmented } from "@/components/ui/Fields";
import { useJob } from "@/hooks/useJob";
import { useMediaFile } from "@/hooks/useMediaFile";
import { engine, type OutputFile } from "@/lib/engine/engine";
import { baseName } from "@/lib/format";

const textCodecs = new Set(["subrip", "srt", "ass", "ssa", "webvtt", "mov_text", "text", "microdvd", "subviewer", "jacosub", "sami", "realtext", "stl", "eia_608", "mpl2", "pjs", "vplayer"]);
const bitmapCodecs: Record<string, string> = { hdmv_pgs_subtitle: "PGS (Blu-ray)", dvd_subtitle: "VobSub (DVD)", dvb_subtitle: "DVB", xsub: "XSUB" };

type OutFmt = "srt" | "vtt" | "ass";

export default function SubtitleExtract() {
  const m = useMediaFile();
  const job = useJob<OutputFile[]>();
  const [selected, setSelected] = useState<number[]>([]);
  const [fmt, setFmt] = useState<OutFmt>("srt");
  const streams = m.info?.subtitleStreams ?? [];

  useEffect(() => { setSelected(streams.filter((s) => textCodecs.has(s.codec_name ?? "")).map((s) => s.index)); }, [m.info]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = () => job.run(async ({ onProgress, onLoad }) => {
    if (!m.file || !m.info) return [];
    const base = baseName(m.file.name);
    const chosen = streams.filter((s) => selected.includes(s.index));
    const codec = fmt === "srt" ? "srt" : fmt === "vtt" ? "webvtt" : "ass";
    const names = chosen.map((s, i) => `${base}.${s.tags?.language ?? `faixa${i + 1}`}${s.tags?.title ? `.${s.tags.title.replace(/[^\p{L}\p{N}_-]/gu, "_").slice(0, 30)}` : ""}.${s.index}.${fmt}`);
    // Uma única passada extrai todas as faixas selecionadas
    const { files } = await engine.run({
      label: "Extraindo legendas", inputs: [{ data: m.file, name: m.file.name }], duration: m.info.duration, outputs: names,
      args: ({ inputs, out }) => ["-i", inputs[0], ...chosen.flatMap((s, i) => ["-map", `0:${s.index}`, "-c:s", codec, `${out}/${names[i]}`])],
    }, { onProgress, onLoad });
    return files;
  });

  return (
    <>
      <MediaInput m={m} kind="video" disabled={job.running} onChange={job.reset} />
      {m.info && (
        <Section title="2. Faixas de legenda encontradas">
          {streams.length === 0 ? (
            <p className="text-sm text-muted" data-testid="no-subs">Nenhuma faixa de legenda embutida foi encontrada neste arquivo. Legendas “queimadas” na imagem não podem ser extraídas (use o Gerador automático para transcrever o áudio).</p>
          ) : (
            <ul className="space-y-2">
              {streams.map((s) => {
                const bitmap = bitmapCodecs[s.codec_name ?? ""];
                const ok = textCodecs.has(s.codec_name ?? "");
                return (
                  <li key={s.index} className="flex items-center gap-3 rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm">
                    <input type="checkbox" className="h-4 w-4 accent-[var(--brand)]" disabled={!ok || job.running} checked={selected.includes(s.index)}
                      onChange={(e) => setSelected((cur) => (e.target.checked ? [...cur, s.index] : cur.filter((x) => x !== s.index)))} aria-label={`Selecionar faixa ${s.index}`} />
                    <span className="flex-1">
                      <span className="font-medium">Faixa #{s.index}</span> · {s.tags?.language ?? "idioma não informado"} {s.tags?.title ? `· “${s.tags.title}”` : ""}
                      <span className="block text-xs text-muted">{s.codec_long_name ?? s.codec_name}{s.disposition?.default ? " · padrão" : ""}{s.disposition?.forced ? " · forçada" : ""}</span>
                      {bitmap && <span className="block text-xs text-warning">Legenda em imagem ({bitmap}): não é possível converter em texto sem OCR.</span>}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          {streams.length > 0 && (
            <div className="mt-5"><Field label="Formato de saída"><Segmented value={fmt} onChange={setFmt} disabled={job.running} options={[{ value: "srt", label: "SRT" }, { value: "vtt", label: "VTT" }, { value: "ass", label: "ASS" }]} /></Field></div>
          )}
        </Section>
      )}
      <JobStatus job={job} onRun={run} runLabel="Extrair legendas" disabled={!m.info || selected.length === 0} />
      {job.result && <Results items={job.result} preview={false} zipName="legendas.zip" />}
    </>
  );
}
