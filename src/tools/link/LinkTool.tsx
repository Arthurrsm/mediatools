"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Search, ExternalLink, ShieldAlert, Loader2 } from "lucide-react";
import { Section } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Field, Segmented, Select, Checkbox } from "@/components/ui/Fields";
import { JobStatus } from "@/components/tool/JobStatus";
import { Results } from "@/components/tool/Results";
import { TrimEditor } from "@/components/tool/TrimEditor";
import { bitrates } from "@/components/tool/AudioOutput";
import { useJob } from "@/hooks/useJob";
import { useYouTubeDuration } from "@/hooks/useYouTubeDuration";
import { checkUrlSyntax } from "@/lib/link/url";
import { fetchMedia, fetchText } from "@/lib/link/download";
import { isMaster, parseMaster, parseMedia, segmentsFor, type MediaPlaylist, type Rendition, type Variant } from "@/lib/link/hls";
import { engine, type OutputFile } from "@/lib/engine/engine";
import { audioEncodeArgs, containerFlags, ts, videoEncodeArgs } from "@/lib/engine/presets";
import { baseName, formatBytes, formatDuration } from "@/lib/format";
import { AppError } from "@/lib/errors";
import type { LinkInfo } from "@/app/api/link/info/route";

type Out = "mp4" | "mp3";

export default function LinkTool({ variant }: { variant: "process" | "cut" }) {
  const [input, setInput] = useState("");
  const [info, setInfo] = useState<LinkInfo | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [duration, setDuration] = useState(0);
  const [variants, setVariants] = useState<Variant[]>([]);
  const [renditions, setRenditions] = useState<Rendition[]>([]);
  const [variantUri, setVariantUri] = useState<string>("");
  const [playlist, setPlaylist] = useState<MediaPlaylist | null>(null);
  const [outSel, setOut] = useState<Out>("mp4");
  const out = outSel;
  const [quality, setQuality] = useState(0);
  const [mp3Rate, setMp3Rate] = useState(192);
  const [trim, setTrim] = useState(variant === "cut");
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(0);
  const [mode, setMode] = useState<"direct" | "proxy" | null>(null);
  const ytRef = useRef<HTMLDivElement>(null);
  const job = useJob<OutputFile[]>();
  const ytDuration = useYouTubeDuration(info?.platform === "youtube" ? info.videoId : undefined, ytRef);

  useEffect(() => { if (duration) { setStart(0); setEnd(duration); } }, [duration]);

  const analyze = async () => {
    setError(null); setInfo(null); setVariants([]); setPlaylist(null); setDuration(0); job.reset();
    const c = checkUrlSyntax(input);
    if (!c.ok) { setError(c.error); return; }
    setAnalyzing(true);
    try {
      const r = await fetch(`/api/link/info?url=${encodeURIComponent(c.url.toString())}`);
      const j = await r.json();
      if (!r.ok) throw new AppError(j.error ?? "Falha ao analisar o link.");
      const li = j as LinkInfo;
      setInfo(li);
      if (li.duration) setDuration(li.duration);
      if (li.kind === "hls" && li.downloadable) {
        const text = await fetchText(li.url, !!li.proxyAllowed);
        if (isMaster(text)) {
          const m = parseMaster(text, li.url);
          if (!m.variants.length) throw new AppError("Nenhuma qualidade encontrada na playlist.");
          setVariants(m.variants); setRenditions(m.renditions);
          setVariantUri(m.variants[0].uri);
        } else {
          setVariantUri(li.url);
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally { setAnalyzing(false); }
  };

  // Carrega a playlist da qualidade escolhida (duração e verificação de criptografia)
  useEffect(() => {
    if (!variantUri || !info) return;
    let alive = true;
    fetchText(variantUri, !!info.proxyAllowed).then((t) => {
      if (!alive) return;
      const pl = parseMedia(t, variantUri);
      setPlaylist(pl);
      setDuration(pl.duration);
    }).catch((e) => alive && setError(e.message));
    return () => { alive = false; };
  }, [variantUri, info]);

  const selVariant = variants.find((v) => v.uri === variantUri);
  const audioRendition = selVariant?.audioGroup ? (renditions.find((r) => r.type === "AUDIO" && r.groupId === selVariant.audioGroup && r.isDefault && r.uri) ?? renditions.find((r) => r.type === "AUDIO" && r.groupId === selVariant.audioGroup && r.uri)) : undefined;
  const encrypted = !!playlist?.encrypted;
  const isAudioOnly = info?.kind === "audio";
  const canRun = !!info?.downloadable && !encrypted && (info.kind !== "hls" || !!playlist) && (!trim || end - start >= 0.1);

  const downloadHls = async (pl: MediaPlaylist, onBytes: (n: number) => void, signal: AbortSignal) => {
    const { segs, offset } = segmentsFor(pl, trim ? start : undefined, trim ? end : undefined);
    const parts: Blob[] = [];
    let bytes = 0;
    if (pl.init) { const b = await fetchMedia(pl.init, { proxyAllowed: !!info!.proxyAllowed, signal, onMode: setMode }); parts.push(b); bytes += b.size; }
    for (let i = 0; i < segs.length; i++) {
      const b = await fetchMedia(segs[i].uri, { proxyAllowed: !!info!.proxyAllowed, signal, onMode: setMode });
      parts.push(b); bytes += b.size;
      onBytes(bytes);
    }
    return { blob: new Blob(parts), offset, ext: pl.init ? "mp4" : "ts", count: segs.length };
  };

  const run = () => job.run(async ({ onProgress, onLoad, setStage, signal }) => {
    if (!info) return [];
    const inputs: { data: Blob; name: string }[] = [];
    let offset = 0;
    if (info.kind === "hls") {
      if (!playlist) throw new AppError("Playlist não carregada.");
      const total = segmentsFor(playlist, trim ? start : undefined, trim ? end : undefined).segs.length;
      setStage(`Baixando ${total} segmento(s) de vídeo…`);
      const v = await downloadHls(playlist, (b) => setStage(`Baixando segmentos… ${formatBytes(b)}`), signal);
      offset = v.offset;
      inputs.push({ data: v.blob, name: `video.${v.ext}` });
      if (audioRendition?.uri) {
        setStage("Baixando faixa de áudio…");
        const apl = parseMedia(await fetchText(audioRendition.uri, !!info.proxyAllowed, signal), audioRendition.uri);
        const a = await downloadHls(apl, (b) => setStage(`Baixando áudio… ${formatBytes(b)}`), signal);
        inputs.push({ data: a.blob, name: `audio.${a.ext}` });
      }
    } else {
      setStage("Baixando arquivo…");
      const blob = await fetchMedia(info.url, {
        proxyAllowed: !!info.proxyAllowed, signal, onMode: setMode,
        onProgress: (l, t) => { setStage(`Baixando arquivo… ${formatBytes(l)}${t ? ` de ${formatBytes(t)}` : ""}`); if (t) onProgress((l / t) * 0.5); },
      });
      const ext = (info.url.split("?")[0].split(".").pop() || (isAudioOnly ? "mp3" : "mp4")).slice(0, 5);
      inputs.push({ data: blob, name: `entrada.${ext}` });
    }
    setStage("Processando no seu dispositivo…");
    const out = isAudioOnly ? "mp3" : outSel;
    const name = baseName(info.title || "video");
    const outName = `${name}${trim ? "_trecho" : ""}.${out}`;
    const len = trim ? end - start : duration;
    const ss = trim ? Math.max(0, start - offset) : 0;
    const needEncode = out === "mp4" && (trim || quality > 0);
    const vf = quality > 0 ? ["-vf", `scale=-2:'min(${quality},ih)':flags=lanczos`] : [];
    const { files } = await engine.run({
      label: "Processando",
      inputs,
      duration: len || undefined,
      outputs: [outName],
      args: ({ inputs: p, out: o }) => [
        ...(trim ? ["-ss", ts(ss)] : []), "-i", p[0],
        ...(p[1] ? [...(trim ? ["-ss", ts(ss)] : []), "-i", p[1]] : []),
        ...(trim ? ["-t", ts(len)] : []),
        ...(out === "mp3"
          ? ["-vn", "-map", p[1] ? "1:a:0" : "0:a:0", ...audioEncodeArgs("mp3", mp3Rate)]
          : ["-map", "0:v:0?", "-map", p[1] ? "1:a:0" : "0:a:0?",
             ...(needEncode ? [...vf, ...videoEncodeArgs("mp4", "high"), "-c:a", "aac", "-b:a", "192k"] : ["-c", "copy", "-bsf:a", "aac_adtstoasc"]),
             ...containerFlags("mp4")]),
        `${o}/${outName}`,
      ],
    }, { onLoad, onProgress: (p) => onProgress(0.5 + p * 0.5) });
    return files;
  });

  const preview = info && (info.kind === "video" || info.kind === "audio") ? info.url : null;

  return (
    <>
      <Section title="1. Link">
        <form className="flex flex-col gap-3 sm:flex-row" onSubmit={(e) => { e.preventDefault(); void analyze(); }}>
          <input className="field flex-1" type="url" inputMode="url" placeholder="https://exemplo.com/video.mp4  ·  https://…/playlist.m3u8  ·  link do YouTube/Vimeo (somente informações)"
            value={input} onChange={(e) => setInput(e.target.value)} aria-label="Link do vídeo" data-testid="url" />
          <Button type="submit" disabled={analyzing || job.running} data-testid="analyze">
            {analyzing ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />} Analisar
          </Button>
        </form>
        <p className="mt-2 text-xs text-muted">Use somente links de conteúdo que você tem direito de baixar (seus próprios arquivos, domínio público, licenças abertas ou fontes que autorizam o download).</p>
        {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
      </Section>

      {info && (
        <Section title="2. Informações">
          <div className="grid gap-5 md:grid-cols-[320px_1fr]">
            <div className="overflow-hidden rounded-lg bg-black">
              {info.platform === "youtube" ? <div ref={ytRef} className="aspect-video w-full" />
                : preview && info.kind === "video" ? <video src={preview} controls preload="metadata" className="aspect-video w-full" onLoadedMetadata={(e) => !duration && setDuration(e.currentTarget.duration || 0)} />
                : preview && info.kind === "audio" ? <div className="p-4"><audio src={preview} controls preload="metadata" className="w-full" onLoadedMetadata={(e) => !duration && setDuration(e.currentTarget.duration || 0)} /></div>
                : info.thumbnail ? <img src={info.thumbnail} alt="" className="aspect-video w-full object-cover" />
                : <div className="flex aspect-video items-center justify-center text-sm text-muted">Sem pré-visualização</div>}
            </div>
            <dl className="space-y-1.5 text-sm" data-testid="link-info">
              <div><dt className="inline text-muted">Título: </dt><dd className="inline font-medium">{info.title ?? "—"}</dd></div>
              {info.author && <div><dt className="inline text-muted">Autor: </dt><dd className="inline">{info.author}</dd></div>}
              <div><dt className="inline text-muted">Duração: </dt><dd className="inline">{duration ? formatDuration(duration) : ytDuration ? formatDuration(ytDuration) : "—"}</dd></div>
              {info.size ? <div><dt className="inline text-muted">Tamanho: </dt><dd className="inline">{formatBytes(info.size)}</dd></div> : null}
              <div><dt className="inline text-muted">Tipo: </dt><dd className="inline">{info.kind === "hls" ? "Playlist HLS (streaming adaptativo)" : info.kind === "video" ? "Arquivo de vídeo" : info.kind === "audio" ? "Arquivo de áudio" : info.kind === "page" ? "Página da web" : "Desconhecido"}{info.contentType ? ` (${info.contentType})` : ""}</dd></div>
              {info.kind !== "hls" && info.downloadable && <div><dt className="inline text-muted">Qualidade disponível: </dt><dd className="inline">arquivo original (uma única qualidade)</dd></div>}
              {variants.length > 0 && <div><dt className="inline text-muted">Qualidades disponíveis: </dt><dd className="inline">{variants.map((v) => (v.height ? `${v.height}p` : "áudio")).join(", ")}</dd></div>}
              {info.downloadable && <div><dt className="inline text-muted">Download pelo navegador: </dt><dd className="inline">{info.cors ? "direto (sem servidor)" : info.proxyAllowed ? "via proxy do site (origem sem CORS)" : "não permitido pela origem"}</dd></div>}
            </dl>
          </div>
          {!info.downloadable && info.reason && (
            <div className="mt-5 flex gap-3 rounded-card border border-warning/40 bg-warning/10 p-4 text-sm">
              <ShieldAlert size={18} className="mt-0.5 shrink-0 text-warning" />
              <div className="space-y-2">
                <p>{info.reason}</p>
                <p>Se o vídeo é seu ou você tem o arquivo, envie-o diretamente: <Link className="text-brand underline" href="/video/cutter">Cortar vídeo</Link> · <Link className="text-brand underline" href="/video/extract-audio">Extrair MP3</Link> · <Link className="text-brand underline" href="/video/converter">Converter</Link>{info.platform === "youtube" && <> · <a className="inline-flex items-center gap-1 text-brand underline" href="https://studio.youtube.com" target="_blank" rel="noopener noreferrer">YouTube Studio <ExternalLink size={12} /></a></>}</p>
              </div>
            </div>
          )}
          {encrypted && <p className="mt-4 text-sm text-danger">Esta playlist é protegida por criptografia/DRM ({playlist?.keyMethod}). Conteúdo protegido não é processado.</p>}
        </Section>
      )}

      {info?.downloadable && !encrypted && (
        <Section title="3. Exportação">
          <div className="space-y-5">
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="Formato">
                <Segmented value={isAudioOnly ? "mp3" : out} onChange={setOut} disabled={job.running} options={isAudioOnly ? [{ value: "mp3", label: "MP3" }] : [{ value: "mp4", label: "MP4 (vídeo)" }, { value: "mp3", label: "MP3 (somente áudio)" }]} />
              </Field>
              {variants.length > 0 ? (
                <Field label="Qualidade" htmlFor="lq"><Select id="lq" value={variantUri} onChange={setVariantUri} options={variants.map((v) => ({ value: v.uri, label: v.label }))} disabled={job.running} /></Field>
              ) : out === "mp4" && !isAudioOnly ? (
                <Field label="Qualidade (resolução máxima)" htmlFor="lq2" hint="Reduzir a resolução recodifica o vídeo."><Select id="lq2" value={quality} onChange={setQuality} disabled={job.running}
                  options={[{ value: 0, label: "Original" }, { value: 1080, label: "1080p" }, { value: 720, label: "720p" }, { value: 480, label: "480p" }, { value: 360, label: "360p" }]} /></Field>
              ) : null}
              {(out === "mp3" || isAudioOnly) && <Field label="Bitrate do MP3" htmlFor="lb"><Select id="lb" value={mp3Rate} onChange={setMp3Rate} options={bitrates.filter((b) => b.value >= 64)} disabled={job.running} /></Field>}
            </div>
            {variant === "process" && <Checkbox checked={trim} onChange={setTrim} label="Baixar somente um trecho" disabled={job.running} />}
            {trim && duration > 0 && (
              <TrimEditor src={info.kind === "hls" ? null : preview} kind={isAudioOnly ? "audio" : "video"} duration={duration} start={start} end={end}
                onChange={(s, e) => { setStart(s); setEnd(e); }} disabled={job.running} />
            )}
            {trim && !duration && <p className="text-sm text-muted">Carregando duração…</p>}
            {info.kind === "hls" && trim && <p className="text-xs text-muted">Em playlists HLS, apenas os segmentos do trecho escolhido são baixados.</p>}
            {info.kind !== "hls" && trim && <p className="text-xs text-muted">Para arquivos diretos, o arquivo inteiro é baixado e o recorte é feito no seu dispositivo.</p>}
          </div>
        </Section>
      )}

      {info?.downloadable && !encrypted && (
        <JobStatus job={job} onRun={run} runLabel={variant === "cut" ? "Recortar e exportar" : "Baixar e exportar"} disabled={!canRun}
          hint={mode === "proxy" ? "Usando o proxy do site (a origem não permite download direto pelo navegador)." : undefined} />
      )}
      {job.result && <Results items={job.result} />}
    </>
  );
}
