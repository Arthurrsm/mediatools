/// <reference lib="webworker" />
/**
 * Remoção de fundo 100% local com Transformers.js (ONNX Runtime Web).
 * O modelo é baixado do Hugging Face Hub (gratuito) uma vez e fica no cache do navegador.
 * Devolve só a máscara (canal alfa) na resolução da imagem.
 */
type AnyFn = (...a: unknown[]) => Promise<unknown>;
interface RawImageLike { width: number; height: number; channels: number; data: Uint8Array | Uint8ClampedArray }

const runtimeImport = (u: string) => (new Function("u", "return import(u)") as (u: string) => Promise<Record<string, unknown>>)(u);

const BG_MODELS = {
  fast: { id: "Xenova/modnet", dtype: "q8" },
} as const;

let pipe: AnyFn | null = null;
let pipeKey = "";
let tf: Record<string, unknown> | null = null;

let gpuOk: boolean | null = null;
async function hasWebGPU() {
  if (gpuOk !== null) return gpuOk;
  try {
    const gpu = (self.navigator as Navigator & { gpu?: { requestAdapter: () => Promise<unknown> } }).gpu;
    gpuOk = !!gpu && !!(await gpu.requestAdapter());
  } catch { gpuOk = false; }
  return gpuOk;
}

async function getPipeline(which: keyof typeof BG_MODELS, origin: string) {
  const device = (await hasWebGPU()) ? "webgpu" : "wasm";
  const key = `${which}|${device}`;
  if (pipe && pipeKey === key) return pipe;
  tf ??= await runtimeImport(`${origin}/vendor/transformers/transformers.min.js`);
  const env = tf.env as { allowLocalModels: boolean; useBrowserCache: boolean };
  env.allowLocalModels = false;
  env.useBrowserCache = true;
  const files = new Map<string, { loaded: number; total: number }>();
  const pipeline = tf.pipeline as (task: string, model: string, opts: unknown) => Promise<AnyFn>;
  const m = BG_MODELS[which];
  const load = (dev: string) => pipeline("background-removal", m.id, {
    device: dev,
    dtype: m.dtype,
    progress_callback: (p: { status: string; file?: string; loaded?: number; total?: number }) => {
      if (p.status === "progress" && p.file) {
        files.set(p.file, { loaded: p.loaded ?? 0, total: p.total ?? 0 });
        let l = 0, t = 0;
        for (const v of files.values()) { l += v.loaded; t += v.total; }
        self.postMessage({ type: "download", loaded: l, total: t });
      }
    },
  });
  try { pipe = await load(device); pipeKey = key; } catch (e) {
    if (device !== "webgpu") throw e;
    pipe = await load("wasm"); // WebGPU indisponível na prática: cai para WASM
    pipeKey = `${which}|wasm`;
  }
  return pipe;
}

self.onmessage = async (e: MessageEvent<{ blob: Blob; model: keyof typeof BG_MODELS; origin: string }>) => {
  const { blob, model, origin } = e.data;
  try {
    let run = await getPipeline(model, origin);
    self.postMessage({ type: "running" });
    const RawImage = tf!.RawImage as { fromBlob: (b: Blob) => Promise<unknown> };
    const input = await RawImage.fromBlob(blob);
    let out: RawImageLike | RawImageLike[];
    try { out = (await run(input)) as RawImageLike | RawImageLike[]; } catch (err) {
      if (!pipeKey.endsWith("|webgpu")) throw err;
      gpuOk = false; pipe = null; // a GPU falhou na hora de rodar: tenta de novo no processador
      run = await getPipeline(model, origin);
      out = (await run(input)) as RawImageLike | RawImageLike[];
    }
    const img = Array.isArray(out) ? out[0] : out;
    const alpha = new Uint8Array(img.width * img.height);
    for (let i = 0, j = img.channels - 1; i < alpha.length; i++, j += img.channels) alpha[i] = img.data[j];
    self.postMessage({ type: "done", alpha, width: img.width, height: img.height }, [alpha.buffer]);
  } catch (err) {
    self.postMessage({ type: "error", message: err instanceof Error ? err.message : String(err) });
  }
};
export {};
