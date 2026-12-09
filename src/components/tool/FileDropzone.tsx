"use client";
import { useRef, useState, type DragEvent } from "react";
import { Upload, X, FileIcon, AlertTriangle } from "lucide-react";
import { acceptAttr, acceptMap, maxFileMB, sniffDangerous, validateFile, type AcceptKind } from "@/lib/files";
import { formatBytes } from "@/lib/format";
import { toUserMessage } from "@/lib/errors";
import { limits } from "@/config/limits";

interface Props {
  kind: AcceptKind;
  files: File[];
  onFiles: (files: File[]) => void;
  multiple?: boolean;
  maxFiles?: number;
  disabled?: boolean;
  label?: string;
  compact?: boolean;
}

/** Seleção de arquivos por clique ou arrastar-e-soltar, com validação. */
export function FileDropzone({ kind, files, onFiles, multiple = false, maxFiles = 50, disabled, label, compact }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const accept = async (list: FileList | File[]) => {
    setError(null);
    const incoming = Array.from(list);
    const valid: File[] = [];
    for (const f of incoming) {
      try {
        validateFile(f, kind);
        if (await sniffDangerous(f)) throw new Error(`"${f.name}" não é um arquivo de mídia válido.`);
        valid.push(f);
      } catch (e) {
        setError(toUserMessage(e));
      }
    }
    if (!valid.length) return;
    const next = multiple ? [...files, ...valid].slice(0, maxFiles) : [valid[0]];
    if (multiple && files.length + valid.length > maxFiles) setError(`Máximo de ${maxFiles} arquivos.`);
    onFiles(next);
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDrag(false);
    if (!disabled && e.dataTransfer.files.length) void accept(e.dataTransfer.files);
  };

  const big = files.some((f) => f.size > limits.warnFileMB * 1024 * 1024);
  const showZone = multiple || files.length === 0;

  return (
    <div className="space-y-3">
      {showZone && (
        <div
          role="button"
          tabIndex={0}
          aria-disabled={disabled}
          onClick={() => !disabled && inputRef.current?.click()}
          onKeyDown={(e) => { if ((e.key === "Enter" || e.key === " ") && !disabled) { e.preventDefault(); inputRef.current?.click(); } }}
          onDragOver={(e) => { e.preventDefault(); if (!disabled) setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={onDrop}
          className={`flex cursor-pointer flex-col items-center justify-center rounded-card border-2 border-dashed text-center transition-colors ${compact ? "p-5" : "p-8 sm:p-10"} ${drag ? "border-brand bg-brand/10" : "border-border bg-surface hover:border-brand/60"} ${disabled ? "pointer-events-none opacity-60" : ""}`}
        >
          <Upload className="text-brand" size={compact ? 24 : 32} />
          <p className="mt-3 font-medium">{label ?? (multiple ? "Arraste arquivos aqui ou clique para selecionar" : "Arraste um arquivo aqui ou clique para selecionar")}</p>
          <p className="mt-1 text-xs text-muted">{acceptMap[kind].label} · até {formatBytes(maxFileMB(kind) * 1024 * 1024, 0)}</p>
        </div>
      )}
      <input
        ref={inputRef}
        type="file"
        hidden
        multiple={multiple}
        accept={acceptAttr(kind)}
        data-testid="file-input"
        onChange={(e) => { if (e.target.files) void accept(e.target.files); e.target.value = ""; }}
      />
      {files.length > 0 && (
        <ul className="space-y-2">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`} className="flex items-center gap-3 rounded-lg border border-border bg-surface px-3 py-2 text-sm">
              <FileIcon size={16} className="shrink-0 text-muted" />
              <span className="min-w-0 flex-1 truncate" title={f.name}>{f.name}</span>
              <span className="shrink-0 tabular-nums text-muted">{formatBytes(f.size)}</span>
              {!multiple && (
                <button type="button" className="shrink-0 text-xs text-brand hover:underline" disabled={disabled} onClick={() => inputRef.current?.click()}>
                  Trocar
                </button>
              )}
              <button type="button" aria-label={`Remover ${f.name}`} disabled={disabled}
                onClick={() => onFiles(files.filter((_, j) => j !== i))} className="shrink-0 rounded p-1 text-muted hover:text-danger">
                <X size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {big && (
        <p className="flex items-center gap-2 text-xs text-warning">
          <AlertTriangle size={14} /> Arquivo grande: o processamento pode ser lento e consumir bastante memória do navegador.
        </p>
      )}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </div>
  );
}
