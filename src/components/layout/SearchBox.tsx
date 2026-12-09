"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { searchTools } from "@/lib/tools/catalog";
import { Icon } from "@/components/ui/Icon";

export function SearchBox({ autoFocus = false, large = false }: { autoFocus?: boolean; large?: boolean }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const router = useRouter();
  const ref = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const results = searchTools(q).slice(0, 8);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k" && !large) { e.preventDefault(); inputRef.current?.focus(); }
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDoc); document.removeEventListener("keydown", onKey); };
  }, [large]);

  return (
    <div ref={ref} className="relative w-full">
      <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" size={large ? 20 : 16} />
      <input
        ref={inputRef}
        type="search"
        role="combobox"
        aria-expanded={open && results.length > 0}
        aria-controls={listId}
        aria-label="Pesquisar ferramentas"
        autoFocus={autoFocus}
        value={q}
        placeholder={large ? "O que você quer fazer? Ex.: cortar vídeo, mp3, legenda…" : "Pesquisar ferramentas (Ctrl+K)"}
        onChange={(e) => { setQ(e.target.value); setOpen(true); setActive(0); }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, results.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
          else if (e.key === "Enter" && results[active]) { router.push(results[active].route); setOpen(false); setQ(""); }
          else if (e.key === "Escape") setOpen(false);
        }}
        className={`w-full rounded-lg border border-border bg-surface-2 text-text placeholder:text-muted focus:border-brand focus:outline-none ${large ? "py-3.5 pl-11 pr-4 text-base" : "py-2 pl-9 pr-3 text-sm"}`}
      />
      {open && q.trim() && (
        <div id={listId} role="listbox" className="absolute z-50 mt-2 w-full overflow-hidden rounded-card border border-border bg-surface shadow-xl">
          {results.length === 0 && <p className="p-4 text-sm text-muted">Nenhuma ferramenta encontrada.</p>}
          {results.map((t, i) => (
            <Link key={t.id} href={t.route} role="option" aria-selected={i === active}
              onClick={() => { setOpen(false); setQ(""); }}
              className={`flex items-start gap-3 px-4 py-3 text-sm ${i === active ? "bg-surface-2" : "hover:bg-surface-2"}`}>
              <Icon name={t.icon} className="mt-0.5 shrink-0 text-brand" size={18} />
              <span>
                <span className="block font-medium">{t.title}</span>
                <span className="line-clamp-1 text-xs text-muted">{t.description}</span>
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
