/// <reference lib="webworker" />
/**
 * Texto para fala 100% local (MMS-TTS via Transformers.js / ONNX Runtime Web).
 * O modelo é baixado do Hugging Face Hub uma vez e fica no cache do navegador.
 */
type AnyFn = (...a: unknown[]) => Promise<unknown>;
const runtimeImport = (u: string) => (new Function("u", "return import(u)") as (u: string) => Promise<Record<string, unknown>>)(u);

let pipe: AnyFn | null = null;
let pipeKey = "";

self.onmessage = async (e: MessageEvent<{ text: string; model: string; origin: string }>) => {
  const { text, model, origin } = e.data;
  try {
    if (!pipe || pipeKey !== model) {
      const tf = await runtimeImport(`${origin}/vendor/transformers/transformers.min.js`);
      const env = tf.env as { allowLocalModels: boolean; useBrowserCache: boolean };
      env.allowLocalModels = false; env.useBrowserCache = true;
      const files = new Map<string, { loaded: number; total: number }>();
      const pipeline = tf.pipeline as (task: string, model: string, opts: unknown) => Promise<AnyFn>;
      pipe = await pipeline("text-to-speech", model, {
        dtype: "q8", device: "wasm",
        progress_callback: (p: { status: string; file?: string; loaded?: number; total?: number }) => {
          if (p.status === "progress" && p.file) {
            files.set(p.file, { loaded: p.loaded ?? 0, total: p.total ?? 0 });
            let l = 0, t = 0; for (const v of files.values()) { l += v.loaded; t += v.total; }
            self.postMessage({ type: "download", loaded: l, total: t });
          }
        },
      });
      pipeKey = model;
    }
    self.postMessage({ type: "running" });
    // frases separadas evitam cortes em textos longos
    const parts = text.split(/(?<=[.!?…;])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
    const chunks: Float32Array[] = []; let sr = 16000;
    for (let i = 0; i < parts.length; i++) {
      const out = (await pipe(parts[i])) as { audio: Float32Array; sampling_rate: number };
      sr = out.sampling_rate; chunks.push(out.audio, new Float32Array(Math.round(sr * 0.25)));
      self.postMessage({ type: "progress", p: (i + 1) / parts.length });
    }
    const len = chunks.reduce((a, c) => a + c.length, 0); const audio = new Float32Array(len); let o = 0;
    for (const c of chunks) { audio.set(c, o); o += c.length; }
    self.postMessage({ type: "done", audio, sampleRate: sr }, [audio.buffer]);
  } catch (err) {
    self.postMessage({ type: "error", message: err instanceof Error ? err.message : String(err) });
  }
};
export {};
