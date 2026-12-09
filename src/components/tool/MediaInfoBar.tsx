"use client";
import { Loader2 } from "lucide-react";
import type { MediaSummary } from "@/lib/engine/probe";
import type { LoadProgress } from "@/lib/engine/engine";
import { formatBytes, formatDuration } from "@/lib/format";
import { Bar } from "./JobStatus";

/** Faixa com as informações principais do arquivo e estado da análise. */
export function MediaInfoBar({ info, loading, load, error }: { info: MediaSummary | null; loading: boolean; load: LoadProgress | null; error: string | null }) {
  if (error) return <p role="alert" className="text-sm text-danger">{error}</p>;
  if (loading) {
    return (
      <div className="space-y-2 text-sm text-muted">
        <p className="flex items-center gap-2"><Loader2 size={16} className="animate-spin" />
          {load ? `Baixando o motor de processamento (só na primeira vez): ${formatBytes(load.loaded)} de ${formatBytes(load.total)}` : "Analisando arquivo…"}</p>
        {load && <Bar value={load.loaded / load.total} />}
      </div>
    );
  }
  if (!info) return null;
  const chips: string[] = [];
  chips.push(`Duração ${formatDuration(info.duration)}`);
  if (info.hasVideo) chips.push(`${info.width}×${info.height}`, info.fps ? `${info.fps.toFixed(2).replace(/\.?0+$/, "")} fps` : "", (info.videoCodec ?? "").toUpperCase());
  if (info.hasAudio) chips.push(`Áudio ${(info.audioCodec ?? "").toUpperCase()}`, info.audioChannels === 1 ? "mono" : info.audioChannels === 2 ? "estéreo" : `${info.audioChannels} canais`, info.sampleRate ? `${info.sampleRate / 1000} kHz` : "");
  if (!info.hasAudio) chips.push("sem áudio");
  return (
    <div className="flex flex-wrap gap-2" data-testid="media-info">
      {chips.filter(Boolean).map((c, i) => <span key={i} className="rounded-full bg-surface-2 px-2.5 py-1 text-xs text-muted">{c}</span>)}
    </div>
  );
}
