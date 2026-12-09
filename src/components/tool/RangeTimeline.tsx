"use client";
import { useEffect, useRef, type PointerEvent as RPointerEvent, type KeyboardEvent } from "react";
import { clamp, formatTimecode } from "@/lib/format";

interface Props {
  duration: number;
  start: number;
  end: number;
  onChange: (start: number, end: number) => void;
  current?: number;
  onSeek?: (t: number) => void;
  /** Picos normalizados 0..1 para desenhar a forma de onda */
  peaks?: Float32Array | null;
  /** Miniaturas (URLs) exibidas no fundo */
  thumbs?: string[];
  minLength?: number;
  maxLength?: number;
  disabled?: boolean;
}

type Drag = { kind: "start" | "end" | "body" | "seek"; x0: number; s0: number; e0: number } | null;

/** Timeline interativa com marcadores arrastáveis (mouse, toque e teclado). */
export function RangeTimeline({ duration, start, end, onChange, current, onSeek, peaks, thumbs, minLength = 0.1, maxLength, disabled }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drag = useRef<Drag>(null);
  const d = Math.max(duration, 0.001);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c || !peaks?.length) return;
    const draw = () => {
      const w = c.clientWidth, h = c.clientHeight;
      const dpr = window.devicePixelRatio || 1;
      c.width = w * dpr; c.height = h * dpr;
      const ctx = c.getContext("2d")!;
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, w, h);
      const color = getComputedStyle(document.documentElement).getPropertyValue("--muted").trim() || "#888";
      ctx.fillStyle = color;
      const n = peaks.length;
      for (let x = 0; x < w; x++) {
        const i0 = Math.floor((x / w) * n), i1 = Math.max(i0 + 1, Math.floor(((x + 1) / w) * n));
        let m = 0;
        for (let i = i0; i < i1 && i < n; i++) m = Math.max(m, peaks[i]);
        const bh = Math.max(1, m * (h - 4));
        ctx.fillRect(x, (h - bh) / 2, 1, bh);
      }
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(c);
    return () => ro.disconnect();
  }, [peaks]);

  const timeAt = (clientX: number) => {
    const r = ref.current!.getBoundingClientRect();
    return clamp(((clientX - r.left) / r.width) * d, 0, d);
  };

  const apply = (s: number, e: number, moved: "start" | "end" | "body") => {
    s = clamp(s, 0, d); e = clamp(e, 0, d);
    if (moved === "start") {
      s = Math.min(s, e - minLength);
      if (maxLength) s = Math.max(s, e - maxLength);
    } else if (moved === "end") {
      e = Math.max(e, s + minLength);
      if (maxLength) e = Math.min(e, s + maxLength);
    }
    onChange(Math.max(0, round(s)), Math.min(d, round(e)));
  };

  const onDown = (kind: NonNullable<Drag>["kind"]) => (ev: RPointerEvent) => {
    if (disabled) return;
    ev.preventDefault();
    ev.stopPropagation();
    (ev.target as Element).setPointerCapture?.(ev.pointerId);
    drag.current = { kind, x0: ev.clientX, s0: start, e0: end };
    if (kind === "seek") onSeek?.(timeAt(ev.clientX));
  };

  const onMove = (ev: RPointerEvent) => {
    const g = drag.current;
    if (!g) return;
    const r = ref.current!.getBoundingClientRect();
    const dt = ((ev.clientX - g.x0) / r.width) * d;
    if (g.kind === "start") apply(g.s0 + dt, g.e0, "start");
    else if (g.kind === "end") apply(g.s0, g.e0 + dt, "end");
    else if (g.kind === "body") {
      const len = g.e0 - g.s0;
      const s = clamp(g.s0 + dt, 0, d - len);
      onChange(round(s), round(s + len));
    } else onSeek?.(timeAt(ev.clientX));
  };

  const onKey = (which: "start" | "end") => (ev: KeyboardEvent) => {
    const step = ev.shiftKey ? 1 : 0.1;
    if (ev.key === "ArrowLeft" || ev.key === "ArrowRight") {
      ev.preventDefault();
      const delta = ev.key === "ArrowLeft" ? -step : step;
      if (which === "start") apply(start + delta, end, "start");
      else apply(start, end + delta, "end");
    }
  };

  const pS = (start / d) * 100, pE = (end / d) * 100;
  return (
    <div className="select-none">
      <div
        ref={ref}
        className={`relative h-20 touch-none overflow-hidden rounded-lg border border-border bg-surface-2 ${disabled ? "opacity-60" : "cursor-pointer"}`}
        onPointerDown={onDown("seek")}
        onPointerMove={onMove}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        data-testid="timeline"
      >
        {thumbs && thumbs.length > 0 && (
          <div className="absolute inset-0 flex opacity-60">
            {thumbs.map((t, i) => <img key={i} src={t} alt="" className="h-full min-w-0 flex-1 object-cover" draggable={false} />)}
          </div>
        )}
        {peaks && <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />}
        <div className="absolute inset-y-0 left-0 bg-bg/70" style={{ width: `${pS}%` }} />
        <div className="absolute inset-y-0 right-0 bg-bg/70" style={{ width: `${100 - pE}%` }} />
        <div className="absolute inset-y-0 cursor-grab border-y-2 border-brand bg-brand/15 active:cursor-grabbing"
          style={{ left: `${pS}%`, width: `${pE - pS}%` }} onPointerDown={onDown("body")} />
        {current !== undefined && (
          <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-text" style={{ left: `${(clamp(current, 0, d) / d) * 100}%` }} />
        )}
        {(["start", "end"] as const).map((w) => (
          <div
            key={w}
            role="slider"
            tabIndex={disabled ? -1 : 0}
            aria-label={w === "start" ? "Início da seleção" : "Fim da seleção"}
            aria-valuemin={0}
            aria-valuemax={Math.round(d)}
            aria-valuenow={Math.round(w === "start" ? start : end)}
            aria-valuetext={formatTimecode(w === "start" ? start : end)}
            onKeyDown={onKey(w)}
            onPointerDown={onDown(w)}
            className="absolute inset-y-0 z-10 flex w-4 -translate-x-1/2 cursor-ew-resize items-center justify-center"
            style={{ left: `${w === "start" ? pS : pE}%` }}
          >
            <div className="h-full w-1.5 rounded bg-brand shadow" />
            <div className="absolute h-6 w-3 rounded-sm bg-brand" />
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-xs tabular-nums text-muted">
        <span>{formatTimecode(0, false)}</span>
        <span>Seleção: {formatTimecode(end - start)}</span>
        <span>{formatTimecode(d, false)}</span>
      </div>
    </div>
  );
}

const round = (v: number) => Math.round(v * 1000) / 1000;
