/// <reference lib="webworker" />
import { separateVocals } from "@/lib/audio/separate";
import { encodeWav } from "@/lib/audio/wav";

interface Msg { interleaved: Float32Array; sampleRate: number; strength: number; lowHz: number; highHz: number }

self.onmessage = async (e: MessageEvent<Msg>) => {
  try {
    const { interleaved, sampleRate, strength, lowHz, highHz } = e.data;
    const n = interleaved.length / 2;
    const L = new Float32Array(n), R = new Float32Array(n);
    for (let i = 0; i < n; i++) { L[i] = interleaved[2 * i]; R[i] = interleaved[2 * i + 1]; }
    const res = separateVocals(L, R, { sampleRate, strength, lowHz, highHz }, (p) => self.postMessage({ type: "progress", p }));
    const vocals = encodeWav([res.vocals, res.vocals], sampleRate);
    const instrumental = encodeWav([res.instL, res.instR], sampleRate);
    self.postMessage({ type: "done", vocals, instrumental });
  } catch (err) {
    self.postMessage({ type: "error", message: err instanceof Error ? err.message : String(err) });
  }
};
