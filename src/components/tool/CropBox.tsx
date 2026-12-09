"use client";
import { useRef, type PointerEvent as RPE } from "react";
import { clamp } from "@/lib/format";

export interface Rect { x: number; y: number; w: number; h: number }

/**
 * Retângulo de seleção arrastável e redimensionável sobre uma mídia.
 * Coordenadas em pixels da mídia original (W×H). `ratio` fixa a proporção (w/h).
 */
export function CropBox({ W, H, rect, onChange, ratio, children }: { W: number; H: number; rect: Rect; onChange: (r: Rect) => void; ratio?: number; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ mode: string; x0: number; y0: number; r0: Rect } | null>(null);

  const down = (mode: string) => (e: RPE) => {
    e.preventDefault(); e.stopPropagation();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    drag.current = { mode, x0: e.clientX, y0: e.clientY, r0: rect };
  };
  const move = (e: RPE) => {
    const g = drag.current;
    if (!g || !ref.current) return;
    const b = ref.current.getBoundingClientRect();
    const dx = ((e.clientX - g.x0) / b.width) * W, dy = ((e.clientY - g.y0) / b.height) * H;
    let { x, y, w, h } = g.r0;
    if (g.mode === "move") {
      x = clamp(x + dx, 0, W - w); y = clamp(y + dy, 0, H - h);
    } else {
      if (g.mode.includes("e")) w = clamp(w + dx, 16, W - x);
      if (g.mode.includes("s")) h = clamp(h + dy, 16, H - y);
      if (g.mode.includes("w")) { const nx = clamp(x + dx, 0, x + w - 16); w += x - nx; x = nx; }
      if (g.mode.includes("n")) { const ny = clamp(y + dy, 0, y + h - 16); h += y - ny; y = ny; }
      if (ratio) {
        h = w / ratio;
        if (y + h > H) { h = H - y; w = h * ratio; }
        if (x + w > W) { w = W - x; h = w / ratio; }
      }
    }
    onChange({ x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) });
  };
  const pct = (v: number, t: number) => `${(v / t) * 100}%`;
  return (
    <div ref={ref} className="relative touch-none select-none" onPointerMove={move} onPointerUp={() => (drag.current = null)}>
      {children}
      <div className="absolute inset-0" style={{ background: "transparent" }}>
        <div className="absolute cursor-move border-2 border-brand" onPointerDown={down("move")}
          style={{ left: pct(rect.x, W), top: pct(rect.y, H), width: pct(rect.w, W), height: pct(rect.h, H), boxShadow: "0 0 0 9999px rgba(0,0,0,.55)" }}>
          <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
            {Array.from({ length: 9 }).map((_, i) => <div key={i} className="border border-white/20" />)}
          </div>
          {["nw", "ne", "sw", "se", "n", "s", "e", "w"].map((hnd) => (
            <div key={hnd} onPointerDown={down(hnd)} aria-hidden="true"
              className="absolute h-4 w-4 rounded-sm border-2 border-bg bg-brand"
              style={{
                left: hnd.includes("w") ? -8 : hnd.includes("e") ? "calc(100% - 8px)" : "calc(50% - 8px)",
                top: hnd.includes("n") ? -8 : hnd.includes("s") ? "calc(100% - 8px)" : "calc(50% - 8px)",
                cursor: `${hnd}-resize`,
              }} />
          ))}
        </div>
      </div>
    </div>
  );
}
