"use client";
import { useState } from "react";
import { MediaInput, mediaReady } from "@/components/tool/MediaInput";
import { JobStatus } from "@/components/tool/JobStatus";
import { CueEditor } from "@/components/tool/CueEditor";
import { Section } from "@/components/ui/Card";
import { Field, Select } from "@/components/ui/Fields";
import { useJob } from "@/hooks/useJob";
import { useMediaFile } from "@/hooks/useMediaFile";
import { extractPcm } from "@/lib/audio/pcm";
import { segmentsToCues } from "@/lib/subtitles/segment";
import type { Cue } from "@/lib/subtitles";
import { baseName, formatBytes, formatDuration } from "@/lib/format";
import { limits } from "@/config/limits";
import { AppError, CancelledError } from "@/lib/errors";

const models = [
  { value: "onnx-community/whisper-tiny", label: "Tiny — mais rápido (~40 MB), menos preciso" },
  { value: "onnx-community/whisper-base", label: "Base — equilibrado (~80 MB)" },
  { value: "onnx-community/whisper-small", label: "Small — mais preciso (~250 MB), lento sem WebGPU" },
];
const languages = [
  { value: "", label: "Detectar automaticamente" }, { value: "portuguese", label: "Português" }, { value: "english", label: "Inglês" },
  { value: "spanish", label: "Espanhol" }, { value: "french", label: "Francês" }, { value: "german", label: "Alemão" }, { value: "italian", label: "Italiano" },
  { value: "japanese", label: "Japonês" }, { value: "korean", label: "Coreano" }, { value: "chinese", label: "Chinês" }, { value: "russian", label: "Russo" },
];

export default function SubtitleGenerator() {
  const m = useMediaFile();
  const job = useJob<Cue[]>();
  const [model, setModel] = useState(models[1].value);
  const [lang, setLang] = useState("portuguese");
  const [maxChars, setMaxChars] = useState(84);
  const [cues, setCues] = useState<Cue[] | null>(null);
  const [device, setDevice] = useState<string | null>(null);
  const info = m.info;
  const tooLong = !!info && info.duration > limits.maxTranscribeMinutes * 60;

  const run = () => job.run(async ({ onProgress, setStage, signal }) => {
    if (!m.file || !info) return [];
    if (tooLong) throw new AppError(`Use arquivos de até ${limits.maxTranscribeMinutes} minutos.`);
    setCues(null);
    setStage("1/3 Extraindo áudio (16 kHz mono)");
    const audio = await extractPcm(m.file, m.file.name, { sampleRate: 16000, channels: 1, duration: info.duration }, { onProgress: (p) => onProgress(p * 0.1) });
    setStage("2/3 Carregando modelo Whisper (baixado só na primeira vez)");
    const worker = new Worker(new URL("../../workers/whisper.worker.ts", import.meta.url), { type: "module" });
    const segs = await new Promise<{ start: number; end: number; text: string }[]>((resolve, reject) => {
      signal.addEventListener("abort", () => { worker.terminate(); reject(new CancelledError()); });
      worker.onmessage = (e) => {
        const d = e.data;
        if (d.type === "download") setStage(`2/3 Baixando modelo: ${formatBytes(d.loaded)}${d.total ? ` de ${formatBytes(d.total)}` : ""}`);
        else if (d.type === "ready") { setDevice(d.device); setStage(`3/3 Transcrevendo com ${d.device === "webgpu" ? "WebGPU (placa de vídeo)" : "WebAssembly (CPU)"}`); }
        else if (d.type === "progress") { onProgress(0.1 + d.p * 0.9); setCues(segmentsToCues(d.partial, maxChars)); }
        else if (d.type === "done") { worker.terminate(); resolve(d.segments); }
        else if (d.type === "error") { worker.terminate(); reject(new AppError(`Falha na transcrição: ${d.message}. Verifique sua conexão (o modelo é baixado do Hugging Face) ou tente um modelo menor.`)); }
      };
      worker.onerror = (e) => { worker.terminate(); reject(new Error(e.message || "Erro no worker de transcrição")); };
      worker.postMessage({ audio, model, language: lang || null, origin: location.origin }, [audio.buffer]);
    });
    const result = segmentsToCues(segs, maxChars);
    if (!result.length) throw new AppError("Nenhuma fala foi reconhecida no áudio.");
    setCues(result);
    return result;
  });

  return (
    <>
      <MediaInput m={m} kind="media" disabled={job.running} onChange={() => { job.reset(); setCues(null); }} requireAudio />
      {tooLong && <p className="text-sm text-danger">Arquivo com {formatDuration(info!.duration)}: o limite é {limits.maxTranscribeMinutes} minutos.</p>}
      <Section title="2. Transcrição">
        <div className="grid gap-5 sm:grid-cols-3">
          <Field label="Modelo" info={"Modelo de reconhecimento de fala (Whisper). Os maiores acertam mais palavras, mas baixam mais dados na primeira vez e demoram mais para processar."} htmlFor="wm"><Select id="wm" value={model} onChange={setModel} options={models} disabled={job.running} /></Field>
          <Field label="Idioma falado" htmlFor="wl"><Select id="wl" value={lang} onChange={setLang} options={languages} disabled={job.running} /></Field>
          <Field label="Tamanho dos blocos" info={"Máximo de caracteres por legenda na tela. Blocos curtos são mais fáceis de ler (bons para vídeos verticais); longos mostram mais texto de uma vez."} htmlFor="wc"><Select id="wc" value={maxChars} onChange={setMaxChars} disabled={job.running}
            options={[{ value: 42, label: "Curto (1 linha)" }, { value: 84, label: "Padrão (até 2 linhas)" }, { value: 120, label: "Longo" }]} /></Field>
        </div>
        <p className="mt-4 text-xs text-muted">Tudo roda no seu navegador: o áudio não é enviado a nenhum servidor. Com WebGPU (Chrome/Edge recentes) a transcrição é várias vezes mais rápida.{device && ` Usando: ${device === "webgpu" ? "WebGPU" : "WASM (CPU)"}.`}</p>
      </Section>
      <JobStatus job={job} onRun={run} runLabel="Gerar legendas" disabled={!mediaReady(m, { audio: true }) || tooLong} />
      {cues && cues.length > 0 && (
        <CueEditor cues={cues} onChange={setCues} mediaUrl={m.url} mediaKind={info?.hasVideo ? "video" : "audio"} duration={info?.duration} baseName={m.file ? baseName(m.file.name) : "legenda"} />
      )}
    </>
  );
}
