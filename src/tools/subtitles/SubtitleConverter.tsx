"use client";
import { useEffect, useState } from "react";
import { FileDropzone } from "@/components/tool/FileDropzone";
import { Results, type ResultItem } from "@/components/tool/Results";
import { Section } from "@/components/ui/Card";
import { Field, NumberInput, Select } from "@/components/ui/Fields";
import { Button } from "@/components/ui/Button";
import { parseSubtitles, readTextFile, shiftCues, subFormats, subtitleBlob, type SubFormat } from "@/lib/subtitles";
import { baseName } from "@/lib/format";
import { toUserMessage } from "@/lib/errors";

export default function SubtitleConverter() {
  const [files, setFiles] = useState<File[]>([]);
  const [target, setTarget] = useState<SubFormat>("vtt");
  const [offset, setOffset] = useState(0);
  const [fpsFrom, setFpsFrom] = useState(0);
  const [fpsTo, setFpsTo] = useState(0);
  const [results, setResults] = useState<ResultItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [detected, setDetected] = useState<string[]>([]);

  useEffect(() => { setResults([]); }, [files, target, offset, fpsFrom, fpsTo]);
  useEffect(() => {
    Promise.all(files.map(async (f) => { const { format, cues } = parseSubtitles(await readTextFile(f), f.name); return `${f.name}: ${format.toUpperCase()}, ${cues.length} blocos`; }))
      .then(setDetected).catch(() => setDetected([]));
  }, [files]);

  const convert = async () => {
    setError(null);
    try {
      const out: ResultItem[] = [];
      for (const f of files) {
        const { cues } = parseSubtitles(await readTextFile(f), f.name);
        if (!cues.length) throw new Error(`Nenhum bloco de legenda encontrado em "${f.name}".`);
        const factor = fpsFrom > 0 && fpsTo > 0 ? fpsFrom / fpsTo : 1;
        const shifted = shiftCues(cues, offset, factor);
        out.push({ name: `${baseName(f.name)}.${target}`, blob: subtitleBlob(shifted, target, baseName(f.name)), note: `${cues.length} blocos` });
      }
      setResults(out);
    } catch (e) { setError(toUserMessage(e)); }
  };

  return (
    <>
      <Section title="1. Legendas">
        <FileDropzone kind="subtitle" multiple files={files} onFiles={setFiles} label="Arraste um ou vários arquivos de legenda" />
        {detected.length > 0 && <ul className="mt-3 space-y-1 text-xs text-muted">{detected.map((d) => <li key={d}>Detectado — {d}</li>)}</ul>}
      </Section>
      <Section title="2. Conversão">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Formato de saída" htmlFor="tf"><Select id="tf" value={target} onChange={setTarget} options={subFormats} /></Field>
          <Field label="Atraso/adiantamento" htmlFor="off" hint="Positivo atrasa a legenda; negativo adianta."><NumberInput id="off" value={offset} onChange={(v) => setOffset(Number.isFinite(v) ? v : 0)} step={0.1} suffix="segundos" /></Field>
          <Field label="Corrigir FPS (opcional)" hint="Para legendas feitas para outra versão do vídeo (ex.: 23,976 → 25).">
            <div className="flex items-center gap-2">
              <Select value={fpsFrom} onChange={setFpsFrom} options={[{ value: 0, label: "De…" }, ...[23.976, 24, 25, 29.97, 30].map((v) => ({ value: v, label: `${v}` }))]} />
              <span className="text-muted">→</span>
              <Select value={fpsTo} onChange={setFpsTo} options={[{ value: 0, label: "Para…" }, ...[23.976, 24, 25, 29.97, 30].map((v) => ({ value: v, label: `${v}` }))]} />
            </div>
          </Field>
        </div>
        <div className="mt-5"><Button size="lg" onClick={convert} disabled={!files.length} data-testid="run">Converter</Button></div>
        {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
      </Section>
      <Results items={results} preview={false} zipName="legendas.zip" />
    </>
  );
}
