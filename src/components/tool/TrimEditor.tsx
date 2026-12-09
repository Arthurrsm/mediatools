"use client";
import { useEffect, useRef, useState } from "react";
import { Play, Pause, Flag } from "lucide-react";
import { RangeTimeline } from "./RangeTimeline";
import { Field, TimeInput } from "@/components/ui/Fields";
import { Button } from "@/components/ui/Button";
import { formatTimecode } from "@/lib/format";

interface Props {
  src: string | null;
  kind: "video" | "audio";
  duration: number;
  start: number;
  end: number;
  onChange: (s: number, e: number) => void;
  peaks?: Float32Array | null;
  thumbs?: string[];
  maxLength?: number;
  disabled?: boolean;
}

/** Pré-visualização + timeline + campos de tempo, compartilhado por cortadores e GIF. */
export function TrimEditor({ src, kind, duration, start, end, onChange, peaks, thumbs, maxLength, disabled }: Props) {
  const mediaRef = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  const [current, setCurrent] = useState(0);
  const [playing, setPlaying] = useState(false);
  const endRef = useRef(end);
  endRef.current = end;

  useEffect(() => {
    const m = mediaRef.current;
    if (!m) return;
    const onTime = () => {
      setCurrent(m.currentTime);
      if (playing && m.currentTime >= endRef.current) { m.pause(); setPlaying(false); }
    };
    const onPause = () => setPlaying(false);
    m.addEventListener("timeupdate", onTime);
    m.addEventListener("pause", onPause);
    return () => { m.removeEventListener("timeupdate", onTime); m.removeEventListener("pause", onPause); };
  }, [playing, src]);

  const playSelection = async () => {
    const m = mediaRef.current;
    if (!m) return;
    if (playing) { m.pause(); return; }
    m.currentTime = start;
    try { await m.play(); setPlaying(true); } catch { /* formato não reproduzível no navegador */ }
  };

  const seek = (t: number) => { if (mediaRef.current) mediaRef.current.currentTime = t; setCurrent(t); };

  return (
    <div className="space-y-4">
      {src && kind === "video" && (
        <video ref={mediaRef} src={src} className="max-h-[420px] w-full rounded-lg bg-black" playsInline controls preload="metadata" />
      )}
      {src && kind === "audio" && <audio ref={mediaRef} src={src} className="w-full" controls preload="metadata" />}
      <RangeTimeline duration={duration} start={start} end={end} onChange={onChange} current={current} onSeek={seek}
        peaks={peaks} thumbs={thumbs} maxLength={maxLength} disabled={disabled} />
      <div className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <Field label="Início" htmlFor="t-start">
          <div className="flex gap-2">
            <TimeInput id="t-start" value={start} max={duration} disabled={disabled}
              onChange={(v) => onChange(Math.min(v, end - 0.1), end)} />
            <Button variant="secondary" size="sm" title="Usar posição atual" aria-label="Definir início na posição atual" disabled={disabled}
              onClick={() => onChange(Math.min(current, end - 0.1), end)}><Flag size={14} /></Button>
          </div>
        </Field>
        <Field label="Fim" htmlFor="t-end">
          <div className="flex gap-2">
            <TimeInput id="t-end" value={end} max={duration} disabled={disabled}
              onChange={(v) => onChange(start, Math.max(v, start + 0.1))} />
            <Button variant="secondary" size="sm" title="Usar posição atual" aria-label="Definir fim na posição atual" disabled={disabled}
              onClick={() => onChange(start, Math.max(current, start + 0.1))}><Flag size={14} /></Button>
          </div>
        </Field>
        <Button variant="secondary" onClick={playSelection} disabled={!src}>
          {playing ? <Pause size={16} /> : <Play size={16} />} {playing ? "Pausar" : "Ouvir/ver seleção"}
        </Button>
      </div>
      <p className="text-xs text-muted">
        Duração total {formatTimecode(duration)} · trecho de {formatTimecode(end - start)}. Arraste os marcadores, a área selecionada, ou use as setas do teclado (Shift = 1 s).
      </p>
    </div>
  );
}
