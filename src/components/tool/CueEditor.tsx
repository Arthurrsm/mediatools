"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2, Merge, Flag, ArrowDownUp, Download } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Field, NumberInput, Select, TimeInput } from "@/components/ui/Fields";
import { Section } from "@/components/ui/Card";
import { subFormats, subtitleBlob, validateCues, shiftCues, type Cue, type SubFormat } from "@/lib/subtitles";
import { downloadBlob } from "@/lib/files";
import { clamp, formatTimecode } from "@/lib/format";

interface Props {
  cues: Cue[];
  onChange: (c: Cue[]) => void;
  mediaUrl?: string | null;
  mediaKind?: "video" | "audio";
  duration?: number;
  baseName: string;
}

/** Editor de legendas compartilhado (Editor e Gerador automático). */
export function CueEditor({ cues, onChange, mediaUrl, mediaKind = "video", duration, baseName }: Props) {
  const mediaRef = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  const [now, setNow] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const [fmt, setFmt] = useState<SubFormat>("srt");
  const [shift, setShift] = useState(0);
  const total = Math.max(duration ?? 0, cues.at(-1)?.end ?? 0, 1);
  const issues = useMemo(() => validateCues(cues), [cues]);
  const activeIdx = cues.findIndex((c) => now >= c.start && now < c.end);

  useEffect(() => {
    const m = mediaRef.current;
    if (!m) return;
    const on = () => setNow(m.currentTime);
    m.addEventListener("timeupdate", on);
    return () => m.removeEventListener("timeupdate", on);
  }, [mediaUrl]);

  const update = (i: number, patch: Partial<Cue>) => onChange(cues.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  const remove = (i: number) => onChange(cues.filter((_, j) => j !== i));
  const insertAfter = (i: number) => {
    const prev = cues[i];
    const start = prev ? prev.end + 0.05 : now;
    const n = [...cues];
    n.splice(i + 1, 0, { start, end: start + 2, text: "Novo texto" });
    onChange(n);
    setSelected(i + 1);
  };
  const mergeNext = (i: number) => {
    if (i >= cues.length - 1) return;
    const a = cues[i], b = cues[i + 1];
    const n = [...cues];
    n.splice(i, 2, { start: a.start, end: b.end, text: `${a.text}\n${b.text}` });
    onChange(n);
  };
  const swap = (i: number, j: number) => {
    if (j < 0 || j >= cues.length) return;
    const n = [...cues];
    [n[i], n[j]] = [n[j], n[i]];
    onChange(n);
  };
  const seek = (t: number) => { if (mediaRef.current) { mediaRef.current.currentTime = t; } setNow(t); };

  return (
    <>
      {mediaUrl && (
        <Section title="Pré-visualização sincronizada">
          <div className="relative">
            {mediaKind === "video"
              ? <video ref={mediaRef} src={mediaUrl} controls className="max-h-[420px] w-full rounded-lg bg-black" playsInline />
              : <audio ref={mediaRef} src={mediaUrl} controls className="w-full" />}
            {activeIdx >= 0 && (
              <div className={`pointer-events-none ${mediaKind === "video" ? "absolute inset-x-0 bottom-14" : "mt-3"} flex justify-center px-4`}>
                <span className="whitespace-pre-line rounded bg-black/75 px-3 py-1 text-center text-lg text-white" data-testid="live-cue">{cues[activeIdx].text.replace(/<[^>]+>/g, "")}</span>
              </div>
            )}
          </div>
        </Section>
      )}

      <Section title={`Timeline (${cues.length} blocos)`}>
        <div className="relative h-14 cursor-pointer overflow-hidden rounded-lg border border-border bg-surface-2"
          onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); seek(clamp(((e.clientX - r.left) / r.width) * total, 0, total)); }}>
          {cues.map((c, i) => (
            <button key={i} type="button" title={c.text}
              onClick={(e) => { e.stopPropagation(); setSelected(i); seek(c.start); document.getElementById(`cue-${i}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }}
              className={`absolute top-2 h-10 overflow-hidden rounded border text-left text-[10px] leading-tight ${i === selected ? "border-brand bg-brand/40" : i === activeIdx ? "border-accent bg-accent/30" : "border-border bg-surface"}`}
              style={{ left: `${(c.start / total) * 100}%`, width: `${Math.max(0.3, ((c.end - c.start) / total) * 100)}%` }}>
              <span className="px-1">{c.text.slice(0, 40)}</span>
            </button>
          ))}
          <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-text" style={{ left: `${(clamp(now, 0, total) / total) * 100}%` }} />
        </div>
        <p className="mt-1 text-xs text-muted">Clique na timeline para navegar e nos blocos para selecioná-los. Posição atual: {formatTimecode(now)}</p>
      </Section>

      <Section title="Blocos" actions={
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={() => onChange([...cues].sort((a, b) => a.start - b.start))}><ArrowDownUp size={14} /> Ordenar por tempo</Button>
          <Button variant="secondary" size="sm" onClick={() => insertAfter(cues.length - 1)}><Plus size={14} /> Adicionar</Button>
        </div>
      }>
        {issues.length > 0 && (
          <details className="mb-3 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">
            <summary className="cursor-pointer">{issues.length} aviso(s) de consistência</summary>
            <ul className="mt-2 list-disc pl-5 text-xs">{issues.slice(0, 50).map((x) => <li key={x}>{x}</li>)}</ul>
          </details>
        )}
        <ol className="max-h-[560px] space-y-2 overflow-y-auto pr-1">
          {cues.map((c, i) => (
            <li key={i} id={`cue-${i}`} onClick={() => setSelected(i)}
              className={`rounded-lg border p-3 ${i === selected ? "border-brand" : i === activeIdx ? "border-accent" : "border-border"} bg-surface-2`}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="w-8 text-xs text-muted">#{i + 1}</span>
                <div className="w-36"><TimeInput value={c.start} onChange={(v) => update(i, { start: v })} /></div>
                {mediaUrl && <button type="button" title="Início = posição do player" aria-label="Definir início pela posição do player" onClick={() => update(i, { start: now })} className="rounded p-1 text-muted hover:text-brand"><Flag size={14} /></button>}
                <span className="text-muted">→</span>
                <div className="w-36"><TimeInput value={c.end} onChange={(v) => update(i, { end: v })} /></div>
                {mediaUrl && <button type="button" title="Fim = posição do player" aria-label="Definir fim pela posição do player" onClick={() => update(i, { end: now })} className="rounded p-1 text-muted hover:text-brand"><Flag size={14} /></button>}
                <span className="text-xs text-muted">{(c.end - c.start).toFixed(2)} s</span>
                <span className="ml-auto flex gap-1">
                  <button type="button" aria-label="Mover para cima" onClick={() => swap(i, i - 1)} className="rounded p-1 text-muted hover:text-text"><ArrowUp size={15} /></button>
                  <button type="button" aria-label="Mover para baixo" onClick={() => swap(i, i + 1)} className="rounded p-1 text-muted hover:text-text"><ArrowDown size={15} /></button>
                  <button type="button" aria-label="Juntar com o próximo" title="Juntar com o próximo" onClick={() => mergeNext(i)} className="rounded p-1 text-muted hover:text-text"><Merge size={15} /></button>
                  <button type="button" aria-label="Inserir bloco depois" title="Inserir depois" onClick={() => insertAfter(i)} className="rounded p-1 text-muted hover:text-text"><Plus size={15} /></button>
                  <button type="button" aria-label="Excluir bloco" onClick={() => remove(i)} className="rounded p-1 text-muted hover:text-danger"><Trash2 size={15} /></button>
                </span>
              </div>
              <textarea className="field mt-2 resize-y" rows={Math.min(4, c.text.split("\n").length + 1)} value={c.text}
                onChange={(e) => update(i, { text: e.target.value })} aria-label={`Texto do bloco ${i + 1}`} />
            </li>
          ))}
        </ol>
      </Section>

      <Section title="Ajustes e exportação">
        <div className="grid gap-5 sm:grid-cols-3 sm:items-end">
          <Field label="Deslocar todos os tempos" info={"Adianta ou atrasa todas as legendas de uma vez, em segundos. Positivo atrasa (a legenda aparece depois); negativo adianta. Ex.: 1,5 ou -0,8."} htmlFor="sh"><NumberInput id="sh" value={shift} onChange={(v) => setShift(Number.isFinite(v) ? v : 0)} step={0.1} suffix="s" /></Field>
          <Button variant="secondary" onClick={() => { onChange(shiftCues(cues, shift)); setShift(0); }} disabled={!shift}>Aplicar deslocamento</Button>
          <div />
          <Field label="Formato" htmlFor="ef"><Select id="ef" value={fmt} onChange={setFmt} options={subFormats} /></Field>
          <Button onClick={() => downloadBlob(subtitleBlob(cues, fmt, baseName), `${baseName}.${fmt}`)} disabled={!cues.length} data-testid="export">
            <Download size={16} /> Exportar {fmt.toUpperCase()}
          </Button>
        </div>
      </Section>
    </>
  );
}
