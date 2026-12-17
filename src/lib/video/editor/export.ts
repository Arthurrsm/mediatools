/**
 * Exportação: decodifica os vídeos com WebCodecs (Mediabunny), desenha cada
 * quadro com o mesmo compositor da prévia e codifica H.264/HEVC/AV1/VP9 no
 * hardware do computador. Áudio mixado no OfflineAudioContext.
 */
import {
  ALL_FORMATS, AudioBufferSource, BlobSource, BufferTarget, CanvasSource, Input, MovOutputFormat, Mp4OutputFormat, Output,
  QUALITY_HIGH, QUALITY_LOW, QUALITY_MEDIUM, QUALITY_VERY_HIGH, VideoSampleSink, WebMOutputFormat,
  getFirstEncodableAudioCodec, getFirstEncodableVideoCodec, type VideoCodec, type VideoSample,
} from "mediabunny";
import { engine } from "@/lib/engine/engine";
import { encodeWav } from "@/lib/audio/wav";
import { AppError, CancelledError } from "@/lib/errors";
import { mixdown } from "./audio";
import { CanvasPool, ctx2d, makeCanvas, type AnyCanvas } from "./effects";
import { renderFrame, videoNeeds, type RenderCtx } from "./render";
import type { Clip, MediaItem, Sequence } from "./model";

export type OutFormat = "mp4" | "webm" | "mov" | "gif" | "wav" | "mp3" | "m4a" | "png";
export type QualityId = "low" | "medium" | "high" | "very_high";
export interface ExportOpts {
  format: OutFormat; codec: "auto" | VideoCodec; width: number; height: number; fps: number; quality: QualityId; from: number; to: number;
  /** Mantém a transparência (só WebM, com VP9/VP8). */
  alpha?: boolean;
}
const Q = { low: QUALITY_LOW, medium: QUALITY_MEDIUM, high: QUALITY_HIGH, very_high: QUALITY_VERY_HIGH };

export function webCodecsOk() { return typeof VideoEncoder !== "undefined" && typeof VideoDecoder !== "undefined"; }

export async function encodableCodecs(w: number, h: number): Promise<VideoCodec[]> {
  if (!webCodecsOk()) return [];
  const out: VideoCodec[] = [];
  for (const c of ["avc", "hevc", "av1", "vp9", "vp8"] as VideoCodec[]) if (await getFirstEncodableVideoCodec([c], { width: w, height: h })) out.push(c);
  return out;
}

interface Hooks { onProgress: (p: number, label?: string) => void; signal: AbortSignal }

/** Fonte de quadros por clipe, decodificada em sequência (rápido e exato). */
class ClipDecoder {
  private gen: AsyncGenerator<VideoSample | null, void, unknown> | null = null;
  private seeker: HTMLVideoElement | null = null;
  private canvas: AnyCanvas;
  private last: VideoSample | null = null;
  constructor(private clip: Clip, private file: File, private media: MediaItem, private times: number[], private inputs: Map<string, Input>) {
    this.canvas = makeCanvas(media.width, media.height);
  }
  async init() {
    try {
      let input = this.inputs.get(this.media.id);
      if (!input) { input = new Input({ source: new BlobSource(this.file), formats: ALL_FORMATS }); this.inputs.set(this.media.id, input); }
      const track = await input.getPrimaryVideoTrack();
      if (!track || !(await track.canDecode())) throw new Error("sem decodificador");
      const sink = new VideoSampleSink(track);
      this.gen = sink.samplesAtTimestamps(this.times);
    } catch {
      // formato/codec que o WebCodecs não abre: busca quadro a quadro num <video>
      const v = document.createElement("video"); v.muted = true; v.preload = "auto"; v.src = URL.createObjectURL(this.file);
      await new Promise<void>((res, rej) => { v.onloadeddata = () => res(); v.onerror = () => rej(new AppError(`Não foi possível ler "${this.media.name}" para exportar.`)); });
      this.seeker = v;
    }
  }
  private idx = 0;
  async next(): Promise<AnyCanvas> {
    const t = this.times[this.idx++];
    const x = ctx2d(this.canvas);
    if (this.gen) {
      const r = await this.gen.next();
      const s = r.done ? null : r.value;
      if (s) { this.last?.close(); this.last = s; }
      if (this.last) { x.clearRect(0, 0, this.canvas.width, this.canvas.height); this.last.draw(x, 0, 0, this.canvas.width, this.canvas.height); }
    } else if (this.seeker) {
      const v = this.seeker;
      if (Math.abs(v.currentTime - t) > 1e-3) await new Promise<void>((res) => { v.onseeked = () => res(); v.currentTime = t; });
      x.drawImage(v, 0, 0, this.canvas.width, this.canvas.height);
    }
    return this.canvas;
  }
  get done() { return this.idx >= this.times.length; }
  async close() {
    this.last?.close(); this.last = null;
    try { await this.gen?.return(); } catch { /* ignora */ }
    if (this.seeker) { URL.revokeObjectURL(this.seeker.src); this.seeker.removeAttribute("src"); this.seeker.load(); }
    void this.clip;
  }
}

export async function exportSequence(
  seq: Sequence, media: Map<string, MediaItem>, files: Map<string, File>, buffers: Map<string, AudioBuffer>,
  images: RenderCtx["images"], o: ExportOpts, h: Hooks,
): Promise<Blob> {
  const check = () => { if (h.signal.aborted) throw new CancelledError(); };
  const from = Math.max(0, o.from), to = Math.max(from + 1 / o.fps, o.to);

  // ── só áudio ──
  if (o.format === "wav" || o.format === "mp3" || o.format === "m4a") {
    h.onProgress(0.05, "Mixando o áudio");
    const mix = await mixdown(seq, media, buffers, from, to); check();
    const wav = encodeWav([mix.getChannelData(0), mix.getChannelData(1)], mix.sampleRate);
    if (o.format === "wav") return wav;
    h.onProgress(0.5, "Codificando o áudio");
    const name = `audio.${o.format}`;
    const { files: out } = await engine.run({
      label: "Codificando áudio", inputs: [{ data: wav, name: "mix.wav" }], outputs: [name], duration: to - from,
      args: ({ inputs, out: d }) => ["-i", inputs[0], ...(o.format === "mp3" ? ["-c:a", "libmp3lame", "-b:a", "256k"] : ["-c:a", "aac", "-b:a", "256k"]), `${d}/${name}`],
    }, { onProgress: (p) => h.onProgress(0.5 + p * 0.5) });
    return out[0].blob;
  }

  if (!webCodecsOk()) throw new AppError("Seu navegador não tem WebCodecs, necessário para exportar vídeo. Use Chrome, Edge ou Firefox atualizados, ou o aplicativo para Windows.");

  const W = o.width - (o.width % 2), H = o.height - (o.height % 2);
  const canvas = makeCanvas(W, H) as OffscreenCanvas | HTMLCanvasElement;
  const ctx = ctx2d(canvas);
  const pool = new CanvasPool();
  const frames = Math.max(1, Math.round((to - from) * o.fps));
  const timeOf = (f: number) => from + f / o.fps;

  // 1ª passada: quais instantes cada clipe de vídeo vai precisar
  const needTimes = new Map<string, { clip: Clip; times: number[] }>();
  const perFrame: string[][] = [];
  for (let f = 0; f < frames; f++) {
    const needs = videoNeeds(seq, timeOf(f), media);
    perFrame.push(needs.map((n) => n.clip.id));
    for (const n of needs) {
      let e = needTimes.get(n.clip.id); if (!e) { e = { clip: n.clip, times: [] }; needTimes.set(n.clip.id, e); }
      e.times.push(n.src);
    }
  }
  const inputs = new Map<string, Input>();
  const decoders = new Map<string, ClipDecoder>();
  const lastUse = new Map<string, number>(); perFrame.forEach((ids, f) => ids.forEach((id) => lastUse.set(id, f)));

  // saída
  const isGif = o.format === "gif";
  const container = isGif ? "webm" : o.format;
  const format = container === "mp4" ? new Mp4OutputFormat({ fastStart: "in-memory" }) : container === "mov" ? new MovOutputFormat({ fastStart: "in-memory" }) : new WebMOutputFormat();
  const alpha = !!o.alpha && container === "webm" && !isGif;
  const candidates: VideoCodec[] = alpha ? (o.codec === "vp8" || o.codec === "vp9" ? [o.codec] : ["vp9", "vp8"])
    : o.codec !== "auto" ? [o.codec] : container === "webm" ? ["vp9", "av1", "vp8"] : ["avc", "hevc", "av1", "vp9"];
  const vcodec = await getFirstEncodableVideoCodec(candidates.filter((c) => format.getSupportedVideoCodecs().includes(c)), { width: W, height: H });
  if (!vcodec) throw new AppError(`Seu navegador não consegue codificar ${o.codec === "auto" ? "vídeo" : o.codec.toUpperCase()} em ${W}×${H} neste formato. Tente outra resolução, outro codec ou WebM.`);
  const output = new Output({ format, target: new BufferTarget() });
  const vsrc = new CanvasSource(canvas, { codec: vcodec, bitrate: Q[o.quality], keyFrameInterval: 2, latencyMode: "quality", alpha: alpha ? "keep" : "discard" });
  output.addVideoTrack(vsrc, { frameRate: o.fps });

  let asrc: AudioBufferSource | null = null;
  const hasAudio = !isGif && seq.clips.some((c) => c.media && (c.kind === "audio" || (c.kind === "video" && media.get(c.media)?.hasAudio)));
  if (hasAudio) {
    const acodec = await getFirstEncodableAudioCodec(format.getSupportedAudioCodecs().filter((c) => ["aac", "opus", "mp3", "vorbis"].includes(c)) as ("aac" | "opus")[]);
    if (acodec) { asrc = new AudioBufferSource({ codec: acodec, bitrate: o.quality === "low" ? 96000 : o.quality === "medium" ? 128000 : 192000 }); output.addAudioTrack(asrc); }
  }
  await output.start();

  try {
    if (asrc) {
      h.onProgress(0, "Mixando o áudio");
      const mix = await mixdown(seq, media, buffers, from, to); check();
      await asrc.add(mix); asrc.close();
    }
    const current = new Map<string, AnyCanvas>();
    const rc: RenderCtx = { seq, media, images, pool, frame: (c) => current.get(c.id) ?? null };
    const t0 = performance.now();
    for (let f = 0; f < frames; f++) {
      check();
      current.clear();
      for (const id of perFrame[f]) {
        let d = decoders.get(id);
        if (!d) {
          const e = needTimes.get(id)!; const m = media.get(e.clip.media ?? "")!; const file = files.get(m.id);
          if (!file) throw new AppError(`O arquivo "${m.name}" não está carregado. Importe-o de novo na biblioteca.`);
          d = new ClipDecoder(e.clip, file, m, e.times, inputs); await d.init(); decoders.set(id, d);
        }
        current.set(id, await d.next());
      }
      renderFrame(ctx, W, H, timeOf(f), rc);
      await vsrc.add(f / o.fps, 1 / o.fps);
      for (const id of perFrame[f]) if (lastUse.get(id) === f) { await decoders.get(id)?.close(); decoders.delete(id); }
      if (f % 3 === 0) {
        const el = (performance.now() - t0) / 1000, rate = (f + 1) / el;
        h.onProgress((f + 1) / frames * (isGif ? 0.8 : 1), `Quadro ${f + 1} de ${frames} · ${rate.toFixed(0)} q/s · faltam ~${Math.max(0, Math.round((frames - f) / rate))} s`);
      }
    }
    vsrc.close();
    await output.finalize();
  } catch (e) {
    await output.cancel().catch(() => undefined);
    throw e;
  } finally {
    for (const d of decoders.values()) await d.close();
    for (const i of inputs.values()) i.dispose?.();
  }
  const buf = (output.target as BufferTarget).buffer!;
  const blob = new Blob([buf], { type: container === "mp4" ? "video/mp4" : container === "mov" ? "video/quicktime" : "video/webm" });
  if (!isGif) return blob;
  h.onProgress(0.8, "Gerando o GIF (paleta de cores)");
  const { files: out } = await engine.run({
    label: "Gerando GIF", inputs: [{ data: blob, name: "in.webm" }], outputs: ["out.gif"], duration: to - from,
    args: ({ inputs: i, out: d }) => ["-i", i[0], "-vf", `fps=${Math.min(o.fps, 20)},split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4`, "-loop", "0", `${d}/out.gif`],
  }, { onProgress: (p) => h.onProgress(0.8 + p * 0.2) });
  return out[0].blob;
}

/** Quadro único em PNG (na resolução escolhida). */
export async function snapshotPng(rc: RenderCtx, t: number, W: number, H: number): Promise<Blob> {
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  renderFrame(c.getContext("2d")!, W, H, t, rc);
  return new Promise((res) => c.toBlob((b) => res(b!), "image/png"));
}
