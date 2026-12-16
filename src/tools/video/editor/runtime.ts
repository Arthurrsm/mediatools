/**
 * Parte "viva" do editor (fora do React): arquivos, áudio decodificado,
 * miniaturas, elementos <video> por clipe, prévia e reprodução.
 */
import { engine } from "@/lib/engine/engine";
import { AppError } from "@/lib/errors";
import { clipBuffer, decodeAudio, scheduleAudio, audibleClips } from "@/lib/video/editor/audio";
import { CanvasPool } from "@/lib/video/editor/effects";
import { clipEnd, seqDuration, sourceTime, uid, type Clip, type MediaItem, type Project, type Sequence } from "@/lib/video/editor/model";
import { renderFrame, videoNeeds, type RenderCtx } from "@/lib/video/editor/render";
import { loadFile, saveFile } from "@/lib/video/editor/store";

export interface Thumbs { step: number; urls: string[] }

function loadMeta(el: HTMLMediaElement, url: string): Promise<void> {
  return new Promise((res, rej) => {
    const to = setTimeout(() => rej(new Error("timeout")), 20000);
    el.onloadedmetadata = () => { clearTimeout(to); res(); };
    el.onerror = () => { clearTimeout(to); rej(new Error("não reproduzível")); };
    el.src = url;
  });
}

export class Runtime {
  files = new Map<string, File>();
  urls = new Map<string, string>();
  buffers = new Map<string, AudioBuffer>();
  images = new Map<string, ImageBitmap>();
  thumbs = new Map<string, Thumbs>();
  peaks = new Map<string, Float32Array>();
  pending = new Map<string, string>(); // mídia → etapa em andamento
  videos = new Map<string, HTMLVideoElement>();
  pool = new CanvasPool();
  canvas: HTMLCanvasElement | null = null;
  project!: Project;
  playing = false;
  t = 0;
  loop = false;
  private actx: AudioContext | null = null;
  private master: GainNode | null = null;
  private stopAudio: (() => void) | null = null;
  private ctxStart = 0; private playFrom = 0;
  private raf = 0; private renderQueued = false;
  onTime: (t: number) => void = () => {};
  onChange: () => void = () => {};
  onPlayState: (p: boolean) => void = () => {};
  skip = new Set<string>();
  masterVolume = 1;

  get seq(): Sequence { return this.project.seqs.find((s) => s.id === this.project.active) ?? this.project.seqs[0]; }
  get mediaMap() { return new Map(this.project.media.map((m) => [m.id, m])); }

  rc(): RenderCtx {
    return {
      seq: this.seq, media: this.mediaMap, images: this.images, pool: this.pool, skip: this.skip,
      frame: (c) => { const v = this.videos.get(c.id); return v && (v.readyState >= 2 || v.dataset.ok === "1") ? v : null; },
    };
  }

  // ── Importação ────────────────────────────────────────────────────────────
  async importFile(file: File, onStage?: (s: string) => void): Promise<MediaItem> {
    const id = uid();
    let f = file;
    const type = f.type || "";
    const isImg = type.startsWith("image/") || /\.(png|jpe?g|webp|gif|bmp|avif|svg)$/i.test(f.name);
    const isAud = type.startsWith("audio/") || /\.(mp3|wav|ogg|oga|m4a|aac|flac|opus|wma)$/i.test(f.name);
    let item: MediaItem;
    if (isImg) {
      const bmp = await createImageBitmap(f).catch(() => { throw new AppError(`Não foi possível abrir a imagem "${f.name}".`); });
      this.images.set(id, bmp);
      item = { id, name: f.name, kind: "image", duration: 0, width: bmp.width, height: bmp.height, hasAudio: false, size: f.size, mime: f.type };
    } else if (isAud) {
      const a = new Audio(); const url = URL.createObjectURL(f);
      let dur = 0;
      try { await loadMeta(a, url); dur = a.duration; } catch { /* lê pelo FFmpeg */ }
      a.removeAttribute("src"); a.load(); URL.revokeObjectURL(url);
      onStage?.("Decodificando o áudio");
      const buf = await decodeAudio(f, f.name, dur);
      if (!buf) throw new AppError(`Não foi possível ler o áudio de "${f.name}".`);
      this.buffers.set(id, buf); this.peaks.set(id, peaksOf(buf));
      item = { id, name: f.name, kind: "audio", duration: buf.duration, width: 0, height: 0, hasAudio: true, size: f.size, mime: f.type };
    } else {
      let v = document.createElement("video"); v.muted = true; v.preload = "auto";
      let url = URL.createObjectURL(f);
      try { await loadMeta(v, url); if (!v.videoWidth) throw new Error("sem imagem"); }
      catch {
        v.removeAttribute("src"); v.load(); URL.revokeObjectURL(url);
        onStage?.("Convertendo para um formato que o navegador reproduz (só na importação)");
        const { files } = await engine.run({
          label: "Convertendo vídeo para edição", inputs: [{ data: f, name: f.name }], outputs: ["proxy.mp4"],
          args: ({ inputs, out }) => ["-i", inputs[0], "-c:v", "libx264", "-preset", "ultrafast", "-crf", "20", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", `${out}/proxy.mp4`],
        });
        f = new File([files[0].blob], f.name.replace(/\.[^.]+$/, "") + ".mp4", { type: "video/mp4" });
        v = document.createElement("video"); v.muted = true; url = URL.createObjectURL(f);
        await loadMeta(v, url).catch(() => { throw new AppError(`O formato de "${file.name}" não é suportado.`); });
      }
      item = { id, name: file.name, kind: "video", duration: v.duration, width: v.videoWidth, height: v.videoHeight, hasAudio: false, size: f.size, mime: f.type };
      v.removeAttribute("src"); v.load(); URL.revokeObjectURL(url);
      onStage?.("Decodificando o áudio");
      const buf = await decodeAudio(f, f.name, v.duration);
      if (buf && hasSignal(buf)) { this.buffers.set(id, buf); this.peaks.set(id, peaksOf(buf)); item.hasAudio = true; }
    }
    this.files.set(id, f);
    this.urls.set(id, URL.createObjectURL(f));
    saveFile(id, f).catch(() => undefined);
    if (item.kind === "video") this.makeThumbs(item);
    return item;
  }

  /** Recarrega as mídias de um projeto salvo. */
  async hydrate(p: Project, given?: Map<string, File>) {
    for (const m of p.media) {
      if (this.files.has(m.id)) continue;
      const f = given?.get(m.id) ?? await loadFile(m.id).catch(() => undefined);
      if (!f) { this.pending.set(m.id, "Arquivo ausente — importe de novo"); continue; }
      if (given) saveFile(m.id, f).catch(() => undefined);
      this.files.set(m.id, f); this.urls.set(m.id, URL.createObjectURL(f));
      this.pending.set(m.id, "Carregando…"); this.onChange();
      try {
        if (m.kind === "image") this.images.set(m.id, await createImageBitmap(f));
        else if (m.hasAudio) { const b = await decodeAudio(f, f.name, m.duration); if (b) { this.buffers.set(m.id, b); this.peaks.set(m.id, peaksOf(b)); } }
        if (m.kind === "video") this.makeThumbs(m);
        this.pending.delete(m.id);
      } catch { this.pending.set(m.id, "Falha ao carregar"); }
      this.onChange(); this.requestRender();
    }
  }

  private async makeThumbs(m: MediaItem) {
    const v = document.createElement("video"); v.muted = true; v.preload = "auto"; v.src = this.urls.get(m.id)!;
    try { await new Promise<void>((r, j) => { v.onloadeddata = () => r(); v.onerror = () => j(); }); } catch { return; }
    const n = Math.max(2, Math.min(48, Math.ceil(m.duration / 1.5))); const step = m.duration / n;
    const c = document.createElement("canvas"); const h = 72; c.height = h; c.width = Math.round(h * m.width / Math.max(1, m.height));
    const x = c.getContext("2d")!; const urls: string[] = [];
    for (let i = 0; i < n; i++) {
      await new Promise<void>((r) => { const done = () => r(); v.onseeked = done; setTimeout(done, 1500); v.currentTime = Math.min(m.duration - 0.05, i * step + step / 2); });
      x.drawImage(v, 0, 0, c.width, c.height); urls.push(c.toDataURL("image/jpeg", 0.6));
      if (i % 6 === 5 || i === n - 1) { this.thumbs.set(m.id, { step, urls: urls.slice() }); this.onChange(); }
    }
    v.removeAttribute("src"); v.load();
  }

  // ── Elementos de vídeo por clipe ─────────────────────────────────────────
  videoFor(c: Clip): HTMLVideoElement | null {
    let v = this.videos.get(c.id);
    if (!v) {
      const url = this.urls.get(c.media ?? ""); if (!url) return null;
      v = document.createElement("video"); v.muted = true; v.playsInline = true; v.preload = "auto"; v.src = url;
      v.addEventListener("loadeddata", () => { v!.dataset.ok = "1"; this.requestRender(); });
      v.addEventListener("seeked", () => {
        const p = v!.dataset.pending; if (p !== undefined) { delete v!.dataset.pending; if (Math.abs(v!.currentTime - Number(p)) > 0.02) v!.currentTime = Number(p); }
        this.requestRender();
      });
      this.videos.set(c.id, v);
    }
    return v;
  }
  /** Remove elementos de clipes que não existem mais. */
  gc() {
    const ids = new Set(this.project.seqs.flatMap((s) => s.clips.map((c) => c.id)));
    for (const [id, v] of this.videos) if (!ids.has(id)) { v.pause(); v.removeAttribute("src"); v.load(); this.videos.delete(id); }
  }

  private seekEl(v: HTMLVideoElement, t: number) {
    if (v.seeking) { v.dataset.pending = String(t); return; }
    if (Math.abs(v.currentTime - t) > 0.01) v.currentTime = t;
  }

  syncVideos(t: number, playing: boolean) {
    const seq = this.seq, media = this.mediaMap;
    const active = new Set<string>();
    for (const n of videoNeeds(seq, t, media)) {
      const v = this.videoFor(n.clip); if (!v) continue; active.add(n.clip.id);
      if (playing && !n.clip.reverse && n.clip.speed <= 16) {
        v.playbackRate = Math.max(0.0625, n.clip.speed);
        if (v.paused) { v.currentTime = n.src; v.play().catch(() => undefined); }
        else if (Math.abs(v.currentTime - n.src) > 0.3) v.currentTime = n.src;
      } else {
        if (!v.paused) v.pause();
        this.seekEl(v, n.src);
      }
    }
    // pré-carrega o que vem a seguir
    for (const c of seq.clips) {
      if (c.kind !== "video" || active.has(c.id)) continue;
      const v = this.videos.get(c.id);
      if (c.start > t && c.start - t < 2) { const vv = this.videoFor(c); if (vv && vv.paused) this.seekEl(vv, sourceTime(c, 0, media.get(c.media ?? "")?.duration ?? 0)); }
      else if (v && !v.paused) v.pause();
    }
  }

  // ── Prévia ───────────────────────────────────────────────────────────────
  requestRender() {
    if (this.renderQueued || this.playing) return;
    this.renderQueued = true;
    requestAnimationFrame(() => { this.renderQueued = false; this.renderNow(); });
  }
  renderNow() {
    const cv = this.canvas; if (!cv || !this.project) return;
    const ctx = cv.getContext("2d"); if (!ctx) return;
    if (!this.playing) this.syncVideos(this.t, false);
    renderFrame(ctx, cv.width, cv.height, this.t, this.rc());
  }

  seek(t: number) {
    this.t = Math.max(0, t);
    if (this.playing) { this.pause(); this.t = Math.max(0, t); this.play(); return; }
    this.onTime(this.t); this.requestRender();
  }

  /** Prepara (em segundo plano) o áudio de todos os clipes. */
  async warmAudio() {
    const media = this.mediaMap;
    for (const c of audibleClips(this.seq, media)) { const b = this.buffers.get(c.media!); if (b) await clipBuffer(c, b).catch(() => undefined); }
  }

  async play() {
    if (this.playing) return;
    const seq = this.seq; const end = seqDuration(seq);
    if (end <= 0) return;
    if (this.t >= end - 0.02) this.t = 0;
    this.actx ??= new AudioContext({ latencyHint: "interactive", sampleRate: 48000 });
    if (this.actx.state === "suspended") await this.actx.resume();
    if (!this.master) { this.master = this.actx.createGain(); this.master.connect(this.actx.destination); }
    this.master.gain.value = this.masterVolume;
    this.playing = true; this.onPlayState(true);
    await this.startAudio();
    const tick = () => {
      if (!this.playing) return;
      const t = this.playFrom + (this.actx!.currentTime - this.ctxStart);
      const e = seqDuration(this.seq);
      if (t >= e) { if (this.loop) { this.pause(); this.t = 0; this.play(); return; } this.pause(); this.t = e; this.onTime(e); this.requestRender(); return; }
      this.t = Math.max(this.playFrom, t);
      this.syncVideos(this.t, true);
      const cv = this.canvas; if (cv) renderFrame(cv.getContext("2d")!, cv.width, cv.height, this.t, this.rc());
      this.onTime(this.t);
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }
  private async startAudio() {
    this.stopAudio?.(); this.stopAudio = null;
    const ctx = this.actx!;
    this.playFrom = this.t; this.ctxStart = ctx.currentTime + 0.12;
    const stop = await scheduleAudio(ctx, this.master!, this.seq, this.mediaMap, this.buffers, this.playFrom, this.ctxStart);
    // se o preparo demorou, realinha o relógio
    if (ctx.currentTime > this.ctxStart) { stop(); this.ctxStart = ctx.currentTime + 0.05; this.stopAudio = await scheduleAudio(ctx, this.master!, this.seq, this.mediaMap, this.buffers, this.playFrom, this.ctxStart); }
    else this.stopAudio = stop;
    if (!this.playing) { this.stopAudio?.(); this.stopAudio = null; }
  }
  /** Chamado quando o projeto muda durante a reprodução. */
  async refreshAudio() { if (this.playing) { this.t = this.playFrom + (this.actx!.currentTime - this.ctxStart); await this.startAudio(); } }
  pause() {
    if (!this.playing) return;
    this.playing = false; cancelAnimationFrame(this.raf);
    this.stopAudio?.(); this.stopAudio = null;
    for (const v of this.videos.values()) v.pause();
    this.onPlayState(false); this.onTime(this.t); this.requestRender();
  }
  setVolume(v: number) { this.masterVolume = v; if (this.master) this.master.gain.value = v; }

  dispose() {
    this.pause();
    for (const v of this.videos.values()) { v.removeAttribute("src"); v.load(); }
    for (const u of this.urls.values()) URL.revokeObjectURL(u);
    this.actx?.close().catch(() => undefined);
  }
}

function hasSignal(b: AudioBuffer) {
  const d = b.getChannelData(0); for (let i = 0; i < d.length; i += 97) if (Math.abs(d[i]) > 1e-4) return true;
  return false;
}
export function peaksOf(b: AudioBuffer, perSec = 100): Float32Array {
  const d = b.getChannelData(0), n = Math.max(1, Math.ceil(b.duration * perSec)), size = Math.max(1, Math.floor(d.length / n));
  const out = new Float32Array(n); let mx = 0;
  for (let i = 0; i < n; i++) { let m = 0; for (let j = i * size, e = Math.min(d.length, j + size); j < e; j += 4) { const v = Math.abs(d[j]); if (v > m) m = v; } out[i] = m; if (m > mx) mx = m; }
  if (mx > 0) for (let i = 0; i < n; i++) out[i] /= mx;
  return out;
}
export { clipEnd };
