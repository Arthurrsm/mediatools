"use client";
import { FileDropzone } from "./FileDropzone";
import { MediaInfoBar } from "./MediaInfoBar";
import { Section } from "@/components/ui/Card";
import type { AcceptKind } from "@/lib/files";
import type { useMediaFile } from "@/hooks/useMediaFile";

/** Seção "1. Arquivo" padrão para ferramentas de mídia. */
export function MediaInput({ m, kind, disabled, onChange, requireVideo, requireAudio, title = "1. Arquivo" }: {
  m: ReturnType<typeof useMediaFile>;
  kind: AcceptKind;
  disabled?: boolean;
  onChange?: () => void;
  requireVideo?: boolean;
  requireAudio?: boolean;
  title?: string;
}) {
  const missing = m.info && ((requireVideo && !m.info.hasVideo) ? "Este arquivo não possui faixa de vídeo." : (requireAudio && !m.info.hasAudio) ? "Este arquivo não possui faixa de áudio." : null);
  return (
    <Section title={title}>
      <FileDropzone kind={kind} files={m.files} onFiles={(f) => { m.setFiles(f); onChange?.(); }} disabled={disabled} />
      {m.file && <div className="mt-3"><MediaInfoBar {...m.media} /></div>}
      {missing && <p role="alert" className="mt-2 text-sm text-danger">{missing}</p>}
    </Section>
  );
}

export function mediaReady(m: ReturnType<typeof useMediaFile>, opts: { video?: boolean; audio?: boolean } = {}) {
  return !!m.info && (!opts.video || m.info.hasVideo) && (!opts.audio || m.info.hasAudio);
}
