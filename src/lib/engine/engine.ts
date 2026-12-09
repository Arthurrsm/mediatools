/**
 * Motor central de processamento (FFmpeg.wasm).
 *
 * Todas as ferramentas baseadas em FFmpeg passam por `engine.run(job)`, que cuida de:
 *  - carregamento preguiçoso e reaproveitamento da instância;
 *  - fila (uma operação por vez, evitando estouro de memória);
 *  - montagem das entradas via WORKERFS (o arquivo NÃO é copiado para a memória do WASM);
 *  - progresso (a partir do log "time=" e da duração conhecida);
 *  - cancelamento (encerra o worker);
 *  - limpeza de arquivos temporários e liberação de memória;
 *  - validação das saídas (arquivo existe e não está vazio);
 *  - mensagens de erro claras.
 */
import type { FFmpeg, LogEvent } from "@ffmpeg/ffmpeg";
import { createFFmpeg, type LoadProgress } from "./loader";
import { AppError, CancelledError } from "@/lib/errors";
import { mimeForExt } from "./mime";

export interface JobInput {
  /** Arquivo/Blob de entrada; será montado somente leitura. */
  data: Blob;
  /** Nome desejado (só para extensão). Os nomes reais são sanitizados. */
  name: string;
}

export interface ExtraFile {
  name: string; // nome simples, sem barras
  data: Uint8Array | string;
}

export interface JobSpec {
  inputs: JobInput[];
  /** Arquivos auxiliares gravados na memória (podem depender dos caminhos das entradas). */
  extraFiles?: ExtraFile[] | ((ctx: { inputs: string[] }) => ExtraFile[]);
  /**
   * Monta os argumentos do FFmpeg. Recebe os caminhos das entradas, o diretório
   * de saída e o diretório dos arquivos extras.
   */
  args: (ctx: { inputs: string[]; out: string; extra: string }) => string[];
  /** Nomes de saída esperados (relativos a `out`). Se omitido, lê todos os arquivos gerados. */
  outputs?: string[];
  /** Duração (s) processada, para calcular o progresso. */
  duration?: number;
  /** Rótulo exibido na interface */
  label?: string;
  /** Usar ffprobe em vez de ffmpeg */
  probe?: boolean;
  /** Permite saídas vazias (ex.: análise que só gera log) */
  allowEmpty?: boolean;
}

export interface OutputFile {
  name: string;
  blob: Blob;
}

export interface JobResult {
  files: OutputFile[];
  logs: string[];
}

export type EngineStatus =
  | { state: "idle" }
  | { state: "loading"; progress?: LoadProgress }
  | { state: "running"; progress: number; label?: string }
  | { state: "error"; message: string };

type Listener = (s: EngineStatus) => void;

const MAX_LOG_LINES = 400;

class MediaEngine {
  private ff: FFmpeg | null = null;
  private loading: Promise<FFmpeg> | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private listeners = new Set<Listener>();
  private cancelCurrent: (() => void) | null = null;
  private jobCounter = 0;

  subscribe(fn: Listener) {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }

  private emit(s: EngineStatus) {
    for (const l of this.listeners) l(s);
  }

  get loaded() { return !!this.ff; }

  async load(onLoad?: (p: LoadProgress) => void): Promise<FFmpeg> {
    if (this.ff) return this.ff;
    this.loading ??= createFFmpeg((p) => {
      onLoad?.(p);
      this.emit({ state: "loading", progress: p });
    })
      .then((ff) => { this.ff = ff; return ff; })
      .finally(() => { this.loading = null; });
    return this.loading;
  }

  /** Encerra o worker e libera TODA a memória do WebAssembly. */
  reset() {
    try { this.ff?.terminate(); } catch { /* ignora */ }
    this.ff = null;
  }

  /** Cancela a operação em andamento (se houver). */
  cancel() {
    this.cancelCurrent?.();
  }

  run(spec: JobSpec, hooks: { onProgress?: (p: number) => void; onLog?: (line: string) => void; onLoad?: (p: LoadProgress) => void } = {}): Promise<JobResult> {
    const task = this.queue.then(() => this.execute(spec, hooks));
    this.queue = task.catch(() => undefined);
    return task;
  }

  private async execute(spec: JobSpec, hooks: { onProgress?: (p: number) => void; onLog?: (line: string) => void; onLoad?: (p: LoadProgress) => void }): Promise<JobResult> {
    let cancelled = false;
    const cancelPromise = new Promise<never>((_, reject) => {
      this.cancelCurrent = () => {
        cancelled = true;
        this.reset();
        reject(new CancelledError());
      };
    });
    cancelPromise.catch(() => undefined);

    try {
      const ff = await Promise.race([this.load(hooks.onLoad), cancelPromise]);
      const id = `job${++this.jobCounter}_${Date.now().toString(36)}`;
      const root = `/${id}`;
      const inDir = `${root}/in`;
      const out = `${root}/out`;
      const extra = `${root}/extra`;
      const logs: string[] = [];
      const totalInput = spec.inputs.reduce((s, i) => s + i.data.size, 0);

      const debug = typeof localStorage !== "undefined" && localStorage.getItem("mtDebug") === "1";
      if (debug) console.debug("[ffmpeg] args:", JSON.stringify(spec.args({ inputs: spec.inputs.map((_, i) => `input${i}`), out: "out", extra: "extra" })));
      const onLog = ({ message }: LogEvent) => {
        if (debug) console.debug("[ffmpeg]", message);
        logs.push(message);
        if (logs.length > MAX_LOG_LINES) logs.splice(0, logs.length - MAX_LOG_LINES);
        hooks.onLog?.(message);
        if (spec.duration && spec.duration > 0) {
          const m = /time=\s*(-?\d+):(\d+):(\d+(?:\.\d+)?)/.exec(message);
          if (m) {
            const t = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
            const p = Math.min(0.99, Math.max(0, t / spec.duration));
            hooks.onProgress?.(p);
            this.emit({ state: "running", progress: p, label: spec.label });
          }
        }
      };
      ff.on("log", onLog);
      this.emit({ state: "running", progress: 0, label: spec.label });

      const mounted: string[] = [];
      try {
        await ff.createDir(root);
        await ff.createDir(out);
        await ff.createDir(extra);
        await ff.createDir(inDir);

        // Entradas: WORKERFS (leitura direta do File/Blob, sem cópia)
        const inputPaths: string[] = [];
        const blobs = spec.inputs.map((inp, i) => {
          const ext = (inp.name.split(".").pop() || "bin").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8) || "bin";
          const name = `input${i}.${ext}`;
          inputPaths.push(`${inDir}/${name}`);
          return { name, data: inp.data };
        });
        if (blobs.length) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          await ff.mount("WORKERFS" as any, { blobs }, inDir);
          mounted.push(inDir);
        }

        const extras = typeof spec.extraFiles === "function" ? spec.extraFiles({ inputs: inputPaths }) : spec.extraFiles ?? [];
        for (const f of extras) {
          if (/[\\/]/.test(f.name)) throw new AppError("Nome de arquivo extra inválido.");
          await ff.writeFile(`${extra}/${f.name}`, f.data);
        }

        const userArgs = spec.args({ inputs: inputPaths, out, extra });
        // O nível de log do FFmpeg.wasm é global e persiste entre execuções no mesmo worker:
        // um ffprobe com "-v error" silenciaria os jobs seguintes (sem progresso nem medições).
        // Por isso todo job define o nível explicitamente.
        const args = spec.probe ? userArgs : ["-hide_banner", "-loglevel", "info", ...userArgs];
        const exec = spec.probe ? ff.ffprobe(args) : ff.exec(args);
        const code = await Promise.race([exec, cancelPromise]);
        if (cancelled) throw new CancelledError();

        // Leitura e validação das saídas
        let names = spec.outputs;
        if (!names) {
          const list = await ff.listDir(out);
          names = list.filter((n) => !n.isDir).map((n) => n.name).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
        }
        const files: OutputFile[] = [];
        for (const name of names) {
          let data: Uint8Array;
          try {
            data = (await ff.readFile(`${out}/${name}`)) as Uint8Array;
          } catch {
            continue;
          }
          if (!data.byteLength && !spec.allowEmpty) continue;
          const ext = name.split(".").pop() || "";
          files.push({ name, blob: new Blob([data as BlobPart], { type: mimeForExt(ext) }) });
          await ff.deleteFile(`${out}/${name}`).catch(() => undefined);
        }

        if (code !== 0 && !files.length) {
          throw new AppError(describeFailure(logs), "ffmpeg_failed", logs.slice(-30).join("\n"));
        }
        if (!files.length && !spec.allowEmpty) {
          throw new AppError("O processamento terminou, mas nenhum arquivo foi gerado. " + describeFailure(logs), "empty_output", logs.slice(-30).join("\n"));
        }

        hooks.onProgress?.(1);
        this.emit({ state: "idle" });
        return { files, logs };
      } finally {
        ff.off("log", onLog);
        if (this.ff === ff) {
          // Limpeza dos temporários
          for (const m of mounted) await ff.unmount(m).catch(() => undefined);
          await cleanupDir(ff, root);
          // Memória do WASM nunca encolhe: após arquivos grandes, recria o worker.
          if (totalInput > 150 * 1024 * 1024) this.reset();
        }
      }
    } catch (e) {
      if (cancelled || e instanceof CancelledError) {
        this.emit({ state: "idle" });
        throw new CancelledError();
      }
      // Após erro inesperado (ex.: falta de memória), o estado do WASM pode estar corrompido.
      if (!(e instanceof AppError) || e.code !== "ffmpeg_failed") this.reset();
      this.emit({ state: "error", message: e instanceof Error ? e.message : String(e) });
      throw e;
    } finally {
      this.cancelCurrent = null;
    }
  }
}

async function cleanupDir(ff: FFmpeg, dir: string) {
  try {
    const list = await ff.listDir(dir);
    for (const n of list) {
      if (n.name === "." || n.name === "..") continue;
      const p = `${dir}/${n.name}`;
      if (n.isDir) await cleanupDir(ff, p);
      else await ff.deleteFile(p).catch(() => undefined);
    }
    await ff.deleteDir(dir).catch(() => undefined);
  } catch { /* diretório já removido */ }
}

function describeFailure(logs: string[]): string {
  const text = logs.join("\n");
  const rules: [RegExp, string][] = [
    [/matches no streams|does not contain any stream|Stream map .* matches no/i, "O arquivo não possui a faixa necessária (por exemplo, não há áudio ou legenda)."],
    [/Invalid data found when processing input|moov atom not found/i, "O arquivo parece corrompido ou não é uma mídia suportada."],
    [/Unknown encoder|Encoder not found/i, "O formato de saída não é suportado pelo motor."],
    [/Could not write header|incorrect codec parameters|not supported in container|Could not find tag for codec/i, "O codec do arquivo não é compatível com o formato de saída escolhido. Tente ativar a recodificação ou outro formato."],
    [/Cannot allocate memory|out of memory/i, "Faltou memória. Tente um arquivo menor ou uma resolução menor."],
    [/Invalid argument|Error parsing|No such filter/i, "Parâmetros inválidos para este arquivo."],
  ];
  for (const [re, msg] of rules) if (re.test(text)) return msg;
  const lastErr = [...logs].reverse().find((l) => /error|invalid|failed/i.test(l));
  return lastErr ? `Detalhe técnico: ${lastErr.slice(0, 200)}` : "Verifique se o arquivo é válido.";
}

/** Instância única compartilhada por todas as ferramentas. */
export const engine = new MediaEngine();
export type { LoadProgress };
