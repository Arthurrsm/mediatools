"use client";
import { Loader2, XCircle, AlertCircle, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { formatBytes, formatDuration } from "@/lib/format";
import type { useJob } from "@/hooks/useJob";

type Job = ReturnType<typeof useJob<unknown>>;

/** Barra de execução: botão principal, progresso, carregamento do motor, cancelar e erros. */
export function JobStatus({ job, onRun, runLabel = "Processar", disabled, hint }: {
  job: Pick<Job, "status" | "progress" | "load" | "stage" | "error" | "elapsed" | "cancel">;
  onRun: () => void;
  runLabel?: string;
  disabled?: boolean;
  hint?: string;
}) {
  const running = job.status === "running";
  const pct = Math.round(job.progress * 100);
  return (
    <div className="rounded-card border border-border bg-surface p-4 sm:p-5" aria-live="polite">
      <div className="flex flex-wrap items-center gap-3">
        <Button size="lg" onClick={onRun} disabled={disabled || running} data-testid="run">
          {running ? <Loader2 className="animate-spin" size={18} /> : null}
          {running ? "Processando…" : runLabel}
        </Button>
        {running && (
          <Button variant="danger" onClick={job.cancel} data-testid="cancel">
            <XCircle size={16} /> Cancelar
          </Button>
        )}
        {hint && !running && <p className="text-xs text-muted">{hint}</p>}
      </div>

      {running && (
        <div className="mt-4 space-y-2">
          {job.load ? (
            <>
              <div className="flex justify-between text-xs text-muted">
                <span>Baixando o motor de processamento (apenas na primeira vez)…</span>
                <span className="tabular-nums">{formatBytes(job.load.loaded)} / {formatBytes(job.load.total)}</span>
              </div>
              <Bar value={job.load.loaded / job.load.total} />
            </>
          ) : (
            <>
              <div className="flex justify-between text-xs text-muted">
                <span>{job.stage || "Processando no seu dispositivo…"}</span>
                <span className="tabular-nums">{pct > 0 ? `${pct}% · ` : ""}{formatDuration(job.elapsed)}</span>
              </div>
              <Bar value={job.progress} indeterminate={job.progress <= 0} />
            </>
          )}
        </div>
      )}

      {job.status === "error" && job.error && (
        <p role="alert" className="mt-4 flex gap-2 text-sm text-danger"><AlertCircle size={18} className="shrink-0" /> {job.error}</p>
      )}
      {job.status === "cancelled" && <p className="mt-4 text-sm text-muted">Operação cancelada.</p>}
      {job.status === "done" && (
        <p className="mt-4 flex items-center gap-2 text-sm text-success" data-testid="done"><CheckCircle2 size={18} /> Concluído em {formatDuration(job.elapsed)}.</p>
      )}
    </div>
  );
}

export function Bar({ value, indeterminate }: { value: number; indeterminate?: boolean }) {
  return (
    <div className="h-2 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={indeterminate ? undefined : Math.round(value * 100)}>
      <div className={`h-full rounded-full bg-brand transition-[width] duration-300 ${indeterminate ? "w-1/3 animate-pulse" : ""}`}
        style={indeterminate ? undefined : { width: `${Math.max(2, Math.min(100, value * 100))}%` }} />
    </div>
  );
}
