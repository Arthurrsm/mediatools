"use client";
import { useState } from "react";

/** Comparação lado a lado (antes/depois) com divisor arrastável. */
export function CompareSlider({ before, after, labelBefore = "Original", labelAfter = "Resultado" }: { before: string; after: string; labelBefore?: string; labelAfter?: string }) {
  const [pos, setPos] = useState(50);
  return (
    <div className="space-y-2">
      <div className="checker relative mx-auto max-h-[480px] overflow-hidden rounded-lg">
        <img src={after} alt={labelAfter} className="block max-h-[480px] w-full object-contain" />
        <div className="absolute inset-0 overflow-hidden" style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }}>
          <img src={before} alt={labelBefore} className="block max-h-[480px] w-full object-contain" />
        </div>
        <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-brand" style={{ left: `${pos}%` }} />
        <span className="absolute left-2 top-2 rounded bg-black/60 px-2 py-0.5 text-xs text-white">{labelBefore}</span>
        <span className="absolute right-2 top-2 rounded bg-black/60 px-2 py-0.5 text-xs text-white">{labelAfter}</span>
      </div>
      <input type="range" min={0} max={100} value={pos} onChange={(e) => setPos(Number(e.target.value))} className="w-full" aria-label="Posição da comparação" />
    </div>
  );
}
