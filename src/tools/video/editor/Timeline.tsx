"use client";
/** Linha do tempo multifaixa: mover, aparar, encaixar, transições, marcadores. */
import { useEffect, useMemo, useRef, useState, type DragEvent, type PointerEvent as RPE } from "react";
import { Eye, EyeOff, Lock, Unlock, Volume2, VolumeX, Trash2, Diamond } from "lucide-react";
import { clipEnd, clipLabel, isFree, seqDuration, snapPoints, snapTo, sourceSpan, transPair, hasSource, type Clip, type MediaItem, type Sequence, type Track } from "@/lib/video/editor/model";
import { TRANSITIONS } from "@/lib/video/editor/effects";
import type { Runtime } from "./runtime";

export const HEAD_W = 156;
const ROW_H: Record<Track["kind"], number> = { visual: 58, audio: 46 };
const KIND_COLOR: Record<Clip["kind"], string> = {
  video: "bg-sky-700/80 border-sky-400", image: "bg-teal-700/80 border-teal-400", audio: "bg-emerald-700/80 border-emerald-400",
  text: "bg-fuchsia-700/80 border-fuchsia-400", shape: "bg-amber-700/80 border-amber-400", color: "bg-zinc-600/80 border-zinc-300", adjust: "bg-violet-700/70 border-violet-300",
};

export interface DragItem { kind: "media" | "text" | "shape" | "effect" | "look" | "transition" | "sfx" | "color" | "adjust"; id: string; extra?: Record<string, unknown> }
export const DRAG_MIME = "application/x-mediatools-item";

type Drag =
  | { mode: "move"; ids: string[]; x0: number; y0: number; orig: Map<string, { start: number; track: string }>; lastOk: Map<string, { start: number; track: string }>; lastDt: number }
  | { mode: "trim-l" | "trim-r"; id: string; x0: number; orig: Clip }
  | { mode: "trans"; id: string; x0: number; side: "l" | "r" | "body"; dur0: number }
  | { mode: "seek" }
  | { mode: "box"; x0: number; y0: number; cx: number; cy: number; base: Set<string>; moved: boolean };

export function Timeline(p: {
  rt: Runtime; seq: Sequence; media: Map<string, MediaItem>; time: number; pps: number; setPps: (v: number) => void;
  selected: Set<string>; setSelected: (s: Set<string>) => void; selTrans: string | null; setSelTrans: (id: string | null) => void;
  commit: (fn: (s: Sequence) => Sequence, key?: string) => void; onSeek: (t: number) => void;
  onDrop: (item: DragItem, track: string | null, t: number, clip: string | null) => void; onDropFiles: (files: File[], track: string | null, t: number) => void;
  snap: boolean; version: number;
}) {
  const { seq, pps, time, media } = p;
  const scroller = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [guide, setGuide] = useState<number | null>(null);
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const autoScroll = useRef<number | null>(null);
  const dur = seqDuration(seq);
  const width = Math.max(dur + 30, 60) * pps;
  const toT = (clientX: number) => { const r = scroller.current!.getBoundingClientRect(); return Math.max(0, (clientX - r.left - HEAD_W + scroller.current!.scrollLeft) / pps); };
  const fps = seq.fps;
  const frame = 1 / fps;
  const snapPx = 9;

  // mantém o cursor visível durante a reprodução
  useEffect(() => {
    const el = scroller.current; if (!el) return;
    const x = time * pps; const vis = el.clientWidth - HEAD_W;
    if (x < el.scrollLeft || x > el.scrollLeft + vis - 40) el.scrollLeft = Math.max(0, x - vis * 0.2);
  }, [time, pps]);

  const trackAtY = (clientY: number): Track | null => {
    const el = document.elementFromPoint(scroller.current!.getBoundingClientRect().left + HEAD_W + 4, clientY)?.closest("[data-track]") as HTMLElement | null;
    return seq.tracks.find((t) => t.id === el?.dataset.track) ?? null;
  };

  const onPointerMove = (e: PointerEvent) => {
    const d = drag.current; if (!d) return;
    if (d.mode === "seek") { p.onSeek(toT(e.clientX)); return; }
    if (d.mode === "box") { updateBox(d, e.clientX, e.clientY); return; }
    const pts = (ex: Set<string>) => (p.snap ? snapPoints(seq, ex, time) : []);
    const tol = snapPx / pps;
    if (d.mode === "move") {
      let dt = (e.clientX - d.x0) / pps;
      const ex = new Set(d.ids);
      const first = d.orig.get(d.ids[0])!;
      const fc = seq.clips.find((c) => c.id === d.ids[0])!;
      // encaixe pelas duas bordas do primeiro clipe
      const sp = pts(ex); let g: number | null = null;
      const s1 = snapTo(first.start + dt, sp, tol), s2 = snapTo(first.start + dt + fc.dur, sp, tol);
      if (s1 !== null) { dt = s1 - first.start; g = s1; } else if (s2 !== null) { dt = s2 - fc.dur - first.start; g = s2; }
      const minStart = Math.min(...d.ids.map((id) => d.orig.get(id)!.start));
      // arredonda para o quadro, exceto quando encaixou numa borda (clipes com duração quebrada, ex. 10,034 s)
      if (g === null) dt = Math.round(dt * fps) / fps;
      if (minStart + dt < 0) dt = -minStart;
      let targetTrack: Track | null = null;
      if (d.ids.length === 1) { const tr = trackAtY(e.clientY); const src = seq.tracks.find((t) => t.id === first.track)!; if (tr && tr.kind === src.kind && !tr.locked) targetTrack = tr; }
      const place = (delta: number) => {
        const next = new Map<string, { start: number; track: string }>();
        for (const id of d.ids) {
          const o = d.orig.get(id)!; const c = seq.clips.find((x) => x.id === id)!;
          const tr = targetTrack?.id ?? o.track; const st = o.start + delta;
          if (st < -1e-6 || !isFree(seq, tr, st, c.dur, ex)) return null;
          next.set(id, { start: Math.max(0, st), track: tr });
        }
        return next;
      };
      let next = place(dt);
      if (!next) {
        // bateu em outro clipe: encosta nele (em vez de parar onde estava), se isso ficar mais perto do mouse
        const cands: number[] = [];
        for (const id of d.ids) {
          const o = d.orig.get(id)!; const c = seq.clips.find((x) => x.id === id)!;
          const tr = targetTrack?.id ?? o.track;
          for (const ob of seq.clips) if (ob.track === tr && !ex.has(ob.id)) cands.push(clipEnd(ob) - o.start, ob.start - c.dur - o.start);
        }
        cands.sort((a, b) => Math.abs(a - dt) - Math.abs(b - dt));
        const lastDist = Math.abs(d.lastDt - dt);
        for (const cd of cands) {
          if (Math.abs(cd - dt) >= lastDist) break;
          const n = place(cd);
          if (n) { next = n; dt = cd; g = d.orig.get(d.ids[0])!.start + cd; break; }
        }
      }
      setGuide(g);
      const use = next ?? d.lastOk;
      if (next) { d.lastOk = next; d.lastDt = dt; }
      p.commit((s) => ({ ...s, clips: s.clips.map((c) => { const n = use.get(c.id); return n ? { ...c, start: n.start, track: n.track } : c; }) }), `move-${d.ids.join(",")}`);
      return;
    }
    if (d.mode === "trim-l" || d.mode === "trim-r") {
      const o = d.orig; const m = media.get(o.media ?? "");
      let dt = (e.clientX - d.x0) / pps;
      const sp = pts(new Set([o.id]));
      const edge = d.mode === "trim-l" ? o.start + dt : clipEnd(o) + dt;
      const sn = snapTo(edge, sp, tol); setGuide(sn);
      if (sn !== null) dt = sn - (d.mode === "trim-l" ? o.start : clipEnd(o));
      dt = Math.round(dt * fps) / fps;
      const others = seq.clips.filter((c) => c.track === o.track && c.id !== o.id);
      if (d.mode === "trim-l") {
        let lo = -o.start, hi = o.dur - frame;
        const prev = others.filter((c) => clipEnd(c) <= o.start + 1e-6).reduce((mx, c) => Math.max(mx, clipEnd(c)), 0); lo = Math.max(lo, prev - o.start);
        if (hasSource(o) && m) { if (!o.reverse) lo = Math.max(lo, -o.in / o.speed); else lo = Math.max(lo, -(m.duration - o.in - sourceSpan(o)) / o.speed); }
        dt = Math.max(lo, Math.min(hi, dt));
        const nin = hasSource(o) && !o.reverse ? o.in + dt * o.speed : o.in;
        p.commit((s) => ({ ...s, clips: s.clips.map((c) => (c.id === o.id ? { ...c, start: o.start + dt, dur: o.dur - dt, in: Math.max(0, nin) } : c)) }), `trim-${o.id}`);
      } else {
        let lo = -(o.dur - frame), hi = Infinity;
        const next = others.filter((c) => c.start >= clipEnd(o) - 1e-6).reduce((mn, c) => Math.min(mn, c.start), Infinity); hi = Math.min(hi, next - clipEnd(o));
        if (hasSource(o) && m) { if (!o.reverse) hi = Math.min(hi, (m.duration - o.in - sourceSpan(o)) / o.speed); else hi = Math.min(hi, o.in / o.speed); }
        dt = Math.max(lo, Math.min(hi, dt));
        const nin = hasSource(o) && o.reverse ? o.in - dt * o.speed : o.in;
        p.commit((s) => ({ ...s, clips: s.clips.map((c) => (c.id === o.id ? { ...c, dur: o.dur + dt, in: Math.max(0, nin) } : c)) }), `trim-${o.id}`);
      }
      return;
    }
    if (d.mode === "trans") {
      const dt = (e.clientX - d.x0) / pps;
      const tr = seq.transitions.find((x) => x.id === d.id); if (!tr) return;
      if (d.side === "body") {
        // arrasta para outro corte da mesma faixa
        const t = toT(e.clientX);
        let best: { a: Clip; at: number } | null = null, bd = Infinity;
        const cl = seq.clips.filter((c) => c.track === tr.track).sort((a, b) => a.start - b.start);
        for (let i = 0; i < cl.length - 1; i++) if (Math.abs(clipEnd(cl[i]) - cl[i + 1].start) < 1e-3) { const dd = Math.abs(clipEnd(cl[i]) - t); if (dd < bd) { bd = dd; best = { a: cl[i], at: clipEnd(cl[i]) }; } }
        if (best && best.a.id !== tr.after) p.commit((s) => ({ ...s, transitions: s.transitions.map((x) => (x.id === tr.id ? { ...x, after: best!.a.id } : x)) }), `trans-${tr.id}`);
      } else {
        const nd = Math.max(0.1, d.dur0 + (d.side === "r" ? dt : -dt) * 2);
        p.commit((s) => ({ ...s, transitions: s.transitions.map((x) => (x.id === tr.id ? { ...x, dur: Math.round(nd * fps) / fps } : x)) }), `trans-${tr.id}`);
      }
    }
  };
  const moveRef = useRef(onPointerMove); moveRef.current = onPointerMove;
  const begin = (d: Drag, e: RPE) => {
    e.stopPropagation(); e.preventDefault();
    drag.current = d;
    const mv = (ev: PointerEvent) => moveRef.current(ev);
    const up = (ev: PointerEvent) => {
      const cur = drag.current;
      drag.current = null; setGuide(null); setBox(null);
      if (autoScroll.current !== null) { cancelAnimationFrame(autoScroll.current); autoScroll.current = null; }
      window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", up);
      // clique simples (sem arrastar) numa área vazia: limpa a seleção e move o cursor, como antes
      if (cur?.mode === "box" && !cur.moved) { if (!cur.base.size) { p.setSelected(new Set()); p.setSelTrans(null); } p.onSeek(toT(ev.clientX)); }
    };
    window.addEventListener("pointermove", mv); window.addEventListener("pointerup", up);
  };

  // ── seleção por retângulo (clicar numa área vazia e arrastar) ──
  const contentXY = (clientX: number, clientY: number) => {
    const el = scroller.current!; const r = el.getBoundingClientRect();
    return { x: clientX - r.left + el.scrollLeft, y: clientY - r.top + el.scrollTop };
  };
  const updateBox = (d: Extract<Drag, { mode: "box" }>, clientX: number, clientY: number) => {
    d.cx = clientX; d.cy = clientY;
    const a = { x: d.x0, y: d.y0 }, b = contentXY(clientX, clientY);
    if (!d.moved && Math.hypot(b.x - a.x, b.y - a.y) < 4) return;
    d.moved = true;
    const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y), w = Math.abs(a.x - b.x), h = Math.abs(a.y - b.y);
    setBox({ x, y, w, h });
    const el = scroller.current!; const r = el.getBoundingClientRect();
    const L = x - el.scrollLeft + r.left, T = y - el.scrollTop + r.top, R = L + w, B = T + h;
    const sel = new Set(d.base);
    el.querySelectorAll<HTMLElement>("[data-clip]").forEach((n) => {
      const q = n.getBoundingClientRect();
      if (q.right > L && q.left < R && q.bottom > T && q.top < B) sel.add(n.dataset.clip!);
    });
    p.setSelected(sel); p.setSelTrans(null);
    // rola sozinho perto das bordas, para alcançar clipes fora da tela
    const edge = 36;
    const vx = clientX > r.right - edge ? 1 : clientX < r.left + HEAD_W + edge ? -1 : 0;
    const vy = clientY > r.bottom - edge ? 1 : clientY < r.top + 28 + edge ? -1 : 0;
    if ((vx || vy) && autoScroll.current === null) {
      const tick = () => {
        const cur = drag.current; if (!cur || cur.mode !== "box") { autoScroll.current = null; return; }
        const rr = el.getBoundingClientRect();
        const sx = cur.cx > rr.right - edge ? 1 : cur.cx < rr.left + HEAD_W + edge ? -1 : 0;
        const sy = cur.cy > rr.bottom - edge ? 1 : cur.cy < rr.top + 28 + edge ? -1 : 0;
        if (!sx && !sy) { autoScroll.current = null; return; }
        el.scrollLeft += sx * 14; el.scrollTop += sy * 8;
        updateBox(cur, cur.cx, cur.cy);
        autoScroll.current = requestAnimationFrame(tick);
      };
      autoScroll.current = requestAnimationFrame(tick);
    }
  };
  const emptyDown = (e: RPE) => {
    if (e.button !== 0) return;
    const add = e.shiftKey || e.ctrlKey || e.metaKey;
    const o = contentXY(e.clientX, e.clientY);
    begin({ mode: "box", x0: o.x, y0: o.y, cx: e.clientX, cy: e.clientY, base: add ? new Set(p.selected) : new Set(), moved: false }, e);
  };

  const clipDown = (c: Clip, e: RPE) => {
    const tr = seq.tracks.find((t) => t.id === c.track);
    if (e.button !== 0) return;
    let sel = p.selected;
    if (e.shiftKey || e.ctrlKey || e.metaKey) { sel = new Set(sel); if (sel.has(c.id)) sel.delete(c.id); else sel.add(c.id); }
    else if (!sel.has(c.id)) sel = new Set([c.id]);
    p.setSelected(sel); p.setSelTrans(null);
    if (tr?.locked) return;
    const ids = [...sel].filter((id) => { const x = seq.clips.find((y) => y.id === id); return x && !seq.tracks.find((t) => t.id === x.track)?.locked; });
    const orig = new Map(ids.map((id) => { const x = seq.clips.find((y) => y.id === id)!; return [id, { start: x.start, track: x.track }]; }));
    begin({ mode: "move", ids: [c.id, ...ids.filter((i) => i !== c.id)], x0: e.clientX, y0: e.clientY, orig, lastOk: new Map(orig), lastDt: 0 }, e);
  };
  const trimDown = (c: Clip, side: "l" | "r", e: RPE) => {
    if (seq.tracks.find((t) => t.id === c.track)?.locked) return;
    p.setSelected(new Set([c.id]));
    begin({ mode: side === "l" ? "trim-l" : "trim-r", id: c.id, x0: e.clientX, orig: c }, e);
  };
  const transDown = (id: string, side: "l" | "r" | "body", dur0: number, e: RPE) => {
    p.setSelTrans(id); p.setSelected(new Set());
    begin({ mode: "trans", id, x0: e.clientX, side, dur0 }, e);
  };
  const rulerDown = (e: RPE) => { p.onSeek(toT(e.clientX)); begin({ mode: "seek" }, e); };

  const onDragOver = (e: DragEvent) => { if (e.dataTransfer.types.includes(DRAG_MIME) || e.dataTransfer.types.includes("Files")) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; } };
  const onDropEv = (e: DragEvent) => {
    e.preventDefault();
    const tr = (e.target as HTMLElement).closest("[data-track]") as HTMLElement | null;
    const cl = (e.target as HTMLElement).closest("[data-clip]") as HTMLElement | null;
    const t = toT(e.clientX);
    if (e.dataTransfer.files.length) { p.onDropFiles(Array.from(e.dataTransfer.files), tr?.dataset.track ?? null, t); return; }
    const raw = e.dataTransfer.getData(DRAG_MIME); if (!raw) return;
    p.onDrop(JSON.parse(raw) as DragItem, tr?.dataset.track ?? null, t, cl?.dataset.clip ?? null);
  };

  // régua
  const ticks = useMemo(() => {
    const steps = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
    const major = steps.find((s) => s * pps >= 80) ?? 600;
    const out: { t: number; major: boolean }[] = [];
    const total = width / pps;
    for (let t = 0; t <= total; t += major / 4) out.push({ t, major: Math.abs(t / major - Math.round(t / major)) < 1e-6 });
    return { out, major };
  }, [pps, width]);
  const fmt = (t: number) => { const m = Math.floor(t / 60), s = t % 60; return ticks.major < 1 ? `${m}:${s.toFixed(1).padStart(4, "0")}` : `${m}:${String(Math.floor(s)).padStart(2, "0")}`; };

  const setTrack = (id: string, patch: Partial<Track>) => p.commit((s) => ({ ...s, tracks: s.tracks.map((t) => (t.id === id ? { ...t, ...patch } : t)) }));
  const delTrack = (id: string) => p.commit((s) => ({ ...s, tracks: s.tracks.filter((t) => t.id !== id), clips: s.clips.filter((c) => c.track !== id), transitions: s.transitions.filter((t) => t.track !== id) }));

  return (
    <div ref={scroller} className="relative max-h-[42vh] min-h-[220px] overflow-auto rounded-card border border-border bg-surface select-none" data-testid="ve-timeline"
      onDragOver={onDragOver} onDrop={onDropEv}
      onWheel={(e) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); p.setPps(Math.max(4, Math.min(600, pps * (e.deltaY < 0 ? 1.15 : 1 / 1.15)))); } }}>
      <div style={{ width: width + HEAD_W }} className="relative">
        {/* régua */}
        <div className="sticky top-0 z-30 flex h-7 border-b border-border bg-surface">
          <div className="sticky left-0 z-40 shrink-0 border-r border-border bg-surface px-2 text-[11px] leading-7 text-muted" style={{ width: HEAD_W }}>{seq.name}</div>
          <div className="relative flex-1 cursor-col-resize" onPointerDown={rulerDown} data-testid="ve-ruler">
            {ticks.out.map((k) => (
              <div key={k.t} className={`absolute bottom-0 border-l ${k.major ? "h-3 border-muted" : "h-1.5 border-border"}`} style={{ left: k.t * pps }}>
                {k.major && <span className="absolute -top-3.5 left-1 whitespace-nowrap text-[10px] text-muted">{fmt(k.t)}</span>}
              </div>
            ))}
            {seq.markers.map((m, i) => <div key={i} className="absolute top-0 h-0 w-0 -translate-x-1/2 border-x-[5px] border-t-[8px] border-x-transparent border-t-amber-400" style={{ left: m * pps }} title="Marcador" />)}
          </div>
        </div>
        {/* faixas */}
        {seq.tracks.map((tr) => (
          <div key={tr.id} className="flex border-b border-border/60" style={{ height: ROW_H[tr.kind] }}>
            <div className="sticky left-0 z-20 flex shrink-0 flex-col justify-center gap-1 border-r border-border bg-surface px-2" style={{ width: HEAD_W }}>
              <input className="w-full truncate bg-transparent text-xs font-medium outline-none" value={tr.name} aria-label="Nome da faixa"
                onChange={(e) => setTrack(tr.id, { name: e.target.value })} />
              <div className="flex items-center gap-0.5 text-muted">
                {tr.kind === "visual" && <IconBtn title={tr.hidden ? "Mostrar faixa" : "Ocultar faixa"} onClick={() => setTrack(tr.id, { hidden: !tr.hidden })}>{tr.hidden ? <EyeOff size={13} /> : <Eye size={13} />}</IconBtn>}
                <IconBtn title={tr.muted ? "Ativar som" : "Silenciar faixa"} onClick={() => setTrack(tr.id, { muted: !tr.muted })}>{tr.muted ? <VolumeX size={13} /> : <Volume2 size={13} />}</IconBtn>
                <IconBtn title={tr.locked ? "Destravar" : "Travar"} onClick={() => setTrack(tr.id, { locked: !tr.locked })}>{tr.locked ? <Lock size={13} /> : <Unlock size={13} />}</IconBtn>
                <IconBtn title="Excluir faixa" onClick={() => delTrack(tr.id)}><Trash2 size={13} /></IconBtn>
              </div>
            </div>
            <div className={`relative flex-1 ${tr.hidden ? "opacity-50" : ""} ${tr.locked ? "bg-[repeating-linear-gradient(45deg,transparent,transparent_6px,rgba(127,127,127,.07)_6px,rgba(127,127,127,.07)_12px)]" : ""}`}
              data-track={tr.id} onPointerDown={(e) => { if (e.target === e.currentTarget) emptyDown(e); }}>
              {seq.clips.filter((c) => c.track === tr.id).map((c) => (
                <ClipBlock key={c.id} c={c} rt={p.rt} m={media.get(c.media ?? "")} pps={pps} sel={p.selected.has(c.id)} h={ROW_H[tr.kind]}
                  onDown={(e) => clipDown(c, e)} onTrim={(side, e) => trimDown(c, side, e)} version={p.version} />
              ))}
              {seq.transitions.filter((x) => x.track === tr.id).map((x) => {
                const pr = transPair(seq, x); if (!pr) return null;
                const w = Math.max(14, x.dur * pps); const left = pr.at * pps - w / 2;
                return (
                  <div key={x.id} data-testid="ve-transition" title={TRANSITIONS.find((k) => k.id === x.type)?.label}
                    className={`absolute top-1/2 z-10 flex h-6 -translate-y-1/2 cursor-grab items-center justify-center rounded-md border text-[10px] font-semibold ${p.selTrans === x.id ? "border-white bg-brand text-brand-contrast" : "border-white/60 bg-black/60 text-white"}`}
                    style={{ left, width: w }} onPointerDown={(e) => transDown(x.id, "body", x.dur, e)}>
                    <span className="absolute inset-y-0 left-0 w-1.5 cursor-ew-resize" onPointerDown={(e) => transDown(x.id, "l", x.dur, e)} />
                    ⧓
                    <span className="absolute inset-y-0 right-0 w-1.5 cursor-ew-resize" onPointerDown={(e) => transDown(x.id, "r", x.dur, e)} />
                  </div>
                );
              })}
            </div>
          </div>
        ))}
        {/* cursor e guia */}
        <div className="pointer-events-none absolute bottom-0 top-0 z-30 w-px bg-red-500" style={{ left: HEAD_W + time * pps }}>
          <div className="absolute -left-1.5 top-0 h-3 w-3 rotate-45 bg-red-500" />
        </div>
        {box && <div className="pointer-events-none absolute z-40 rounded-sm border border-brand bg-brand/15" style={{ left: box.x, top: box.y, width: box.w, height: box.h }} data-testid="ve-marquee" />}
        {guide !== null && <div className="pointer-events-none absolute bottom-0 top-7 z-30 w-px bg-amber-300" style={{ left: HEAD_W + guide * pps }} />}
      </div>
    </div>
  );
}

function IconBtn({ title, onClick, children }: { title: string; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" title={title} aria-label={title} onClick={onClick} className="rounded p-1 hover:bg-surface-2 hover:text-text">{children}</button>;
}

function ClipBlock({ c, rt, m, pps, sel, h, onDown, onTrim, version }: { c: Clip; rt: Runtime; m?: MediaItem; pps: number; sel: boolean; h: number; onDown: (e: RPE) => void; onTrim: (s: "l" | "r", e: RPE) => void; version: number }) {
  const w = Math.max(2, c.dur * pps);
  const canvas = useRef<HTMLCanvasElement>(null);
  const peaks = m ? rt.peaks.get(m.id) : undefined;
  const showWave = !!peaks && (c.kind === "audio" || c.kind === "video");
  useEffect(() => {
    const cv = canvas.current; if (!cv || !peaks || !m) return;
    const W = Math.min(4000, Math.ceil(w)); const H = c.kind === "audio" ? h - 18 : 16; cv.width = W; cv.height = H;
    const x = cv.getContext("2d")!; x.clearRect(0, 0, W, H); x.fillStyle = "rgba(255,255,255,0.75)";
    for (let i = 0; i < W; i++) {
      const lt = (i / W) * c.dur; const st = c.reverse ? c.in + (c.dur - lt) * c.speed : c.in + lt * c.speed;
      const v = (peaks[Math.min(peaks.length - 1, Math.floor(st * 100))] ?? 0) * c.volume * (c.mute ? 0 : 1);
      const hh = Math.max(1, Math.min(1, v) * H); x.fillRect(i, (H - hh) / 2, 1, hh);
    }
  }, [peaks, w, c.dur, c.in, c.speed, c.reverse, c.volume, c.mute, h, c.kind, m]);
  const th = m ? rt.thumbs.get(m.id) : undefined;
  const tileW = m && m.height ? Math.round((h - 4) * m.width / m.height) : 80;
  const tiles = c.kind === "video" && th ? Math.ceil(w / tileW) : 0;
  const imgUrl = c.kind === "image" && m ? rt.urls.get(m.id) : undefined;
  const badges = [c.speed !== 1 && `${+c.speed.toFixed(2)}×`, c.reverse && "⟲", c.fx.some((f) => f.on) && "✦", c.masks.length && "◐", c.chroma.on && "▣", Object.keys(c.kf).length && "◆", (c.anim.in || c.anim.out || c.anim.loop) && "↯"].filter(Boolean);
  void version;
  return (
    <div data-clip={c.id} data-testid="ve-clip" onPointerDown={onDown}
      className={`absolute top-0.5 bottom-0.5 overflow-hidden rounded-md border text-[11px] text-white shadow-sm ${KIND_COLOR[c.kind]} ${sel ? "ring-2 ring-white" : ""} ${c.mute && c.kind === "audio" ? "opacity-60" : ""}`}
      style={{ left: c.start * pps, width: w, cursor: "grab" }}>
      {tiles > 0 && th && (
        <div className="pointer-events-none absolute inset-0 flex opacity-80">
          {Array.from({ length: Math.min(tiles, 200) }, (_, i) => {
            const lt = (i * tileW / w) * c.dur; const st = c.reverse ? c.in + (c.dur - lt) * c.speed : c.in + lt * c.speed;
            const u = th.urls[Math.min(th.urls.length - 1, Math.floor(st / th.step))];
            // eslint-disable-next-line @next/next/no-img-element
            return u ? <img key={i} src={u} alt="" className="h-full shrink-0 object-cover" style={{ width: tileW }} draggable={false} /> : null;
          })}
        </div>
      )}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {imgUrl && <img src={imgUrl} alt="" className="pointer-events-none absolute inset-y-0 left-0 h-full object-cover opacity-70" style={{ width: Math.min(w, tileW) }} draggable={false} />}
      {c.kind === "color" && <div className="pointer-events-none absolute inset-0 opacity-70" style={{ background: c.color }} />}
      <div className="pointer-events-none relative z-[1] flex items-center gap-1 truncate px-2 pt-0.5 font-medium drop-shadow">
        {Object.keys(c.kf).length > 0 && <Diamond size={9} />}
        <span className="truncate">{clipLabel(c, m)}</span>
        {badges.length > 0 && <span className="ml-auto shrink-0 rounded bg-black/40 px-1">{badges.join(" ")}</span>}
      </div>
      {showWave && <canvas ref={canvas} className="pointer-events-none absolute bottom-0.5 left-0" style={{ width: Math.min(4000, w), height: c.kind === "audio" ? h - 18 : 16 }} />}
      {c.fadeIn > 0 && <div className="pointer-events-none absolute left-0 top-0 h-full bg-gradient-to-r from-black/50 to-transparent" style={{ width: c.fadeIn * pps }} />}
      {c.fadeOut > 0 && <div className="pointer-events-none absolute right-0 top-0 h-full bg-gradient-to-l from-black/50 to-transparent" style={{ width: c.fadeOut * pps }} />}
      <div className="absolute inset-y-0 left-0 w-2 cursor-ew-resize bg-white/0 hover:bg-white/40" onPointerDown={(e) => onTrim("l", e)} data-testid="ve-trim-l" />
      <div className="absolute inset-y-0 right-0 w-2 cursor-ew-resize bg-white/0 hover:bg-white/40" onPointerDown={(e) => onTrim("r", e)} data-testid="ve-trim-r" />
    </div>
  );
}
