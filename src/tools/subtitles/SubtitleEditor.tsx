"use client";
import { useState } from "react";
import { FileDropzone } from "@/components/tool/FileDropzone";
import { CueEditor } from "@/components/tool/CueEditor";
import { Section } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { useObjectUrl } from "@/hooks/useObjectUrl";
import { parseSubtitles, readTextFile, type Cue } from "@/lib/subtitles";
import { baseName } from "@/lib/format";
import { toUserMessage } from "@/lib/errors";

export default function SubtitleEditor() {
  const [subFiles, setSubFiles] = useState<File[]>([]);
  const [mediaFiles, setMediaFiles] = useState<File[]>([]);
  const [cues, setCues] = useState<Cue[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const mediaUrl = useObjectUrl(mediaFiles[0]);
  const isAudio = mediaFiles[0]?.type.startsWith("audio/");

  const load = async (f: File[]) => {
    setSubFiles(f);
    setError(null);
    if (!f[0]) { setCues(null); return; }
    try {
      const { cues: c } = parseSubtitles(await readTextFile(f[0]), f[0].name);
      if (!c.length) throw new Error("Nenhum bloco de legenda encontrado no arquivo.");
      setCues(c);
    } catch (e) { setError(toUserMessage(e)); setCues(null); }
  };

  return (
    <>
      <Section title="1. Legenda">
        <FileDropzone kind="subtitle" files={subFiles} onFiles={load} label="Abra um arquivo de legenda (SRT, VTT, ASS, SBV, LRC…)" />
        {!subFiles.length && !cues && (
          <div className="mt-3"><Button variant="secondary" onClick={() => setCues([{ start: 0, end: 2, text: "Primeira legenda" }])}>Ou começar uma legenda do zero</Button></div>
        )}
        {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
      </Section>
      <Section title="2. Vídeo ou áudio para sincronizar (opcional)">
        <FileDropzone kind="media" files={mediaFiles} onFiles={setMediaFiles} compact label="Abra o vídeo/áudio para ver a legenda sincronizada" />
      </Section>
      {cues && (
        <CueEditor cues={cues} onChange={setCues} mediaUrl={mediaUrl} mediaKind={isAudio ? "audio" : "video"} baseName={subFiles[0] ? baseName(subFiles[0].name) : "legenda"} />
      )}
    </>
  );
}
