"use client";
import { useState } from "react";
import { Download, Copy } from "lucide-react";
import { FileDropzone } from "@/components/tool/FileDropzone";
import { MediaInfoBar } from "@/components/tool/MediaInfoBar";
import { Section } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { useMediaInfo } from "@/hooks/useMediaInfo";
import { parseRate, type ProbeStream } from "@/lib/engine/probe";
import { downloadBlob } from "@/lib/files";
import { baseName, formatBitrate, formatBytes, formatDuration, formatTimecode } from "@/lib/format";

const typeLabel: Record<string, string> = { video: "Vídeo", audio: "Áudio", subtitle: "Legenda", data: "Dados", attachment: "Anexo" };

function Row({ k, v }: { k: string; v?: string | number | null }) {
  if (v === undefined || v === null || v === "" || v === "N/A") return null;
  return (
    <div className="grid grid-cols-[minmax(140px,40%)_1fr] gap-3 border-b border-border/60 py-1.5 text-sm last:border-0">
      <dt className="text-muted">{k}</dt>
      <dd className="break-words font-medium">{v}</dd>
    </div>
  );
}

function streamRows(s: ProbeStream) {
  const fps = parseRate(s.avg_frame_rate) ?? parseRate(s.r_frame_rate);
  const rot = s.side_data_list?.find((d) => typeof d.rotation === "number")?.rotation;
  return (
    <>
      <Row k="Codec" v={`${s.codec_name ?? "?"}${s.codec_long_name ? ` — ${s.codec_long_name}` : ""}`} />
      <Row k="Perfil" v={s.profile} />
      {s.codec_type === "video" && (<>
        <Row k="Resolução" v={s.width && s.height ? `${s.width} × ${s.height}` : undefined} />
        <Row k="Proporção de exibição" v={s.display_aspect_ratio} />
        <Row k="FPS" v={fps ? `${fps.toFixed(3).replace(/\.?0+$/, "")} (${s.avg_frame_rate})` : undefined} />
        <Row k="Formato de pixel" v={s.pix_fmt} />
        <Row k="Profundidade de bits" v={s.bits_per_raw_sample} />
        <Row k="Espaço de cor" v={s.color_space} />
        <Row k="Varredura" v={s.field_order} />
        <Row k="Rotação" v={rot ? `${rot}°` : undefined} />
        <Row k="Total de quadros" v={s.nb_frames} />
      </>)}
      {s.codec_type === "audio" && (<>
        <Row k="Taxa de amostragem" v={s.sample_rate ? `${Number(s.sample_rate).toLocaleString("pt-BR")} Hz` : undefined} />
        <Row k="Canais" v={s.channels ? `${s.channels}${s.channel_layout ? ` (${s.channel_layout})` : ""}` : undefined} />
        <Row k="Formato de amostra" v={s.sample_fmt} />
      </>)}
      <Row k="Bitrate" v={s.bit_rate ? formatBitrate(Number(s.bit_rate)) : undefined} />
      <Row k="Duração" v={s.duration ? `${formatTimecode(Number(s.duration))}` : undefined} />
      <Row k="Idioma" v={s.tags?.language} />
      <Row k="Título" v={s.tags?.title} />
      <Row k="Disposição" v={Object.entries(s.disposition ?? {}).filter(([, v]) => v).map(([k]) => k).join(", ")} />
    </>
  );
}

export default function MediaAnalyzer() {
  const [files, setFiles] = useState<File[]>([]);
  const file = files[0] ?? null;
  const media = useMediaInfo(file);
  const [showRaw, setShowRaw] = useState(false);
  const raw = media.info?.raw;
  const json = raw ? JSON.stringify(raw, null, 2) : "";

  return (
    <>
      <Section title="1. Arquivo">
        <FileDropzone kind="any" files={files} onFiles={setFiles} label="Arraste qualquer vídeo, áudio ou imagem para analisar" />
        {file && <div className="mt-3"><MediaInfoBar {...media} /></div>}
      </Section>
      {raw && file && (
        <>
          <Section title="Informações gerais">
            <dl data-testid="analysis">
              <Row k="Nome" v={file.name} />
              <Row k="Formato (container)" v={`${raw.format.format_name ?? "?"}${raw.format.format_long_name ? ` — ${raw.format.format_long_name}` : ""}`} />
              <Row k="Tamanho" v={`${formatBytes(file.size)} (${file.size.toLocaleString("pt-BR")} bytes)`} />
              <Row k="Duração" v={raw.format.duration ? `${formatDuration(Number(raw.format.duration))} (${Number(raw.format.duration).toFixed(3)} s)` : undefined} />
              <Row k="Bitrate total" v={raw.format.bit_rate ? formatBitrate(Number(raw.format.bit_rate)) : undefined} />
              <Row k="Número de faixas" v={raw.streams.length} />
              <Row k="Tipo MIME (navegador)" v={file.type || "desconhecido"} />
              {Object.entries(raw.format.tags ?? {}).map(([k, v]) => <Row key={k} k={`Metadado: ${k}`} v={v} />)}
            </dl>
          </Section>
          {raw.streams.map((s) => (
            <Section key={s.index} title={`Faixa #${s.index} — ${typeLabel[s.codec_type] ?? s.codec_type}`}>
              <dl>{streamRows(s)}</dl>
            </Section>
          ))}
          {raw.chapters && raw.chapters.length > 0 && (
            <Section title={`Capítulos (${raw.chapters.length})`}>
              <dl>{raw.chapters.map((c, i) => <Row key={i} k={`${formatTimecode(Number(c.start_time))} → ${formatTimecode(Number(c.end_time))}`} v={c.tags?.title ?? `Capítulo ${i + 1}`} />)}</dl>
            </Section>
          )}
          <Section title="Dados técnicos (FFprobe JSON)" actions={
            <div className="flex gap-2">
              <Button variant="secondary" size="sm" onClick={() => navigator.clipboard.writeText(json)}><Copy size={14} /> Copiar</Button>
              <Button variant="secondary" size="sm" onClick={() => downloadBlob(new Blob([json], { type: "application/json" }), `${baseName(file.name)}_ffprobe.json`)}><Download size={14} /> JSON</Button>
              <Button variant="ghost" size="sm" onClick={() => setShowRaw(!showRaw)}>{showRaw ? "Ocultar" : "Mostrar"}</Button>
            </div>
          }>
            {showRaw && <pre className="max-h-96 overflow-auto rounded-lg bg-surface-2 p-3 text-xs">{json}</pre>}
          </Section>
        </>
      )}
    </>
  );
}
