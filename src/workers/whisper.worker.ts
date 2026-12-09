/// <reference lib="webworker" />
/**
 * Transcrição com Whisper via Transformers.js (ONNX Runtime Web), 100% local.
 * O modelo é baixado do Hugging Face Hub (gratuito) e fica no cache do navegador.
 */
type AnyFn = (...a: unknown[]) => Promise<unknown>;
interface Chunk { timestamp: [number, number | null]; text: string }

const runtimeImport = (u: string) => (new Function("u", "return import(u)") as (u: string) => Promise<Record<string, unknown>>)(u);

let pipe: AnyFn | null = null;
let pipeKey = "";

async function getPipeline(model: string, origin: string) {
  const device = (self.navigator as Navigator & { gpu?: unknown }).gpu ? "webgpu" : "wasm";
  const key = `${model}|${device}`;
  if (pipe && pipeKey === key) return { pipe, device };
  const tf = await runtimeImport(`${origin}/vendor/transformers/transformers.min.js`);
  const env = tf.env as { allowLocalModels: boolean; useBrowserCache: boolean };
  env.allowLocalModels = false;
  env.useBrowserCache = true;
  const files = new Map<string, { loaded: number; total: number }>();
  const pipeline = tf.pipeline as (task: string, model: string, opts: unknown) => Promise<AnyFn>;
  const load = (dev: string) => pipeline("automatic-speech-recognition", model, {
    device: dev,
    dtype: dev === "webgpu" ? { encoder_model: "fp32", decoder_model_merged: "q4" } : "q8",
    progress_callback: (p: { status: string; file?: string; loaded?: number; total?: number }) => {
      if (p.status === "progress" && p.file) {
        files.set(p.file, { loaded: p.loaded ?? 0, total: p.total ?? 0 });
        let l = 0, t = 0;
        for (const v of files.values()) { l += v.loaded; t += v.total; }
        self.postMessage({ type: "download", loaded: l, total: t });
      }
    },
  });
  let used = device;
  try { pipe = await load(device); } catch (e) {
    if (device !== "webgpu") throw e;
    used = "wasm";
    pipe = await load("wasm"); // WebGPU indisponível na prática: cai para WASM
  }
  pipeKey = `${model}|${used}`;
  return { pipe: pipe!, device: used };
}

self.onmessage = async (e: MessageEvent<{ audio: Float32Array; model: string; language: string | null; origin: string }>) => {
  const { audio, model, language, origin } = e.data;
  try {
    const { pipe, device } = await getPipeline(model, origin);
    self.postMessage({ type: "ready", device });
    const SR = 16000, WIN = 30 * SR;
    const all: { start: number; end: number; text: string }[] = [];
    const total = Math.ceil(audio.length / WIN);
    for (let c = 0; c < total; c++) {
      const slice = audio.subarray(c * WIN, Math.min(audio.length, (c + 1) * WIN));
      const offset = (c * WIN) / SR;
      const sliceDur = slice.length / SR;
      // pula janelas praticamente silenciosas
      let energy = 0;
      for (let i = 0; i < slice.length; i += 16) energy += slice[i] * slice[i];
      if (energy / (slice.length / 16) > 1e-6) {
        const out = (await pipe(slice, {
          task: "transcribe",
          ...(language ? { language } : {}),
          return_timestamps: true,
          chunk_length_s: 30,
        })) as { text: string; chunks?: Chunk[] };
        const chunks = out.chunks?.length ? out.chunks : [{ timestamp: [0, sliceDur] as [number, number], text: out.text }];
        for (const ch of chunks) {
          const s = Math.min(sliceDur, Math.max(0, ch.timestamp[0] ?? 0));
          const en = Math.min(sliceDur, ch.timestamp[1] ?? sliceDur);
          const text = ch.text.trim();
          if (text) all.push({ start: offset + s, end: offset + Math.max(en, s + 0.3), text });
        }
      }
      self.postMessage({ type: "progress", p: (c + 1) / total, partial: all });
    }
    self.postMessage({ type: "done", segments: all });
  } catch (err) {
    self.postMessage({ type: "error", message: err instanceof Error ? err.message : String(err) });
  }
};
