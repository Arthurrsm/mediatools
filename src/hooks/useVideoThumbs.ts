"use client";
import { useEffect, useState } from "react";

/** Gera miniaturas da timeline usando um <video> oculto + Canvas (nativo, sem FFmpeg). */
export function useVideoThumbs(url: string | null, duration: number, count = 10): string[] {
  const [thumbs, setThumbs] = useState<string[]>([]);
  useEffect(() => {
    setThumbs([]);
    if (!url || !duration) return;
    let alive = true;
    const v = document.createElement("video");
    v.muted = true;
    v.preload = "auto";
    v.playsInline = true;
    v.src = url;
    const out: string[] = [];
    const canvas = document.createElement("canvas");
    const seek = (t: number) => new Promise<void>((res, rej) => {
      const to = setTimeout(() => rej(new Error("timeout")), 4000);
      v.onseeked = () => { clearTimeout(to); res(); };
      v.currentTime = t;
    });
    (async () => {
      try {
        await new Promise<void>((res, rej) => { v.onloadeddata = () => res(); v.onerror = () => rej(new Error("unsupported")); });
        const h = 80, w = Math.round((v.videoWidth / v.videoHeight) * h) || 140;
        canvas.width = w; canvas.height = h;
        const ctx = canvas.getContext("2d")!;
        for (let i = 0; i < count && alive; i++) {
          await seek(Math.min(duration - 0.05, (duration * (i + 0.5)) / count));
          ctx.drawImage(v, 0, 0, w, h);
          out.push(canvas.toDataURL("image/jpeg", 0.6));
          if (alive) setThumbs([...out]);
        }
      } catch { /* o navegador não reproduz este formato: timeline sem miniaturas */ }
    })();
    return () => { alive = false; v.removeAttribute("src"); v.load(); };
  }, [url, duration, count]);
  return thumbs;
}
