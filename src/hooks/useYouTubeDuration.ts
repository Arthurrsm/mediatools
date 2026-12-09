"use client";
import { useEffect, useState } from "react";

/* Usa a API oficial do player incorporado do YouTube apenas para ler a duração. */
declare global {
  interface Window { YT?: { Player: new (el: HTMLElement, o: unknown) => { getDuration: () => number; destroy: () => void } }; onYouTubeIframeAPIReady?: () => void }
}

let apiPromise: Promise<void> | null = null;
function loadApi(): Promise<void> {
  if (window.YT?.Player) return Promise.resolve();
  apiPromise ??= new Promise((res) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { prev?.(); res(); };
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    document.head.appendChild(s);
  });
  return apiPromise;
}

export function useYouTubeDuration(videoId: string | undefined, container: React.RefObject<HTMLDivElement | null>) {
  const [duration, setDuration] = useState<number | null>(null);
  useEffect(() => {
    setDuration(null);
    if (!videoId || !container.current) return;
    let player: { destroy: () => void } | null = null;
    let alive = true;
    loadApi().then(() => {
      if (!alive || !container.current || !window.YT) return;
      const el = document.createElement("div");
      container.current.innerHTML = "";
      container.current.appendChild(el);
      player = new window.YT.Player(el, {
        videoId, host: "https://www.youtube-nocookie.com", width: "100%", height: "100%",
        playerVars: { rel: 0, modestbranding: 1 },
        events: { onReady: (e: { target: { getDuration: () => number } }) => alive && setDuration(e.target.getDuration() || null) },
      });
    }).catch(() => undefined);
    return () => { alive = false; player?.destroy(); };
  }, [videoId, container]);
  return duration;
}
