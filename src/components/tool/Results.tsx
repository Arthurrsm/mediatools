"use client";
import { Download, Archive } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { useObjectUrl } from "@/hooks/useObjectUrl";
import { downloadBlob } from "@/lib/files";
import { formatBytes, percentChange } from "@/lib/format";
import { createZip } from "@/lib/zip";

export interface ResultItem { name: string; blob: Blob; note?: string }

/** Lista de resultados com pré-visualização, tamanho, comparação e download. */
export function Results({ items, originalSize, title = "Resultado", zipName = "resultados.zip", preview = true }: {
  items: ResultItem[];
  originalSize?: number;
  title?: string;
  zipName?: string;
  preview?: boolean;
}) {
  const [zipping, setZipping] = useState(false);
  if (!items.length) return null;
  const total = items.reduce((s, i) => s + i.blob.size, 0);
  return (
    <section className="rounded-card border border-brand/40 bg-surface p-4 sm:p-5" data-testid="results">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold">{title}{items.length > 1 ? ` (${items.length} arquivos)` : ""}</h2>
        {items.length > 1 && (
          <Button variant="secondary" size="sm" disabled={zipping} onClick={async () => {
            setZipping(true);
            try { downloadBlob(await createZip(items), zipName); } finally { setZipping(false); }
          }}>
            <Archive size={16} /> {zipping ? "Gerando ZIP…" : "Baixar todos (ZIP)"}
          </Button>
        )}
      </div>
      {originalSize !== undefined && (
        <div className="mb-4 grid grid-cols-3 gap-3 text-center">
          <Stat label="Original" value={formatBytes(originalSize)} />
          <Stat label="Resultado" value={formatBytes(total)} />
          <Stat label="Variação" value={percentChange(originalSize, total)} highlight={total < originalSize} />
        </div>
      )}
      <ul className="space-y-3">
        {items.map((it, i) => <ResultRow key={`${it.name}-${i}`} item={it} preview={preview && items.length <= 12} />)}
      </ul>
    </section>
  );
}

function Stat({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div className="rounded-lg bg-surface-2 p-3">
      <p className="text-xs text-muted">{label}</p>
      <p className={`mt-1 font-semibold tabular-nums ${highlight ? "text-success" : ""}`}>{value}</p>
    </div>
  );
}

function ResultRow({ item, preview }: { item: ResultItem; preview: boolean }) {
  const url = useObjectUrl(preview ? item.blob : null);
  const type = item.blob.type;
  return (
    <li className="rounded-lg border border-border bg-surface-2 p-3">
      {preview && url && (
        <div className="mb-3 overflow-hidden rounded-md">
          {type.startsWith("video/") && <video src={url} controls className="max-h-80 w-full bg-black" />}
          {type.startsWith("audio/") && <audio src={url} controls className="w-full" />}
          {type.startsWith("image/") && <img src={url} alt={item.name} className="checker mx-auto max-h-80 object-contain" />}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="min-w-0 flex-1 truncate font-medium" title={item.name}>{item.name}</span>
        {item.note && <span className="text-xs text-muted">{item.note}</span>}
        <span className="tabular-nums text-muted">{formatBytes(item.blob.size)}</span>
        <Button size="sm" onClick={() => downloadBlob(item.blob, item.name)} data-testid="download">
          <Download size={16} /> Baixar
        </Button>
      </div>
    </li>
  );
}
