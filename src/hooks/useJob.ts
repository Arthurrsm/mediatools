"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { engine, type LoadProgress, type OutputFile } from "@/lib/engine/engine";
import { isCancelled, toUserMessage } from "@/lib/errors";

export type JobStatus = "idle" | "running" | "done" | "error" | "cancelled";

export interface JobHooks {
  onProgress: (p: number) => void;
  onLoad: (p: LoadProgress) => void;
  setStage: (s: string) => void;
  signal: AbortSignal;
}

/**
 * Estado padronizado de uma operação: progresso, carregamento do motor,
 * erro, cancelamento e resultados. Usado por todas as ferramentas.
 */
export function useJob<T = OutputFile[]>() {
  const [status, setStatus] = useState<JobStatus>("idle");
  const [progress, setProgress] = useState(0);
  const [load, setLoad] = useState<LoadProgress | null>(null);
  const [stage, setStage] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<T | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const abortRef = useRef<AbortController | null>(null);
  const startRef = useRef(0);

  useEffect(() => {
    if (status !== "running") return;
    const t = setInterval(() => setElapsed((Date.now() - startRef.current) / 1000), 500);
    return () => clearInterval(t);
  }, [status]);

  // Cancela ao sair da página
  useEffect(() => () => { if (abortRef.current) { abortRef.current.abort(); engine.cancel(); } }, []);

  const run = useCallback(async (fn: (h: JobHooks) => Promise<T>) => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setStatus("running");
    setProgress(0);
    setLoad(null);
    setError(null);
    setResult(null);
    setStage("");
    startRef.current = Date.now();
    setElapsed(0);
    try {
      const r = await fn({
        onProgress: (p) => { if (!ctrl.signal.aborted) { setLoad(null); setProgress(p); } },
        onLoad: (p) => { if (!ctrl.signal.aborted) setLoad(p.stage === "init" ? null : p); },
        setStage: (s) => { if (!ctrl.signal.aborted) setStage(s); },
        signal: ctrl.signal,
      });
      if (ctrl.signal.aborted) return;
      setResult(r);
      setProgress(1);
      setStatus("done");
    } catch (e) {
      if (ctrl.signal.aborted || isCancelled(e)) {
        setStatus("cancelled");
        return;
      }
      console.error(e);
      setError(toUserMessage(e));
      setStatus("error");
    } finally {
      if (abortRef.current === ctrl) abortRef.current = null;
    }
  }, []);

  const cancel = useCallback(() => {
    abortRef.current?.abort();
    engine.cancel();
    setStatus("cancelled");
  }, []);

  const reset = useCallback(() => {
    setStatus("idle");
    setResult(null);
    setError(null);
    setProgress(0);
  }, []);

  return { status, progress, load, stage, error, result, elapsed, run, cancel, reset, running: status === "running", setResult };
}
