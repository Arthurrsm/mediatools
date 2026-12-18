"use client";
/**
 * Editor de vídeo completo, 100% local: multifaixa, títulos, formas, efeitos,
 * filtros, transições, máscaras, recorte de cor, quadros-chave, animações,
 * velocidade, áudio com efeitos, narração, legendas automáticas, texto para fala
 * e exportação acelerada pelo hardware (WebCodecs).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as RPE } from "react";
import {
  Play, Pause, SkipBack, SkipForward, ChevronsLeft, ChevronsRight, Scissors, Trash2, Copy, Undo2, Redo2, Magnet, ZoomIn, ZoomOut,
  Download, Camera, Repeat, Maximize, Volume2, Plus, Flag, Snowflake, Unlink, Rows3, AudioLines, X, FolderOpen,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/Fields";
import { downloadBlob } from "@/lib/files";
import { formatBytes, baseName } from "@/lib/format";
import { toUserMessage, isCancelled, AppError } from "@/lib/errors";
import { engine } from "@/lib/engine/engine";
import { segmentsToCues } from "@/lib/subtitles/segment";
import { parseSubtitles, readTextFile, subtitleBlob } from "@/lib/subtitles";
import { encodeWav } from "@/lib/audio/wav";
import {
  clipEnd, defaultShape, defaultText, fixTransitions, isFree, mainTrack, newClip, newProject, newSequence, packTrack, seqDuration, snapFrame,
  sourceSpan, sourceTime, splitClip, uid, cutsOf, type Clip, type MediaItem, type Project, type Sequence, type ShapeType, type Track,
} from "@/lib/video/editor/model";
import { clipGeom, activeTransition, clipAt } from "@/lib/video/editor/render";
import { mixdown, renderSfx, clipBuffer } from "@/lib/video/editor/audio";
import { encodableCodecs, exportSequence, snapshotPng, webCodecsOk, type OutFormat, type QualityId } from "@/lib/video/editor/export";
import { deleteProject, listProjects, loadProject, packProject, saveProject, unpackProject } from "@/lib/video/editor/store";
import { MenuBar, type MenuEntry } from "@/tools/image/editor/parts";
import { Runtime } from "./editor/runtime";
import { Timeline, type DragItem } from "./editor/Timeline";
import { Library } from "./editor/Library";
import { ClipInspector, SequenceInspector, TransitionInspector, TEXT_PRESETS, newFx } from "./editor/Inspector";

const fmtTime = (t: number, fps: number) => {
  const m = Math.floor(t / 60), s = Math.floor(t % 60), f = Math.floor((t % 1) * fps + 1e-6);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}:${String(f).padStart(2, "0")}`;
};
const isTyping = (e: Event) => { const el = e.target as HTMLElement; return !!el.closest("input, textarea, select, [contenteditable]"); };

export default function VideoEditor() {
  const rtRef = useRef<Runtime | null>(null);
  if (!rtRef.current) rtRef.current = new Runtime();
  const rt = rtRef.current;
  const [proj, setProj] = useState<Project>(() => newProject());
  const projRef = useRef(proj); projRef.current = proj; rt.project = proj;
  const hist = useRef<{ past: Project[]; future: Project[]; lastKey: string | null; lastAt: number }>({ past: [], future: [], lastKey: null, lastAt: 0 });
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [selTrans, setSelTrans] = useState<string | null>(null);
  const [pps, setPps] = useState(60);
  const [version, setVersion] = useState(0);
  const [toast, setToast] = useState<{ text: string; err?: boolean } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [capBusy, setCapBusy] = useState<string | null>(null);
  const [ttsBusy, setTtsBusy] = useState<string | null>(null);
  const [aiBusy, setAiBusy] = useState<string | null>(null);
  const [showExport, setShowExport] = useState(false);
  const [showProjects, setShowProjects] = useState<Project[] | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loop, setLoop] = useState(false);
  const [vol, setVol] = useState(1);
  const clipboard = useRef<Clip[]>([]);
  const say = useCallback((text: string, err = false) => { setToast({ text, err }); window.setTimeout(() => setToast((t) => (t?.text === text ? null : t)), err ? 9000 : 4000); }, []);

  const seq = proj.seqs.find((s) => s.id === proj.active) ?? proj.seqs[0];
  const media = useMemo(() => new Map(proj.media.map((m) => [m.id, m])), [proj.media]);
  const selClips = seq.clips.filter((c) => selected.has(c.id));
  const one = selClips.length === 1 ? selClips[0] : null;
  const total = seqDuration(seq);

  // ── runtime ──
  useEffect(() => {
    rt.onTime = (t) => setTime(t);
    rt.onPlayState = (p) => setPlaying(p);
    rt.onChange = () => setVersion((v) => v + 1);
    return () => rt.dispose();
  }, [rt]);
  useEffect(() => { rt.loop = loop; }, [rt, loop]);
  useEffect(() => { rt.setVolume(vol); }, [rt, vol]);

  // ── projeto: carregar o último e salvar sozinho ──
  useEffect(() => {
    (async () => {
      try {
        const list = await listProjects();
        if (list[0]) { setProj(list[0]); rt.project = list[0]; await rt.hydrate(list[0]); }
      } catch { /* sem IndexedDB: segue em memória */ }
      setLoaded(true);
    })();
  }, [rt]);
  useEffect(() => {
    if (!loaded) return;
    const h = window.setTimeout(() => { saveProject({ ...proj, updated: Date.now() }).catch(() => undefined); }, 800);
    return () => window.clearTimeout(h);
  }, [proj, loaded]);

  // sempre que o projeto muda: limpa, redesenha e (se tocando) reagenda o áudio
  useEffect(() => {
    rt.gc(); rt.requestRender();
    const h = window.setTimeout(() => { if (rt.playing) rt.refreshAudio(); else rt.warmAudio(); }, 250);
    return () => window.clearTimeout(h);
  }, [proj, rt]);

  // ── histórico ──
  const commitProject = useCallback((fn: (p: Project) => Project, key?: string) => {
    setProj((p0) => {
      const next = fn(p0); if (next === p0) return p0;
      const h = hist.current; const now = Date.now();
      if (!key || key !== h.lastKey || now - h.lastAt > 1500) { h.past.push(p0); if (h.past.length > 150) h.past.shift(); h.future = []; }
      h.lastKey = key ?? null; h.lastAt = now;
      return { ...next, updated: now };
    });
  }, []);
  const commit = useCallback((fn: (s: Sequence) => Sequence, key?: string) => {
    commitProject((p) => ({
      ...p, seqs: p.seqs.map((s) => {
        if (s.id !== p.active) return s;
        let n = fn(s); if (n === s) return s;
        if (p.magnetic) { const mt = mainTrack(n); if (mt) n = packTrack(n, mt.id); }
        return fixTransitions(n);
      }),
    }), key);
  }, [commitProject]);
  const undo = () => { const h = hist.current; const prev = h.past.pop(); if (!prev) return; h.future.push(projRef.current); h.lastKey = null; setProj(prev); };
  const redo = () => { const h = hist.current; const nx = h.future.pop(); if (!nx) return; h.past.push(projRef.current); h.lastKey = null; setProj(nx); };
  const updClip = useCallback((id: string) => (fn: (c: Clip) => Clip, key?: string) => commit((s) => ({ ...s, clips: s.clips.map((c) => (c.id === id ? fn(c) : c)) }), key), [commit]);

  const seek = useCallback((t: number) => { const tt = Math.max(0, snapFrame(t, seq.fps)); rt.seek(tt); setTime(tt); }, [rt, seq.fps]);

  // ── colocação de clipes ──
  const place = (s: Sequence, c: Clip, kind: Track["kind"], prefer: string | null): Sequence => {
    const tracks = s.tracks.filter((t) => t.kind === kind && !t.locked);
    const order = prefer ? [...tracks.filter((t) => t.id === prefer), ...tracks.filter((t) => t.id !== prefer)] : kind === "visual" ? [...tracks].reverse() : tracks;
    for (const tr of order) if (isFree(s, tr.id, c.start, c.dur, new Set())) return { ...s, clips: [...s.clips, { ...c, track: tr.id }] };
    const nt: Track = { id: uid(), kind, name: kind === "visual" ? `Faixa ${s.tracks.filter((t) => t.kind === "visual").length + 1}` : `Áudio ${s.tracks.filter((t) => t.kind === "audio").length + 1}`, muted: false, hidden: false, locked: false };
    const tracks2 = kind === "visual" ? [nt, ...s.tracks] : [...s.tracks, nt];
    return { ...s, tracks: tracks2, clips: [...s.clips, { ...c, track: nt.id }] };
  };

  const addMediaClip = (m: MediaItem, t: number, track: string | null) => {
    const kind = m.kind === "audio" ? "audio" : "visual";
    const dur = m.kind === "image" ? 5 : m.duration;
    const c = newClip(m.kind === "audio" ? "audio" : m.kind === "image" ? "image" : "video", "", snapFrame(t, seq.fps), Math.max(1 / seq.fps, dur), { media: m.id });
    commit((s) => {
      let s2 = s;
      if (!s.clips.length && m.kind === "video" && m.width && m.height) {
        const k = Math.min(1, 3840 / Math.max(m.width, m.height)); s2 = { ...s, w: Math.round(m.width * k / 2) * 2, h: Math.round(m.height * k / 2) * 2 };
      }
      return place(s2, c, kind, track && s.tracks.find((x) => x.id === track)?.kind === kind ? track : null);
    });
    setSelected(new Set([c.id]));
  };

  const addItem = (item: DragItem, track: string | null = null, t = time, clipId: string | null = null) => {
    const at = snapFrame(t, seq.fps);
    switch (item.kind) {
      case "media": { const m = media.get(item.id); if (m) addMediaClip(m, at, track); return; }
      case "text": {
        const pr = TEXT_PRESETS.find((x) => x.id === item.id);
        const c = newClip("text", "", at, 3, { text: { ...defaultText(), ...pr?.s, ...(item.extra as object) }, y: pr?.s.caption ? 0.82 : 0.5 });
        commit((s) => place(s, c, "visual", track)); setSelected(new Set([c.id])); return;
      }
      case "shape": { const c = newClip("shape", "", at, 5, { shape: defaultShape(item.id as ShapeType) }); commit((s) => place(s, c, "visual", track)); setSelected(new Set([c.id])); return; }
      case "color": { const c = newClip("color", "", at, 5, { color: item.id }); commit((s) => place(s, c, "visual", track)); setSelected(new Set([c.id])); return; }
      case "adjust": { const c = newClip("adjust", "", at, 5, {}); commit((s) => place(s, c, "visual", track ?? s.tracks.find((x) => x.kind === "visual")?.id ?? null)); setSelected(new Set([c.id])); return; }
      case "effect": case "look": {
        const target = clipId ?? (one && one.kind !== "audio" ? one.id : null);
        const fx = newFx(item.kind === "look" ? `look:${item.id}` : item.id);
        if (target) { commit((s) => ({ ...s, clips: s.clips.map((c) => (c.id === target ? { ...c, fx: [...c.fx, fx] } : c)) })); setSelected(new Set([target])); say("Efeito aplicado. Ajuste na aba Efeitos do painel à direita."); }
        else { const c = newClip("adjust", "", at, Math.max(3, Math.min(10, total - at || 5)), { fx: [fx] }); commit((s) => place(s, c, "visual", s.tracks.find((x) => x.kind === "visual")?.id ?? null)); setSelected(new Set([c.id])); say("Criada uma camada de ajuste com o efeito (vale para tudo abaixo dela)."); }
        return;
      }
      case "transition": {
        const tracks = track ? [track] : one ? [one.track] : seq.tracks.filter((x) => x.kind === "visual").map((x) => x.id);
        let best: { a: Clip; at: number; track: string } | null = null, bd = Infinity;
        for (const tr of tracks) for (const cut of cutsOf(seq, tr)) { const d = Math.abs(cut.at - t); if (d < bd) { bd = d; best = { a: cut.a, at: cut.at, track: tr }; } }
        if (!best) { say("Coloque dois clipes encostados na mesma faixa para usar uma transição.", true); return; }
        const b = best;
        const ex = seq.transitions.find((x) => x.after === b.a.id);
        commit((s) => ({ ...s, transitions: ex ? s.transitions.map((x) => (x.id === ex.id ? { ...x, type: item.id } : x)) : [...s.transitions, { id: uid(), track: b.track, after: b.a.id, dur: 0.8, type: item.id }] }));
        say("Transição aplicada no corte."); return;
      }
      case "sfx": {
        (async () => { const f = await renderSfx(item.id); const m = await importOne(f); if (m) addMediaClip(m, at, track); })(); return;
      }
    }
  };

  // ── importação ──
  const importOne = async (f: File): Promise<MediaItem | null> => {
    try {
      setBusy(`Importando ${f.name}…`);
      const m = await rt.importFile(f, (st) => setBusy(`${f.name}: ${st}…`));
      commitProject((p) => ({ ...p, media: [...p.media, m] }));
      return m;
    } catch (e) { say(toUserMessage(e), true); return null; } finally { setBusy(null); }
  };
  const importFiles = async (files: File[], track: string | null = null, t: number | null = null) => {
    let at = t;
    for (const f of files) {
      const m = await importOne(f);
      if (m && at !== null) { addMediaClip(m, at, track); at += m.kind === "image" ? 5 : m.duration; }
    }
  };

  // ── edição ──
  const targets = () => (selClips.length ? selClips : seq.clips.filter((c) => c.start < time && clipEnd(c) > time && !seq.tracks.find((t) => t.id === c.track)?.locked));
  const split = () => {
    const list = targets(); if (!list.length) return;
    const newIds: string[] = [];
    commit((s) => {
      let clips = s.clips;
      for (const c of list) { const r = splitClip(c, time, s.fps); if (r) { clips = clips.flatMap((x) => (x.id === c.id ? r : [x])); newIds.push(r[1].id); } }
      return { ...s, clips };
    });
    if (newIds.length) setSelected(new Set(newIds));
  };
  const del = (ripple = false) => {
    if (selTrans) { commit((s) => ({ ...s, transitions: s.transitions.filter((x) => x.id !== selTrans) })); setSelTrans(null); return; }
    if (!selClips.length) return;
    commit((s) => {
      let clips = s.clips.filter((c) => !selected.has(c.id));
      if (ripple) {
        for (const c of [...selClips].sort((a, b) => b.start - a.start)) clips = clips.map((x) => (x.track === c.track && x.start >= clipEnd(c) - 1e-6 ? { ...x, start: Math.max(0, x.start - c.dur) } : x));
      }
      return { ...s, clips };
    });
    setSelected(new Set());
  };
  const duplicate = () => {
    if (!selClips.length) return;
    const ids: string[] = [];
    commit((s) => {
      let s2 = s;
      for (const c of selClips) { const n = { ...c, id: uid(), start: clipEnd(c) }; ids.push(n.id); const tr = s.tracks.find((t) => t.id === c.track)!; s2 = place(s2, n, tr.kind, c.track); }
      return s2;
    });
    setSelected(new Set(ids));
  };
  const copy = () => { clipboard.current = selClips.map((c) => ({ ...c })); if (selClips.length) say(`${selClips.length} clipe(s) copiado(s).`); };
  const paste = () => {
    const list = clipboard.current; if (!list.length) return;
    const t0 = Math.min(...list.map((c) => c.start)); const ids: string[] = [];
    commit((s) => {
      let s2 = s;
      for (const c of list) { const n = { ...c, id: uid(), start: time + (c.start - t0) }; ids.push(n.id); const tr = s.tracks.find((t) => t.id === c.track); s2 = place(s2, n, tr?.kind ?? (c.kind === "audio" ? "audio" : "visual"), tr ? c.track : null); }
      return s2;
    });
    setSelected(new Set(ids));
  };
  const freeze = async () => {
    const c = one; if (!c || c.kind !== "video") { say("Selecione um clipe de vídeo e posicione o cursor no quadro.", true); return; }
    const m = media.get(c.media!)!; const v = rt.videos.get(c.id); if (!v) return;
    const local = Math.max(0, Math.min(c.dur - 1e-3, time - c.start));
    const st = sourceTime(c, local, m.duration);
    await new Promise<void>((r) => { if (Math.abs(v.currentTime - st) < 0.01) r(); else { v.onseeked = () => r(); v.currentTime = st; } });
    const cv = document.createElement("canvas"); cv.width = m.width; cv.height = m.height; cv.getContext("2d")!.drawImage(v, 0, 0);
    const blob = await new Promise<Blob>((r) => cv.toBlob((b) => r(b!), "image/png"));
    const im = await rt.importFile(new File([blob], `Quadro congelado ${local.toFixed(2)}s.png`, { type: "image/png" }));
    commitProject((p) => ({ ...p, media: [...p.media, im] }));
    const fd = 2;
    commit((s) => {
      const at = snapFrame(time, s.fps);
      const pushed = s.clips.map((x) => (x.track === c.track && x.start >= at - 1e-6 && x.id !== c.id ? { ...x, start: x.start + fd } : x));
      let clips = pushed;
      const r = splitClip(c, at, s.fps);
      if (r) clips = clips.flatMap((x) => (x.id === c.id ? [r[0], { ...r[1], start: r[1].start + fd }] : [x]));
      const img = newClip("image", c.track, at, fd, { media: im.id, x: c.x, y: c.y, scale: c.scale, rot: c.rot, fit: c.fit, crop: c.crop, flipH: c.flipH, flipV: c.flipV, fx: c.fx });
      return { ...s, clips: [...clips, img] };
    });
    say("Quadro congelado por 2 s.");
  };
  const detach = () => {
    const c = one; if (!c || c.kind !== "video") return;
    const a = newClip("audio", "", c.start, c.dur, { media: c.media, in: c.in, speed: c.speed, reverse: c.reverse, volume: c.volume, kf: c.kf.volume ? { volume: c.kf.volume } : {}, fadeIn: c.fadeIn, fadeOut: c.fadeOut, afx: c.afx, pitch: c.pitch, normalize: c.normalize });
    commit((s) => place({ ...s, clips: s.clips.map((x) => (x.id === c.id ? { ...x, mute: true } : x)) }, a, "audio", null));
    setSelected(new Set([a.id])); say("Áudio separado numa faixa de áudio.");
  };
  const addMarker = () => commit((s) => ({ ...s, markers: s.markers.some((m) => Math.abs(m - time) < 1e-3) ? s.markers.filter((m) => Math.abs(m - time) >= 1e-3) : [...s.markers, time].sort((a, b) => a - b) }));
  const addTrack = (kind: Track["kind"]) => commit((s) => {
    const nt: Track = { id: uid(), kind, name: kind === "visual" ? `Faixa ${s.tracks.filter((t) => t.kind === "visual").length + 1}` : `Áudio ${s.tracks.filter((t) => t.kind === "audio").length + 1}`, muted: false, hidden: false, locked: false };
    return { ...s, tracks: kind === "visual" ? [nt, ...s.tracks] : [...s.tracks, nt] };
  });

  // ── IA e processamento ──
  const bgWorker = useRef<Worker | null>(null);
  const removeBg = async () => {
    const c = one; if (!c || c.kind !== "image") return;
    const f = rt.files.get(c.media!); if (!f) return;
    setAiBusy("Preparando…");
    try {
      bgWorker.current ??= new Worker(new URL("../../workers/bgremove.worker.ts", import.meta.url), { type: "module" });
      const w = bgWorker.current;
      const out = await new Promise<{ alpha: Uint8Array; width: number; height: number }>((res, rej) => {
        w.onmessage = (ev) => { const m = ev.data; if (m.type === "download") setAiBusy(`Baixando o modelo… ${m.total ? Math.round(m.loaded / m.total * 100) + "%" : ""}`); else if (m.type === "running") setAiBusy("Recortando o fundo…"); else if (m.type === "done") res(m); else if (m.type === "error") rej(new Error(m.message)); };
        w.onerror = (ev) => rej(new Error(ev.message || "Falha ao carregar o modelo."));
        w.postMessage({ blob: f, model: "fast", origin: location.origin });
      });
      const bmp = rt.images.get(c.media!)!; const cv = document.createElement("canvas"); cv.width = out.width; cv.height = out.height;
      const x = cv.getContext("2d")!; x.drawImage(bmp, 0, 0, out.width, out.height); const d = x.getImageData(0, 0, out.width, out.height);
      for (let i = 0; i < out.alpha.length; i++) d.data[i * 4 + 3] = out.alpha[i]; x.putImageData(d, 0, 0);
      const blob = await new Promise<Blob>((r) => cv.toBlob((b) => r(b!), "image/png"));
      const m = await rt.importFile(new File([blob], `${baseName(f.name)} (sem fundo).png`, { type: "image/png" }));
      commitProject((p) => ({ ...p, media: [...p.media, m] }));
      updClip(c.id)((cc) => ({ ...cc, bgRemoved: m.id }));
      say("Fundo removido.");
    } catch (e) { bgWorker.current?.terminate(); bgWorker.current = null; say(`Não foi possível remover o fundo: ${toUserMessage(e)}`, true); }
    finally { setAiBusy(null); }
  };
  const processClip = async (mode: "stabilize" | "enhance") => {
    const c = one; if (!c || c.kind !== "video") return;
    const m = media.get(c.media!)!; const f = rt.files.get(m.id); if (!f) return;
    const a = c.in, len = sourceSpan(c);
    const vf = mode === "stabilize"
      ? "deshake=rx=32:ry=32:edge=mirror,scale=trunc(iw/2)*2:trunc(ih/2)*2"
      : `hqdn3d=3:3:6:6,unsharp=5:5:0.9:5:5:0.0${m.height < 1440 ? `,scale=-2:${Math.min(1440, m.height * 2)}:flags=lanczos` : ""}`;
    setAiBusy(mode === "stabilize" ? "Estabilizando…" : "Melhorando…");
    try {
      const { files } = await engine.run({
        label: mode === "stabilize" ? "Estabilizando o trecho" : "Melhorando o trecho", inputs: [{ data: f, name: f.name }], outputs: ["out.mp4"], duration: len,
        args: ({ inputs, out }) => ["-ss", String(a), "-i", inputs[0], "-t", String(len), "-vf", vf, "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", `${out}/out.mp4`],
      }, { onProgress: (p) => setAiBusy(`${mode === "stabilize" ? "Estabilizando" : "Melhorando"}… ${Math.round(p * 100)}%`) });
      const nm = await rt.importFile(new File([files[0].blob], `${baseName(m.name)} (${mode === "stabilize" ? "estabilizado" : "melhorado"}).mp4`, { type: "video/mp4" }));
      commitProject((p) => ({ ...p, media: [...p.media, nm] }));
      updClip(c.id)((cc) => ({ ...cc, media: nm.id, in: cc.reverse ? 0 : 0 }));
      say(mode === "stabilize" ? "Trecho estabilizado." : "Trecho melhorado.");
    } catch (e) { say(toUserMessage(e), true); } finally { setAiBusy(null); }
  };

  const runWorker = <T,>(w: Worker, msg: unknown, transfer: Transferable[], on: (d: { type: string; [k: string]: unknown }) => T | undefined): Promise<T> => new Promise((res, rej) => {
    w.onmessage = (ev) => { const d = ev.data; if (d.type === "error") rej(new AppError(String(d.message))); else { const r = on(d); if (r !== undefined) res(r); } };
    w.onerror = (ev) => rej(new Error(ev.message || "Falha no processamento"));
    w.postMessage(msg, transfer);
  });

  const captions = async (o: { model: string; lang: string; style: string; source: "all" | "selected" }) => {
    if (o.source === "selected" && !one) return;
    setCapBusy("Preparando o áudio…");
    const w = new Worker(new URL("../../workers/whisper.worker.ts", import.meta.url), { type: "module" });
    try {
      let buf: AudioBuffer, offset = 0;
      if (o.source === "selected" && one) { const b = rt.buffers.get(one.media ?? ""); if (!b) throw new AppError("O clipe selecionado não tem áudio."); buf = await clipBuffer(one, b); offset = one.start; }
      else { if (total <= 0) throw new AppError("A linha do tempo está vazia."); buf = await mixdown(seq, media, rt.buffers, 0, total); }
      // 16 kHz mono
      const ctx = new OfflineAudioContext(1, Math.ceil(buf.duration * 16000), 16000); const s = ctx.createBufferSource(); s.buffer = buf; s.connect(ctx.destination); s.start();
      const pcm = (await ctx.startRendering()).getChannelData(0).slice();
      const segs = await runWorker<{ start: number; end: number; text: string }[]>(w, { audio: pcm, model: o.model, language: o.lang || null, origin: location.origin }, [pcm.buffer], (d) => {
        if (d.type === "download") setCapBusy(`Baixando o modelo… ${formatBytes(Number(d.loaded))}`);
        else if (d.type === "ready") setCapBusy("Transcrevendo…");
        else if (d.type === "progress") setCapBusy(`Transcrevendo… ${Math.round(Number(d.p) * 100)}%`);
        else if (d.type === "done") return d.segments as { start: number; end: number; text: string }[];
        return undefined;
      });
      const cues = segmentsToCues(segs, 42, 42);
      if (!cues.length) throw new AppError("Nenhuma fala reconhecida.");
      addCaptionClips(cues.map((c) => ({ ...c, start: c.start + offset, end: c.end + offset })), o.style);
      say(`${cues.length} legendas criadas numa faixa própria.`);
    } catch (e) { say(`Legendas: ${toUserMessage(e)}`, true); } finally { w.terminate(); setCapBusy(null); }
  };
  const addCaptionClips = (cues: { start: number; end: number; text: string }[], style: string) => {
    const pr = TEXT_PRESETS.find((x) => x.id === style) ?? TEXT_PRESETS[2];
    const link = uid();
    commit((s) => {
      const tr: Track = { id: uid(), kind: "visual", name: "Legendas", muted: false, hidden: false, locked: false };
      const clips = cues.map((c, i) => {
        const end = Math.min(c.end, cues[i + 1]?.start ?? Infinity);
        return newClip("text", tr.id, snapFrame(c.start, s.fps), Math.max(1 / s.fps, snapFrame(end - c.start, s.fps)), { text: { ...defaultText(), size: 0.05, weight: 800, stroke: 0.12, strokeColor: "#000000", shadow: false, ...pr.s, caption: true, text: c.text, maxWidth: 0.85 }, y: 0.84, linked: link });
      });
      return { ...s, tracks: [tr, ...s.tracks], clips: [...s.clips, ...clips] };
    });
  };
  const importSrt = async (f: File) => {
    try { const { cues } = parseSubtitles(await readTextFile(f), f.name); addCaptionClips(cues, "caption"); say(`${cues.length} legendas importadas.`); } catch (e) { say(toUserMessage(e), true); }
  };
  const exportSrt = () => {
    const caps = seq.clips.filter((c) => c.kind === "text" && c.text?.caption).sort((a, b) => a.start - b.start);
    if (!caps.length) { say("Não há legendas na linha do tempo.", true); return; }
    downloadBlob(subtitleBlob(caps.map((c) => ({ start: c.start, end: clipEnd(c), text: c.text!.text })), "srt"), `${proj.name}.srt`);
  };
  const tts = async (o: { text: string; model: string }) => {
    setTtsBusy("Carregando a voz…");
    const w = new Worker(new URL("../../workers/tts.worker.ts", import.meta.url), { type: "module" });
    try {
      const r = await runWorker<{ audio: Float32Array; sampleRate: number }>(w, { text: o.text, model: o.model, origin: location.origin }, [], (d) => {
        if (d.type === "download") setTtsBusy(`Baixando a voz… ${formatBytes(Number(d.loaded))}`);
        else if (d.type === "running" || d.type === "progress") setTtsBusy("Falando…");
        else if (d.type === "done") return { audio: d.audio as Float32Array, sampleRate: Number(d.sampleRate) };
        return undefined;
      });
      const f = new File([encodeWav([r.audio], r.sampleRate)], `Voz - ${o.text.slice(0, 24)}.wav`, { type: "audio/wav" });
      const m = await importOne(f); if (m) addMediaClip(m, time, null);
    } catch (e) { say(`Voz: ${toUserMessage(e)}`, true); } finally { w.terminate(); setTtsBusy(null); }
  };
  const onRecord = async (b: Blob) => {
    const ext = b.type.includes("ogg") ? "ogg" : b.type.includes("mp4") ? "m4a" : "webm";
    const m = await importOne(new File([b], `Narração ${new Date().toLocaleTimeString("pt-BR")}.${ext}`, { type: b.type }));
    if (m) addMediaClip(m, time, null);
  };

  // ── seleção em bloco ──
  /** Seleciona todos os clipes (de todas as faixas) que começam depois do cursor, ou antes dele. */
  const selectFrom = (dir: "after" | "before") => {
    const ids = seq.clips.filter((c) => (dir === "after" ? clipEnd(c) > time + 1e-4 : c.start < time - 1e-4)).map((c) => c.id);
    setSelected(new Set(ids)); setSelTrans(null);
    say(ids.length ? `${ids.length} clipe(s) selecionado(s) ${dir === "after" ? "a partir do" : "antes do"} cursor. Arraste um deles ou use , e . para mover.` : "Nenhum clipe nesse trecho.");
  };
  /** Move os clipes selecionados no tempo (sem trocar de faixa). */
  const nudge = (secs: number) => {
    const locked = new Set(seq.tracks.filter((t) => t.locked).map((t) => t.id));
    const sel = seq.clips.filter((c) => selected.has(c.id) && !locked.has(c.track));
    if (!sel.length) { say("Selecione os clipes primeiro (arraste numa área vazia da linha do tempo ou use Shift+End)."); return; }
    let dt = Math.round(secs * seq.fps) / seq.fps;
    const min = Math.min(...sel.map((c) => c.start));
    if (min + dt < 0) dt = -min;
    if (Math.abs(dt) < 1e-6) return;
    const ids = new Set(sel.map((c) => c.id));
    if (sel.some((c) => !isFree(seq, c.track, c.start + dt, c.dur, ids))) { say("Não dá para mover: algum clipe encostaria em outro que não está selecionado.", true); return; }
    commit((s) => ({ ...s, clips: s.clips.map((c) => (ids.has(c.id) ? { ...c, start: snapFrame(c.start + dt, s.fps) } : c)) }), "nudge");
  };

  // ── teclado ──
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyRef.current = (e: KeyboardEvent) => {
    if (isTyping(e) || showExport) return;
    const k = e.key.toLowerCase(); const mod = e.ctrlKey || e.metaKey;
    const step = (n: number) => seek(time + n / seq.fps);
    if (k === " " || k === "k") { e.preventDefault(); if (rt.playing) rt.pause(); else rt.play(); }
    else if (mod && k === "z") { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
    else if (mod && k === "y") { e.preventDefault(); redo(); }
    else if (mod && k === "c") { copy(); }
    else if (mod && k === "x") { copy(); del(); }
    else if (mod && k === "v") { e.preventDefault(); paste(); }
    else if (mod && k === "d") { e.preventDefault(); duplicate(); }
    else if (mod && k === "a") { e.preventDefault(); setSelected(new Set(seq.clips.map((c) => c.id))); }
    else if (k === "s" && !mod) split();
    else if (k === "delete" || k === "backspace") { e.preventDefault(); del(e.shiftKey); }
    else if (k === "arrowleft") { e.preventDefault(); step(e.shiftKey ? -seq.fps : -1); }
    else if (k === "arrowright") { e.preventDefault(); step(e.shiftKey ? seq.fps : 1); }
    else if (k === "end" && e.shiftKey) { e.preventDefault(); selectFrom("after"); }
    else if (k === "home" && e.shiftKey) { e.preventDefault(); selectFrom("before"); }
    else if (k === "home") seek(0);
    else if (k === "end") seek(total);
    else if (!mod && (e.key === "," || e.key === "<")) { e.preventDefault(); nudge(e.key === "<" || e.shiftKey ? -1 : -1 / seq.fps); }
    else if (!mod && (e.key === "." || e.key === ">")) { e.preventDefault(); nudge(e.key === ">" || e.shiftKey ? 1 : 1 / seq.fps); }
    else if (k === "m") addMarker();
    else if (k === "l") rt.play();
    else if (k === "j") seek(time - 2);
    else if (k === "+" || k === "=") setPps((p) => Math.min(600, p * 1.25));
    else if (k === "-") setPps((p) => Math.max(4, p / 1.25));
    else if (k === "escape") { setSelected(new Set()); setSelTrans(null); }
  };
  useEffect(() => { const h = (e: KeyboardEvent) => keyRef.current(e); window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h); }, []);

  // ── projetos ──
  const newProj = () => { rt.pause(); const p = newProject(); hist.current = { past: [], future: [], lastKey: null, lastAt: 0 }; setProj(p); setSelected(new Set()); seek(0); };
  const openProj = async (p: Project) => { rt.pause(); setShowProjects(null); const full = await loadProject(p.id); if (!full) return; hist.current = { past: [], future: [], lastKey: null, lastAt: 0 }; setProj(full); rt.project = full; setSelected(new Set()); seek(0); await rt.hydrate(full); };
  const packRef = useRef<HTMLInputElement>(null);
  const savePack = async () => { setBusy("Empacotando o projeto…"); try { downloadBlob(await packProject(proj, rt.files), `${proj.name}.mtvp`); } finally { setBusy(null); } };
  const openPack = async (f: File) => {
    try { setBusy("Abrindo o projeto…"); const { project, files } = await unpackProject(f); rt.pause(); hist.current = { past: [], future: [], lastKey: null, lastAt: 0 }; setProj(project); rt.project = project; await rt.hydrate(project, files); seek(0); }
    catch (e) { say(toUserMessage(e), true); } finally { setBusy(null); }
  };
  const fileRef = useRef<HTMLInputElement>(null);

  const menus: { label: string; items: MenuEntry[] }[] = [
    { label: "Arquivo", items: [
      { label: "Novo projeto", onClick: newProj }, { label: "Abrir projeto salvo…", onClick: async () => setShowProjects(await listProjects()) }, "sep",
      { label: "Importar mídia…", keys: "", onClick: () => fileRef.current?.click() }, "sep",
      { label: "Salvar projeto em arquivo (.mtvp)", onClick: savePack }, { label: "Abrir arquivo de projeto (.mtvp)…", onClick: () => packRef.current?.click() }, "sep",
      { label: "Exportar vídeo…", onClick: () => setShowExport(true) }, { label: "Exportar quadro atual (PNG)", onClick: async () => downloadBlob(await snapshotPng(rt.rc(), time, seq.w, seq.h), `${proj.name} ${fmtTime(time, seq.fps).replace(/:/g, "-")}.png`) },
      { label: "Exportar legendas (SRT)", onClick: exportSrt },
    ] },
    { label: "Editar", items: [
      { label: "Desfazer", keys: "Ctrl+Z", onClick: undo, disabled: !hist.current.past.length }, { label: "Refazer", keys: "Ctrl+Y", onClick: redo, disabled: !hist.current.future.length }, "sep",
      { label: "Recortar", keys: "Ctrl+X", onClick: () => { copy(); del(); } }, { label: "Copiar", keys: "Ctrl+C", onClick: copy }, { label: "Colar no cursor", keys: "Ctrl+V", onClick: paste },
      { label: "Duplicar", keys: "Ctrl+D", onClick: duplicate }, "sep",
      { label: "Excluir", keys: "Delete", onClick: () => del() }, { label: "Excluir e fechar o buraco", keys: "Shift+Del", onClick: () => del(true) },
      { label: "Selecionar tudo", keys: "Ctrl+A", onClick: () => setSelected(new Set(seq.clips.map((c) => c.id))) },
      { label: "Selecionar tudo depois do cursor", keys: "Shift+End", onClick: () => selectFrom("after") },
      { label: "Selecionar tudo antes do cursor", keys: "Shift+Home", onClick: () => selectFrom("before") }, "sep",
      { label: "Mover seleção 1 quadro para a frente", keys: ".", onClick: () => nudge(1 / seq.fps) },
      { label: "Mover seleção 1 quadro para trás", keys: ",", onClick: () => nudge(-1 / seq.fps) },
      { label: "Mover seleção 1 segundo para a frente", keys: "Shift+.", onClick: () => nudge(1) },
      { label: "Mover seleção 1 segundo para trás", keys: "Shift+,", onClick: () => nudge(-1) },
    ] },
    { label: "Clipe", items: [
      { label: "Dividir no cursor", keys: "S", onClick: split }, { label: "Congelar quadro", onClick: freeze, disabled: one?.kind !== "video" },
      { label: "Separar o áudio", onClick: detach, disabled: one?.kind !== "video" }, { label: "Inverter (reverso)", onClick: () => one && updClip(one.id)((c) => ({ ...c, reverse: !c.reverse })), disabled: !one || !["video", "audio"].includes(one.kind) },
      "sep", { label: "Adicionar título", onClick: () => addItem({ kind: "text", id: "title" }) }, { label: "Adicionar camada de ajuste", onClick: () => addItem({ kind: "adjust", id: "adjust" }) },
    ] },
    { label: "Linha do tempo", items: [
      { label: "Nova linha do tempo", onClick: () => commitProject((p) => { const s = newSequence(`Linha do tempo ${p.seqs.length + 1}`, seq.w, seq.h, seq.fps); return { ...p, seqs: [...p.seqs, s], active: s.id }; }) },
      { label: "Duplicar esta linha do tempo", onClick: () => commitProject((p) => { const s = { ...structuredClone(seq), id: uid(), name: `${seq.name} (cópia)` }; return { ...p, seqs: [...p.seqs, s], active: s.id }; }) },
      { label: "Excluir esta linha do tempo", disabled: proj.seqs.length < 2, onClick: () => commitProject((p) => { const seqs = p.seqs.filter((s) => s.id !== p.active); return { ...p, seqs, active: seqs[0].id }; }) },
      "sep", { label: "Adicionar faixa visual", onClick: () => addTrack("visual") }, { label: "Adicionar faixa de áudio", onClick: () => addTrack("audio") },
      { label: "Marcador no cursor", keys: "M", onClick: addMarker }, "sep",
      { label: proj.magnetic ? "Desligar faixa magnética" : "Ligar faixa magnética", onClick: () => commitProject((p) => ({ ...p, magnetic: !p.magnetic })) },
      { label: proj.snap ? "Desligar encaixe" : "Ligar encaixe", onClick: () => commitProject((p) => ({ ...p, snap: !p.snap })) },
    ] },
  ];

  const usedMedia = useMemo(() => new Set(proj.seqs.flatMap((s) => s.clips.map((c) => c.bgRemoved ?? c.media ?? ""))), [proj.seqs]);

  return (
    <div className="space-y-2" data-testid="video-editor">
      <input ref={fileRef} type="file" multiple accept="video/*,audio/*,image/*" className="hidden" onChange={(e) => { if (e.target.files?.length) importFiles(Array.from(e.target.files)); e.target.value = ""; }} />
      <input ref={packRef} type="file" accept=".mtvp" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) openPack(f); e.target.value = ""; }} />
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex-1"><MenuBar menus={menus} /></div>
        <input className="field !w-48 !py-1 text-sm" value={proj.name} onChange={(e) => commitProject((p) => ({ ...p, name: e.target.value }), "projname")} aria-label="Nome do projeto" />
        <Button size="sm" onClick={() => setShowExport(true)} data-testid="ve-export-open"><Download size={15} /> Exportar</Button>
      </div>

      <div className="grid gap-2 lg:grid-cols-[290px_minmax(0,1fr)_330px]">
        <div className="h-[52vh] min-h-[360px]">
          <Library rt={rt} media={proj.media} version={version} onImport={(f) => importFiles(f)} onAdd={(i) => addItem(i)} usedMedia={usedMedia}
            onDeleteMedia={(id) => commitProject((p) => ({ ...p, media: p.media.filter((m) => m.id !== id) }))}
            onRecord={onRecord} onCaptions={captions} captionsBusy={capBusy} onTts={tts} ttsBusy={ttsBusy} onImportSrt={importSrt} onExportSrt={exportSrt} hasSelection={!!one} />
        </div>
        <Preview rt={rt} seq={seq} time={time} selected={one} version={version} commit={commit} onSelect={(id) => { setSelected(id ? new Set([id]) : new Set()); setSelTrans(null); }}>
          <div className="flex flex-wrap items-center gap-1 text-sm">
            <Btn title="Início (Home)" onClick={() => seek(0)}><ChevronsLeft size={16} /></Btn>
            <Btn title="Quadro anterior (←)" onClick={() => seek(time - 1 / seq.fps)}><SkipBack size={16} /></Btn>
            <Button size="sm" onClick={() => (playing ? rt.pause() : rt.play())} aria-label={playing ? "Pausar" : "Reproduzir"} data-testid="ve-play">{playing ? <Pause size={16} /> : <Play size={16} />}</Button>
            <Btn title="Próximo quadro (→)" onClick={() => seek(time + 1 / seq.fps)}><SkipForward size={16} /></Btn>
            <Btn title="Fim (End)" onClick={() => seek(total)}><ChevronsRight size={16} /></Btn>
            <span className="ml-1 font-mono text-xs tabular-nums" data-testid="ve-time">{fmtTime(time, seq.fps)} / {fmtTime(total, seq.fps)}</span>
            <span className="flex-1" />
            <Btn title="Repetir" onClick={() => setLoop((l) => !l)} on={loop}><Repeat size={15} /></Btn>
            <Volume2 size={14} className="text-muted" /><input type="range" min={0} max={1.5} step={0.05} value={vol} onChange={(e) => setVol(Number(e.target.value))} className="w-20" aria-label="Volume da prévia" />
            <Btn title="Foto do quadro (PNG)" onClick={async () => downloadBlob(await snapshotPng(rt.rc(), time, seq.w, seq.h), `${proj.name}.png`)}><Camera size={15} /></Btn>
            <Btn title="Tela cheia" onClick={() => rt.canvas?.parentElement?.requestFullscreen?.()}><Maximize size={15} /></Btn>
          </div>
        </Preview>
        <div className="h-[52vh] min-h-[360px] overflow-y-auto rounded-card border border-border bg-surface p-3">
          {one ? <ClipInspector key={one.id} c={one} seq={seq} media={media.get(one.media ?? "")} time={time} upd={updClip(one.id)} onJump={seek}
            actions={{ split, del: () => del(), freeze, detach, removeBg, stabilize: () => processClip("stabilize"), enhance: () => processClip("enhance"), bgBusy: aiBusy }} />
            : selTrans && seq.transitions.find((x) => x.id === selTrans) ? <TransitionInspector tr={seq.transitions.find((x) => x.id === selTrans)!}
              update={(patch, key) => commit((s) => ({ ...s, transitions: s.transitions.map((x) => (x.id === selTrans ? { ...x, ...patch } : x)) }), key)} del={() => del()} />
            : selClips.length > 1 ? <p className="text-sm text-muted">{selClips.length} clipes selecionados. Arraste para mover juntos; Delete apaga; Ctrl+D duplica.</p>
            : <SequenceInspector seq={seq} update={(patch, key) => commit((s) => ({ ...s, ...patch }), key)} />}
        </div>
      </div>

      {/* barra da linha do tempo */}
      <div className="flex flex-wrap items-center gap-1 rounded-card border border-border bg-surface px-2 py-1 text-sm">
        <Btn title="Desfazer (Ctrl+Z)" onClick={undo}><Undo2 size={15} /></Btn>
        <Btn title="Refazer (Ctrl+Y)" onClick={redo}><Redo2 size={15} /></Btn>
        <span className="mx-1 h-5 w-px bg-border" />
        <Btn title="Dividir no cursor (S)" onClick={split} testid="ve-split"><Scissors size={15} /></Btn>
        <Btn title="Excluir (Delete)" onClick={() => del()}><Trash2 size={15} /></Btn>
        <Btn title="Excluir e fechar o buraco (Shift+Delete)" onClick={() => del(true)}><Rows3 size={15} /></Btn>
        <Btn title="Duplicar (Ctrl+D)" onClick={duplicate}><Copy size={15} /></Btn>
        <Btn title="Congelar quadro" onClick={freeze}><Snowflake size={15} /></Btn>
        <Btn title="Separar o áudio" onClick={detach}><Unlink size={15} /></Btn>
        <Btn title="Marcador (M)" onClick={addMarker}><Flag size={15} /></Btn>
        <span className="mx-1 h-5 w-px bg-border" />
        <Btn title="Faixa principal magnética (sem buracos)" on={proj.magnetic} onClick={() => commitProject((p) => ({ ...p, magnetic: !p.magnetic }))}><Magnet size={15} /></Btn>
        <Btn title="Encaixar nas bordas" on={proj.snap} onClick={() => commitProject((p) => ({ ...p, snap: !p.snap }))}><span className="text-[11px] font-bold">⟛</span></Btn>
        <Btn title="Nova faixa visual" onClick={() => addTrack("visual")}><Plus size={13} /><span className="text-[10px]">vídeo</span></Btn>
        <Btn title="Nova faixa de áudio" onClick={() => addTrack("audio")}><Plus size={13} /><AudioLines size={13} /></Btn>
        <span className="flex-1" />
        <div className="flex items-center gap-1" role="tablist" aria-label="Linhas do tempo">
          {proj.seqs.map((s) => (
            <button key={s.id} type="button" role="tab" aria-selected={s.id === proj.active} onClick={() => { rt.pause(); commitProject((p) => ({ ...p, active: s.id })); setSelected(new Set()); }}
              className={`rounded-md px-2 py-0.5 text-xs ${s.id === proj.active ? "bg-brand/20 text-brand" : "text-muted hover:bg-surface-2"}`}>{s.name}</button>
          ))}
          <Btn title="Nova linha do tempo" onClick={() => commitProject((p) => { const s = newSequence(`Linha do tempo ${p.seqs.length + 1}`, seq.w, seq.h, seq.fps); return { ...p, seqs: [...p.seqs, s], active: s.id }; })}><Plus size={13} /></Btn>
        </div>
        <span className="mx-1 h-5 w-px bg-border" />
        <Btn title="Afastar (−)" onClick={() => setPps((p) => Math.max(4, p / 1.25))}><ZoomOut size={15} /></Btn>
        <input type="range" min={4} max={600} value={pps} onChange={(e) => setPps(Number(e.target.value))} className="w-24" aria-label="Zoom da linha do tempo" />
        <Btn title="Aproximar (+)" onClick={() => setPps((p) => Math.min(600, p * 1.25))}><ZoomIn size={15} /></Btn>
        <Btn title="Ajustar à tela" onClick={() => setPps(Math.max(4, Math.min(600, 900 / Math.max(5, total))))}><span className="text-[10px]">Tudo</span></Btn>
      </div>
      <Timeline rt={rt} seq={seq} media={media} time={time} pps={pps} setPps={setPps} selected={selected} setSelected={setSelected} selTrans={selTrans} setSelTrans={setSelTrans}
        commit={commit} onSeek={seek} onDrop={(i, tr, t, c) => addItem(i, tr, t, c)} onDropFiles={(f, tr, t) => importFiles(f, tr, t)} snap={proj.snap} version={version} />

      {(toast || busy) && (
        <div className={`fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-lg border px-4 py-2 text-sm shadow-lg ${toast?.err ? "border-danger/50 bg-surface text-danger" : "border-border bg-surface"}`} role="status" data-testid="ve-toast">
          {busy ?? toast?.text}
        </div>
      )}
      {showExport && <ExportDialog rt={rt} seq={seq} media={media} projName={proj.name} time={time} onClose={() => setShowExport(false)} />}
      {showProjects && (
        <Modal title="Projetos salvos neste navegador" onClose={() => setShowProjects(null)}>
          {showProjects.length === 0 && <p className="text-sm text-muted">Nenhum projeto salvo ainda.</p>}
          <ul className="space-y-1">
            {showProjects.map((p) => (
              <li key={p.id} className="flex items-center gap-2 rounded-lg border border-border p-2 text-sm">
                <FolderOpen size={15} className="text-muted" />
                <span className="flex-1 truncate">{p.name} <span className="text-xs text-muted">· {new Date(p.updated).toLocaleString("pt-BR")} · {p.media.length} mídia(s)</span></span>
                <Button size="sm" onClick={() => openProj(p)}>Abrir</Button>
                <Button size="sm" variant="ghost" aria-label={`Excluir ${p.name}`} onClick={async () => { await deleteProject(p); setShowProjects(await listProjects()); }}><Trash2 size={14} /></Button>
              </li>
            ))}
          </ul>
        </Modal>
      )}
    </div>
  );
}

function Btn({ title, onClick, children, on, testid }: { title: string; onClick: () => void; children: React.ReactNode; on?: boolean; testid?: string }) {
  return <button type="button" title={title} aria-label={title} onClick={onClick} data-testid={testid} aria-pressed={on}
    className={`inline-flex items-center gap-0.5 rounded-md p-1.5 ${on ? "bg-brand/20 text-brand" : "text-muted hover:bg-surface-2 hover:text-text"}`}>{children}</button>;
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal aria-label={title} onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-card border border-border bg-surface p-4 shadow-2xl">
        <div className="mb-3 flex items-center justify-between"><h2 className="font-semibold">{title}</h2><button type="button" onClick={onClose} aria-label="Fechar" className="text-muted hover:text-text"><X size={18} /></button></div>
        {children}
      </div>
    </div>
  );
}

// ── Prévia com manipulação direta ───────────────────────────────────────────
function Preview({ rt, seq, time, selected, version, commit, onSelect, children }: {
  rt: Runtime; seq: Sequence; time: number; selected: Clip | null; version: number; commit: (fn: (s: Sequence) => Sequence, key?: string) => void; onSelect: (id: string | null) => void; children: React.ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [css, setCss] = useState({ w: 640, h: 360 });
  useEffect(() => {
    const el = box.current; if (!el) return;
    const fit = () => {
      const bw = el.clientWidth, bh = el.clientHeight; const k = Math.min(bw / seq.w, bh / seq.h);
      const w = Math.max(50, Math.floor(seq.w * k)), h = Math.max(50, Math.floor(seq.h * k)); setCss({ w, h });
      const cv = canvas.current!; const dpr = Math.min(2, window.devicePixelRatio || 1);
      // a prévia desenha na resolução da tela (o projeto é independente de resolução)
      const pw = Math.min(3840, Math.round(w * dpr)), ph = Math.round(pw * seq.h / seq.w);
      if (cv.width !== pw || cv.height !== ph) { cv.width = pw; cv.height = ph; }
      rt.requestRender();
    };
    fit(); const ro = new ResizeObserver(fit); ro.observe(el); return () => ro.disconnect();
  }, [rt, seq.w, seq.h]);
  useEffect(() => { rt.canvas = canvas.current; rt.requestRender(); }, [rt]);

  const drag = useRef<{ mode: "move" | "scale" | "rot"; id: string; x0: number; y0: number; c: Clip; g: { cx: number; cy: number; w: number; h: number; rot: number } } | null>(null);
  const [guides, setGuides] = useState<{ v: boolean; h: boolean }>({ v: false, h: false });
  const k = css.w / seq.w; // px de tela por px do projeto
  const local = selected ? Math.max(0, Math.min(selected.dur, time - selected.start)) : 0;
  const active = selected && time >= selected.start - 1e-6 && time < clipEnd(selected) && selected.kind !== "audio" && selected.kind !== "adjust";
  const geom = active ? clipGeom(selected, local, rt.rc(), seq.w, seq.h) : null;
  void version;

  const hit = (px: number, py: number): Clip | null => {
    const rc = rt.rc();
    for (const tr of seq.tracks) {
      if (tr.kind !== "visual" || tr.hidden) continue;
      const tp = activeTransition(seq, tr.id, time);
      const list = tp ? [tp.b, tp.a] : [clipAt(seq, tr.id, time)].filter(Boolean) as Clip[];
      for (const c of list) {
        if (c.kind === "adjust") continue;
        const g = clipGeom(c, time - c.start, rc, seq.w, seq.h);
        const a = -g.rot * Math.PI / 180, dx = px - g.cx, dy = py - g.cy;
        const lx = dx * Math.cos(a) - dy * Math.sin(a), ly = dx * Math.sin(a) + dy * Math.cos(a);
        if (Math.abs(lx) <= Math.abs(g.w) / 2 && Math.abs(ly) <= Math.abs(g.h) / 2) return c;
      }
    }
    return null;
  };
  const toProj = (e: { clientX: number; clientY: number }) => { const r = canvas.current!.getBoundingClientRect(); return { x: (e.clientX - r.left) / k, y: (e.clientY - r.top) / k }; };
  const setProps = (c: Clip, patch: Record<string, number>, key: string) => commit((s) => ({
    ...s, clips: s.clips.map((x) => {
      if (x.id !== c.id) return x;
      let n = { ...x }; const l = Math.max(0, Math.min(x.dur, time - x.start));
      for (const [p, v] of Object.entries(patch)) {
        if (n.kf[p]?.length) { const list = n.kf[p].filter((q) => Math.abs(q.t - l) > 1e-3); list.push({ t: l, v, ease: "inout" }); n = { ...n, kf: { ...n.kf, [p]: list.sort((a, b) => a.t - b.t) } }; }
        else n = { ...n, [p]: v };
      }
      return n;
    }),
  }), key);

  const down = (e: RPE, mode: "move" | "scale" | "rot") => {
    e.stopPropagation();
    const p0 = toProj(e);
    let c = selected;
    if (mode === "move") { const h = hit(p0.x, p0.y); onSelect(h?.id ?? null); c = h; }
    if (!c) return;
    const g = clipGeom(c, Math.max(0, time - c.start), rt.rc(), seq.w, seq.h);
    drag.current = { mode, id: c.id, x0: p0.x, y0: p0.y, c, g };
    const mv = (ev: PointerEvent) => {
      const d = drag.current; if (!d) return; const p = toProj(ev);
      const lc = Math.max(0, time - d.c.start);
      if (d.mode === "move") {
        let nx = (d.g.cx + p.x - d.x0) / seq.w, ny = (d.g.cy + p.y - d.y0) / seq.h;
        const sv = Math.abs(nx - 0.5) < 8 / (seq.w * k), sh = Math.abs(ny - 0.5) < 8 / (seq.h * k);
        if (sv) nx = 0.5; if (sh) ny = 0.5; setGuides({ v: sv, h: sh });
        // compensa animação/movimento: grava a posição-base
        const baseX = d.c.kf.x?.length ? nx : nx - (d.g.cx / seq.w - evalBase(d.c, "x", lc));
        const baseY = d.c.kf.y?.length ? ny : ny - (d.g.cy / seq.h - evalBase(d.c, "y", lc));
        setProps(d.c, { x: baseX, y: baseY }, `pv-move-${d.id}`);
      } else if (d.mode === "scale") {
        const r0 = Math.hypot(d.x0 - d.g.cx, d.y0 - d.g.cy), r1 = Math.hypot(p.x - d.g.cx, p.y - d.g.cy);
        setProps(d.c, { scale: Math.max(0.01, evalBase(d.c, "scale", lc) * (r1 / Math.max(1, r0))) }, `pv-scale-${d.id}`);
      } else {
        const a0 = Math.atan2(d.y0 - d.g.cy, d.x0 - d.g.cx), a1 = Math.atan2(p.y - d.g.cy, p.x - d.g.cx);
        let r = evalBase(d.c, "rot", lc) + (a1 - a0) * 180 / Math.PI; if (ev.shiftKey) r = Math.round(r / 15) * 15;
        setProps(d.c, { rot: r }, `pv-rot-${d.id}`);
      }
    };
    const up = () => { drag.current = null; setGuides({ v: false, h: false }); window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", mv); window.addEventListener("pointerup", up);
  };

  return (
    <div className="flex h-[52vh] min-h-[360px] flex-col rounded-card border border-border bg-surface p-2">
      <div ref={box} className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-lg bg-[repeating-conic-gradient(#1a1a1a_0_25%,#222_0_50%)] [background-size:16px_16px]">
        <div className="relative" style={{ width: css.w, height: css.h }}>
          <canvas ref={canvas} className="block h-full w-full touch-none" data-testid="ve-canvas"
            style={seq.transparent ? { background: "repeating-conic-gradient(#d4d4d8 0 25%, #fafafa 0 50%) 0 0 / 20px 20px" } : undefined} onPointerDown={(e) => down(e, "move")}
            onDoubleClick={() => (document.querySelector("[data-testid=ve-text]") as HTMLTextAreaElement | null)?.focus()} />
          {guides.v && <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-fuchsia-400" />}
          {guides.h && <div className="pointer-events-none absolute inset-x-0 top-1/2 h-px bg-fuchsia-400" />}
          {geom && (
            <div className="pointer-events-none absolute border border-sky-400" data-testid="ve-selbox"
              style={{ left: geom.cx * k, top: geom.cy * k, width: Math.abs(geom.w) * k, height: Math.abs(geom.h) * k, transform: `translate(-50%,-50%) rotate(${geom.rot}deg)` }}>
              {[[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => (
                <span key={`${x}${y}`} className="pointer-events-auto absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 cursor-nwse-resize rounded-sm border border-sky-400 bg-white"
                  style={{ left: `${x * 100}%`, top: `${y * 100}%` }} onPointerDown={(e) => down(e, "scale")} aria-label="Redimensionar" />
              ))}
              <span className="pointer-events-auto absolute -top-6 left-1/2 h-3 w-3 -translate-x-1/2 cursor-grab rounded-full border border-sky-400 bg-white" onPointerDown={(e) => down(e, "rot")} aria-label="Girar" />
            </div>
          )}
        </div>
      </div>
      <div className="pt-2">{children}</div>
    </div>
  );
}
function evalBase(c: Clip, key: "x" | "y" | "scale" | "rot", local: number) {
  const l = c.kf[key]; if (!l?.length) return c[key];
  // valor do quadro-chave no instante
  let v = c[key]; if (local <= l[0].t) v = l[0].v; else if (local >= l[l.length - 1].t) v = l[l.length - 1].v;
  else for (let i = 0; i < l.length - 1; i++) if (local >= l[i].t && local <= l[i + 1].t) { v = l[i].v + (l[i + 1].v - l[i].v) * ((local - l[i].t) / (l[i + 1].t - l[i].t)); break; }
  return v;
}

// ── Exportação ──────────────────────────────────────────────────────────────
function ExportDialog({ rt, seq, media, projName, time, onClose }: { rt: Runtime; seq: Sequence; media: Map<string, MediaItem>; projName: string; time: number; onClose: () => void }) {
  const total = seqDuration(seq);
  const [format, setFormat] = useState<OutFormat>(seq.transparent ? "webm" : "mp4");
  const short0 = Math.min(seq.w, seq.h);
  const [res, setRes] = useState(short0 <= 1080 ? short0 : 1080);
  const [fps, setFps] = useState(seq.fps);
  const [quality, setQuality] = useState<QualityId>("high");
  const [codec, setCodec] = useState<string>("auto");
  const [range, setRange] = useState<"all" | "markers" | "from">("all");
  const [codecs, setCodecs] = useState<string[] | null>(null);
  const [prog, setProg] = useState<{ p: number; label: string } | null>(null);
  const [result, setResult] = useState<{ blob: Blob; name: string; secs: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const ctrl = useRef<AbortController | null>(null);
  const short = Math.min(seq.w, seq.h);
  const resOptions = Array.from(new Set([360, 480, 720, 1080, 1440, 2160, short])).sort((a, b) => a - b);
  const scale = res / short;
  const W = Math.round(seq.w * scale / 2) * 2, H = Math.round(seq.h * scale / 2) * 2;
  useEffect(() => { encodableCodecs(W, H).then(setCodecs).catch(() => setCodecs([])); }, [W, H]);
  const marks = seq.markers.length >= 2 ? [seq.markers[0], seq.markers[seq.markers.length - 1]] : null;
  const from = range === "markers" && marks ? marks[0] : range === "from" ? time : 0;
  const to = range === "markers" && marks ? marks[1] : total;
  const isAudio = format === "wav" || format === "mp3" || format === "m4a";
  const alphaOut = !!seq.transparent && format === "webm";
  useEffect(() => { if (alphaOut && !["auto", "vp9", "vp8"].includes(codec)) setCodec("auto"); }, [alphaOut, codec]);
  const est = isAudio ? (to - from) * (format === "wav" ? 192000 : 32000) : (to - from) * (W * H * fps * { low: 0.04, medium: 0.07, high: 0.11, very_high: 0.18 }[quality]) / 8;
  const run = async () => {
    setErr(null); setResult(null); rt.pause();
    const c = new AbortController(); ctrl.current = c; const t0 = performance.now();
    try {
      setProg({ p: 0, label: "Preparando…" });
      const blob = await exportSequence(seq, media, rt.files, rt.buffers, rt.images, { format, codec: codec as "auto", width: W, height: H, fps, quality, from, to, alpha: alphaOut },
        { signal: c.signal, onProgress: (p, label) => setProg((o) => ({ p, label: label ?? o?.label ?? "" })) });
      setResult({ blob, name: `${projName}.${format}`, secs: (performance.now() - t0) / 1000 });
    } catch (e) { if (!isCancelled(e)) setErr(toUserMessage(e)); }
    finally { setProg(null); ctrl.current = null; }
  };
  const codecLabel: Record<string, string> = { avc: "H.264 (compatível com tudo)", hevc: "HEVC / H.265 (menor)", av1: "AV1 (o menor)", vp9: "VP9", vp8: "VP8" };
  return (
    <Modal title="Exportar" onClose={() => { ctrl.current?.abort(); onClose(); }}>
      <div className="space-y-3 text-sm" data-testid="ve-export">
        {!webCodecsOk() && !isAudio && <p className="rounded-lg border border-warning/40 bg-warning/10 p-2 text-xs">Este navegador não tem WebCodecs. Use Chrome, Edge ou Firefox atualizados (ou o aplicativo para Windows) para exportar vídeo. Áudio funciona.</p>}
        <label className="block space-y-1"><span className="text-xs text-muted">Formato</span>
          <Select value={format} onChange={setFormat} options={[
            { value: "mp4", label: "MP4 (vídeo)" }, { value: "webm", label: "WebM (vídeo)" }, { value: "mov", label: "MOV (vídeo)" }, { value: "gif", label: "GIF animado" },
            { value: "mp3", label: "MP3 (só áudio)" }, { value: "m4a", label: "M4A/AAC (só áudio)" }, { value: "wav", label: "WAV (só áudio, sem perdas)" },
          ]} />
        </label>
        {!isAudio && (
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1"><span className="text-xs text-muted">Resolução</span><Select value={res} onChange={setRes} options={resOptions.map((r) => ({ value: r, label: `${r === short ? "Original" : r === 2160 ? "4K" : r === 1440 ? "2K" : `${r}p`} · ${Math.round(seq.w * r / short / 2) * 2}×${Math.round(seq.h * r / short / 2) * 2}` }))} /></label>
            <label className="block space-y-1"><span className="text-xs text-muted">Quadros por segundo</span><Select value={fps} onChange={setFps} options={[24, 25, 30, 50, 60].map((f) => ({ value: f, label: `${f} fps` }))} /></label>
            <label className="block space-y-1"><span className="text-xs text-muted">Qualidade</span><Select value={quality} onChange={setQuality} options={[{ value: "low", label: "Baixa (menor arquivo)" }, { value: "medium", label: "Média" }, { value: "high", label: "Alta" }, { value: "very_high", label: "Máxima" }]} /></label>
            {format !== "gif" && <label className="block space-y-1"><span className="text-xs text-muted">Codec</span><Select value={codec} onChange={setCodec} options={[{ value: "auto", label: "Automático" }, ...(codecs ?? []).filter((c) => format === "webm" ? (alphaOut ? ["vp9", "vp8"] : ["vp9", "av1", "vp8"]).includes(c) : ["avc", "hevc", "av1", "vp9"].includes(c)).map((c) => ({ value: c, label: codecLabel[c] ?? c }))]} /></label>}
          </div>
        )}
        {seq.transparent && !isAudio && (alphaOut
          ? <p className="rounded-lg border border-brand/40 bg-brand/10 p-2 text-xs" data-testid="ve-alpha-note">Fundo transparente: o WebM sai com canal alfa (VP9 ou VP8). Funciona em editores como Premiere, After Effects, DaVinci Resolve, OBS e nos navegadores.</p>
          : <p className="rounded-lg border border-warning/40 bg-warning/10 p-2 text-xs">Este formato não guarda transparência: o fundo vai sair preto. Para manter o fundo transparente, escolha <strong>WebM</strong>.</p>)}
        <label className="block space-y-1"><span className="text-xs text-muted">Trecho</span>
          <Select value={range} onChange={(v) => setRange(v as typeof range)} options={[{ value: "all", label: `Tudo (${total.toFixed(1)} s)` }, ...(marks ? [{ value: "markers", label: `Entre o 1º e o último marcador (${(marks[1] - marks[0]).toFixed(1)} s)` }] : []), { value: "from", label: `Do cursor até o fim (${Math.max(0, total - time).toFixed(1)} s)` }]} />
        </label>
        <p className="text-xs text-muted">Tamanho estimado: ~{formatBytes(est)}. A codificação usa a placa de vídeo quando disponível; nada é enviado.</p>
        {prog && (
          <div className="space-y-1" data-testid="ve-export-progress">
            <div className="h-2 overflow-hidden rounded bg-surface-2"><div className="h-full bg-brand transition-[width]" style={{ width: `${Math.round(prog.p * 100)}%` }} /></div>
            <p className="text-xs text-muted">{prog.label}</p>
          </div>
        )}
        {err && <p className="text-sm text-danger">{err}</p>}
        {result && (
          <div className="space-y-2 rounded-lg border border-border p-2" data-testid="ve-export-done">
            <p className="text-sm">Pronto: {formatBytes(result.blob.size)} em {result.secs.toFixed(1)} s.</p>
            {result.blob.type.startsWith("video") && <video src={URL.createObjectURL(result.blob)} controls className="max-h-48 w-full rounded bg-black" />}
            <Button onClick={() => downloadBlob(result.blob, result.name)} data-testid="ve-download"><Download size={15} /> Baixar {result.name}</Button>
          </div>
        )}
        <div className="flex justify-end gap-2">
          {prog ? <Button variant="danger" onClick={() => ctrl.current?.abort()}>Cancelar</Button> : <Button onClick={run} disabled={total <= 0 || to - from <= 0} data-testid="ve-export-run"><Download size={15} /> Exportar</Button>}
        </div>
      </div>
    </Modal>
  );
}

