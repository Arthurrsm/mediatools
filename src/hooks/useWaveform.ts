"use client";
import { useEffect, useState } from "react";
import { waveformPeaks } from "@/lib/audio/pcm";

export function useWaveform(file: File | null, duration: number | undefined) {
  const [peaks, setPeaks] = useState<Float32Array | null>(null);
  useEffect(() => {
    setPeaks(null);
    if (!file || !duration) return;
    let alive = true;
    waveformPeaks(file, duration).then((p) => alive && setPeaks(p)).catch(() => undefined);
    return () => { alive = false; };
  }, [file, duration]);
  return peaks;
}
