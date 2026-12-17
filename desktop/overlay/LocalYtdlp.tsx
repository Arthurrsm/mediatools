"use client";
/*
 * Só na versão local (copiado pelo scripts/build-mediatools.mjs; não existe no site público):
 * quando o link é uma página de vídeo (YouTube, Vimeo, TikTok, Instagram…), o servidor local
 * responde kind "ytdlp" e o download/recorte é feito pelo yt-dlp + FFmpeg nativos do computador.
 */
import { useEffect, useRef, useState } from "react";
import { Flag } from "lucide-react";
import { Section } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Field, Segmented, Select, Checkbox } from "@/components/ui/Fields";
import { JobStatus } from "@/components/tool/JobStatus";
import { Results } from "@/components/tool/Results";
import { TrimEditor } from "@/components/tool/TrimEditor";
import { useJob } from "@/hooks/useJob";
import { formatDuration } from "@/lib/format";
import { AppError, CancelledError } from "@/lib/errors";
import type { OutputFile } from "@/lib/engine/engine";
import LocalCookies, { needsCookies } from "./LocalCookies";

export interface YtdlpInfo {
  url: string;
  kind: "ytdlp";
  platform: "youtube" | "vimeo" | "other";
  videoId?: string;
  title?: string;
  author?: string;
  thumbnail?: string;
  duration?: number;
  extractor?: string;
  heights: number[];
  hasVideo: boolean;
}

type Container = "mp4" | "mkv" | "webm" | "mp3" | "m4a";
const AUDIO: Container[] = ["mp3", "m4a"];
const MIME: Record<Container, string> = { mp4: "video/mp4", mkv: "video/x-matroska", webm: "video/webm", mp3: "audio/mpeg", m4a: "audio/mp4" };

type YTPlayer = { getDuration: () => number; getCurrentTime: () => number; destroy: () => void };
type YTApi = { Player: new (el: HTMLElement, o: unknown) => YTPlayer };
const ytWindow = () => window as unknown as { YT?: YTApi; onYouTubeIframeAPIReady?: () => void };
let apiPromise: Promise<void> | null = null;
function loadYouTubeApi(): Promise<void> {
  if (ytWindow().YT?.Player) return Promise.resolve();
  apiPromise ??= new Promise((res) => {
    const w = ytWindow();
    const prev = w.onYouTubeIframeAPIReady;
    w.onYouTubeIframeAPIReady = () => { prev?.(); res(); };
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    document.head.appendChild(s);
  });
  return apiPromise;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const qualityLabel = (h: number) => `${h}p${h >= 2160 ? " (4K)" : h >= 1440 ? " (2K)" : h >= 1080 ? " (Full HD)" : h >= 720 ? " (HD)" : ""}`;

export default function LocalYtdlp({ info, variant }: { info: YtdlpInfo; variant: "process" | "cut" }) {
  const duration = info.duration || 0;
  const [container, setContainer] = useState<Container>(info.hasVideo ? "mp4" : "mp3");
  const [quality, setQuality] = useState<string>("best");
  const [trim, setTrim] = useState(variant === "cut");
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(duration);
  const ytRef = useRef<HTMLDivElement>(null);
  const player = useRef<YTPlayer | null>(null);
  const job = useJob<OutputFile[]>();
  const audioOnly = AUDIO.includes(container);

  useEffect(() => { setStart(0); setEnd(info.duration || 0); }, [info]);

  // Player oficial do YouTube só para assistir e marcar o trecho
  useEffect(() => {
    if (info.platform !== "youtube" || !info.videoId || !ytRef.current) return;
    let alive = true;
    loadYouTubeApi().then(() => {
      const YT = ytWindow().YT;
      if (!alive || !ytRef.current || !YT) return;
      const el = document.createElement("div");
      ytRef.current.innerHTML = "";
      ytRef.current.appendChild(el);
      player.current = new YT.Player(el, { videoId: info.videoId, host: "https://www.youtube-nocookie.com", width: "100%", height: "100%", playerVars: { rel: 0, modestbranding: 1 } });
    }).catch(() => undefined);
    return () => { alive = false; player.current?.destroy(); player.current = null; };
  }, [info]);

  const playerTime = () => { try { return player.current?.getCurrentTime() ?? null; } catch { return null; } };
  const markStart = () => { const t = playerTime(); if (t !== null) setStart(Math.min(t, end - 0.1)); };
  const markEnd = () => { const t = playerTime(); if (t !== null) setEnd(Math.max(t, start + 0.1)); };

  const run = () => job.run(async ({ onProgress, setStage, signal }) => {
    const body = {
      url: info.url, whole: !trim, start, end,
      quality: audioOnly ? "audio" : quality, container,
    };
    const r = await fetch("/api/download", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new AppError(j.error ?? "Não foi possível iniciar o download.");
    const id: string = j.id;
    const cancel = () => { void fetch(`/api/cancel?id=${id}`, { method: "POST" }); };
    signal.addEventListener("abort", cancel);
    try {
      for (;;) {
        if (signal.aborted) throw new CancelledError();
        const s = await (await fetch(`/api/job?id=${id}`, { cache: "no-store" })).json();
        if (s.status === "error" || s.status === "cancelled") throw new AppError(s.error || "Falha no download.");
        if (s.status === "done") break;
        onProgress(Math.min(0.97, (s.percent || 0) / 100));
        setStage(`${s.stage || "Baixando"}${s.speed ? ` · ${s.speed}` : ""}${s.eta && s.eta !== "NA" ? ` · faltam ${s.eta}` : ""}`);
        await sleep(700);
      }
      setStage("Carregando o arquivo pronto…");
      const f = await fetch(`/api/file?id=${id}`, { signal });
      if (!f.ok) throw new AppError("O arquivo pronto não foi encontrado.");
      const s = await (await fetch(`/api/job?id=${id}`, { cache: "no-store" })).json().catch(() => null);
      const name: string = s?.files?.[0]?.name ?? `${info.title || "video"}.${container}`;
      const blob = new Blob([await f.blob()], { type: MIME[container] });
      onProgress(1);
      return [{ name, blob }];
    } finally { signal.removeEventListener("abort", cancel); }
  });

  const formats = [
    ...(info.hasVideo ? [{ value: "mp4" as const, label: "MP4" }, { value: "mkv" as const, label: "MKV" }, { value: "webm" as const, label: "WebM" }] : []),
    { value: "mp3" as const, label: "MP3 (áudio)" }, { value: "m4a" as const, label: "M4A (áudio)" },
  ];

  return (
    <>
      <Section title="2. Informações">
        <div className="grid gap-5 md:grid-cols-[320px_1fr]">
          <div className="overflow-hidden rounded-lg bg-black">
            {info.platform === "youtube" && info.videoId ? <div ref={ytRef} className="aspect-video w-full" />
              : info.thumbnail ? <img src={info.thumbnail} alt="" className="aspect-video w-full object-cover" />
              : <div className="flex aspect-video items-center justify-center text-sm text-muted">Sem pré-visualização</div>}
          </div>
          <dl className="space-y-1.5 text-sm" data-testid="link-info">
            <div><dt className="inline text-muted">Título: </dt><dd className="inline font-medium">{info.title ?? "—"}</dd></div>
            {info.author && <div><dt className="inline text-muted">Autor: </dt><dd className="inline">{info.author}</dd></div>}
            <div><dt className="inline text-muted">Duração: </dt><dd className="inline">{duration ? formatDuration(duration) : "—"}</dd></div>
            {info.extractor && <div><dt className="inline text-muted">Site: </dt><dd className="inline">{info.extractor}</dd></div>}
            {info.heights.length > 0 && <div><dt className="inline text-muted">Qualidades disponíveis: </dt><dd className="inline">{info.heights.map((h) => `${h}p`).join(", ")}</dd></div>}
            <div><dt className="inline text-muted">Download: </dt><dd className="inline">yt-dlp + FFmpeg no seu computador</dd></div>
            <div className="pt-1"><LocalCookies compact open={false} /></div>
          </dl>
        </div>
      </Section>

      <Section title="3. Exportação">
        <div className="space-y-5">
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Formato">
              <Segmented value={container} onChange={setContainer} disabled={job.running} options={formats} />
            </Field>
            {!audioOnly && (
              <Field label="Qualidade" htmlFor="yq">
                <Select id="yq" value={quality} onChange={setQuality} disabled={job.running}
                  options={[{ value: "best", label: `Melhor disponível${info.heights[0] ? ` (${info.heights[0]}p)` : ""}` }, ...info.heights.map((h) => ({ value: String(h), label: qualityLabel(h) }))]} />
              </Field>
            )}
          </div>
          {variant === "process" && <Checkbox checked={trim} onChange={setTrim} label="Baixar somente um trecho" disabled={job.running} />}
          {trim && duration > 0 && (
            <>
              <TrimEditor src={null} kind={audioOnly ? "audio" : "video"} duration={duration} start={start} end={end}
                onChange={(s, e) => { setStart(s); setEnd(e); }} disabled={job.running} />
              {info.platform === "youtube" && (
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" size="sm" onClick={markStart} disabled={job.running}><Flag size={14} /> Início = posição do player</Button>
                  <Button variant="secondary" size="sm" onClick={markEnd} disabled={job.running}><Flag size={14} /> Fim = posição do player</Button>
                </div>
              )}
              <p className="text-xs text-muted">Só o trecho escolhido é baixado, e o corte é feito no frame exato.</p>
            </>
          )}
          {trim && !duration && <p className="text-sm text-danger">Este link não informou a duração; baixe o vídeo inteiro.</p>}
        </div>
      </Section>

      <JobStatus job={job} onRun={run} runLabel={trim ? "Baixar trecho" : "Baixar vídeo"} disabled={trim && (!duration || end - start < 0.1)}
        hint="O arquivo é baixado pelo yt-dlp no seu computador, sem limite de tamanho." />
      {job.status === "error" && needsCookies(job.error) && <LocalCookies onSaved={run} />}
      {job.result && <Results items={job.result} />}
    </>
  );
}
