"use client";
import { Download, Archive, Pencil } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { useObjectUrl } from "@/hooks/useObjectUrl";
import { downloadBlob } from "@/lib/files";
import { formatBytes, percentChange } from "@/lib/format";
import { createZip } from "@/lib/zip";

export interface ResultItem { name: string; blob: Blob; note?: string }

/** Lista de resultados com pré-visualização, tamanho, comparação e download. */
export function Results({ items, originalSize, title = "Resultado", zipName = "resultados.zip", preview = true, gallery = false, onEdit }: {
  items: ResultItem[];
  originalSize?: number;
  title?: string;
  zipName?: string;
  preview?: boolean;
  /** Grade de miniaturas (para muitas imagens, ex.: frames) */
  gallery?: boolean;
  /** Mostra o botão "Editar" nas imagens */
  onEdit?: (item: ResultItem) => void;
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
      {gallery ? (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" data-testid="gallery">
          {items.map((it, i) => <GalleryItem key={`${it.name}-${i}`} item={it} onEdit={onEdit} />)}
        </ul>
      ) : (
        <ul className="space-y-3">
          {items.map((it, i) => <ResultRow key={`${it.name}-${i}`} item={it} preview={preview && items.length <= 12} onEdit={onEdit} />)}
        </ul>
      )}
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

function GalleryItem({ item, onEdit }: { item: ResultItem; onEdit?: (item: ResultItem) => void }) {
  const url = useObjectUrl(item.blob);
  return (
    <li className="overflow-hidden rounded-lg border border-border bg-surface-2">
      {url && (
        <a href={url} target="_blank" rel="noreferrer" className="checker block">
          <img src={url} alt={item.name} loading="lazy" className="aspect-video w-full object-contain" />
        </a>
      )}
      <div className="p-2 text-xs">
        <p className="truncate tabular-nums text-muted" title={item.name}>{item.note ?? item.name}</p>
        <div className="mt-1.5 flex gap-1">
          {onEdit && item.blob.type.startsWith("image/") && (
            <Button variant="secondary" size="sm" className="flex-1 !px-2 !py-1" onClick={() => onEdit(item)} data-testid="edit"><Pencil size={14} /> Editar</Button>
          )}
          <Button size="sm" className={`!px-2 !py-1 ${onEdit ? "" : "flex-1"}`} onClick={() => downloadBlob(item.blob, item.name)} aria-label={`Baixar ${item.name}`} data-testid="download"><Download size={14} /></Button>
        </div>
      </div>
    </li>
  );
}

function ResultRow({ item, preview, onEdit }: { item: ResultItem; preview: boolean; onEdit?: (item: ResultItem) => void }) {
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
        {onEdit && item.blob.type.startsWith("image/") && (
          <Button variant="secondary" size="sm" onClick={() => onEdit(item)} data-testid="edit"><Pencil size={16} /> Editar</Button>
        )}
        <Button size="sm" onClick={() => downloadBlob(item.blob, item.name)} data-testid="download">
          <Download size={16} /> Baixar
        </Button>
      </div>
    </li>
  );
}
