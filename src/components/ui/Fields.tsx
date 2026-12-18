"use client";
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Info } from "lucide-react";

/** Ícone ⓘ com explicação curta: aparece ao passar o mouse, focar com Tab ou tocar. */
export function InfoTip({ children, label = "Mais informações" }: { children: ReactNode; label?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const id = useId();
  const tipRef = useRef<HTMLSpanElement>(null);
  const [dx, setDx] = useState(0);
  // mantém o balão dentro da tela (campos perto da borda, celulares)
  useLayoutEffect(() => {
    if (!open || !tipRef.current) { setDx(0); return; }
    const r = tipRef.current.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    setDx(r.left < 8 ? 8 - r.left : r.right > vw - 8 ? vw - 8 - r.right : 0);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", close); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <span ref={ref} className="group/tip relative inline-flex align-middle" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button type="button" aria-label={label} aria-describedby={open ? id : undefined} aria-expanded={open} data-testid="info"
        onClick={(e) => { e.preventDefault(); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
        className="inline-flex h-4 w-4 items-center justify-center rounded-full text-muted hover:text-brand focus-visible:text-brand focus-visible:outline-none">
        <Info size={14} />
      </button>
      {open && (
        <span ref={tipRef} role="tooltip" id={id} style={dx ? { marginLeft: dx } : undefined} className="absolute bottom-full left-1/2 z-50 mb-2 w-64 max-w-[80vw] -translate-x-1/2 rounded-lg border border-border bg-surface px-3 py-2 text-xs font-normal leading-relaxed text-text shadow-xl">
          {children}
        </span>
      )}
    </span>
  );
}

export function Field({ label, hint, info, children, htmlFor }: { label: ReactNode; hint?: ReactNode; info?: ReactNode; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="flex items-center gap-1.5"><label htmlFor={htmlFor} className="text-sm font-medium">{label}</label>{info && <InfoTip>{info}</InfoTip>}</span>
      {children}
      {hint && <p className="text-xs text-muted">{hint}</p>}
    </div>
  );
}

export interface Option<T extends string | number = string> { value: T; label: string }

export function Select<T extends string | number>({ id, value, onChange, options, disabled }: {
  id?: string; value: T; onChange: (v: T) => void; options: Option<T>[]; disabled?: boolean;
}) {
  return (
    <select
      id={id}
      className="field"
      value={String(value)}
      disabled={disabled}
      onChange={(e) => {
        const opt = options.find((o) => String(o.value) === e.target.value);
        if (opt) onChange(opt.value);
      }}
    >
      {options.map((o) => (
        <option key={String(o.value)} value={String(o.value)}>{o.label}</option>
      ))}
    </select>
  );
}

/** Limpa o que foi digitado num campo numérico: só dígitos, um separador decimal (vírgula ou ponto) e o sinal de menos no início. */
export function cleanNumber(raw: string, { integer = false, negative = true } = {}): string {
  let s = raw.replace(integer ? /[^\d-]/g : /[^\d,.-]/g, "");
  const neg = negative && s.startsWith("-");
  s = s.replace(/-/g, "");
  if (!integer) {
    const i = s.search(/[,.]/);
    if (i >= 0) s = s.slice(0, i + 1) + s.slice(i + 1).replace(/[,.]/g, "");
  }
  return (neg ? "-" : "") + s;
}

export function NumberInput({ id, value, onChange, min, max, step = 1, disabled, suffix, decimal }: {
  id?: string; value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; disabled?: boolean; suffix?: string;
  /** Aceita casas decimais. Padrão: só quando o passo não é inteiro. */
  decimal?: boolean;
}) {
  const integer = !(decimal ?? !Number.isInteger(step));
  const negative = min === undefined || min < 0;
  const fmt = (v: number) => (Number.isFinite(v) ? String(v).replace(".", ",") : "");
  const [text, setText] = useState(fmt(value));
  const parse = (t: string) => (t === "" || t === "-" ? NaN : Number(t.replace(",", ".")));
  // acompanha mudanças vindas de fora (presets, proporção travada…) sem atrapalhar a digitação
  useEffect(() => { if (parse(text) !== value && !(Number.isNaN(value) && Number.isNaN(parse(text)))) setText(fmt(value)); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const clamp = (v: number) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v));
  const bump = (dir: 1 | -1) => {
    const base = Number.isFinite(value) ? value : (min ?? 0);
    const v = clamp(Math.round((base + dir * step) * 1e6) / 1e6);
    setText(fmt(v)); onChange(v);
  };
  return (
    <div className="flex items-center gap-2">
      <input
        id={id}
        type="text"
        inputMode={integer ? "numeric" : "decimal"}
        autoComplete="off"
        className="field"
        value={text}
        disabled={disabled}
        onChange={(e) => { const t = cleanNumber(e.target.value, { integer, negative }); setText(t); onChange(parse(t)); }}
        onKeyDown={(e) => { if (e.key === "ArrowUp") { e.preventDefault(); bump(1); } else if (e.key === "ArrowDown") { e.preventDefault(); bump(-1); } }}
        onBlur={() => { const v = parse(text); if (Number.isFinite(v) && clamp(v) !== v) { setText(fmt(clamp(v))); onChange(clamp(v)); } }}
      />
      {suffix && <span className="text-sm text-muted whitespace-nowrap">{suffix}</span>}
    </div>
  );
}

export function Range({ id, value, onChange, min, max, step = 1, disabled, format }: {
  id?: string; value: number; onChange: (v: number) => void; min: number; max: number; step?: number; disabled?: boolean; format?: (v: number) => string;
}) {
  return (
    <div className="flex items-center gap-3">
      <input id={id} type="range" className="w-full" value={value} min={min} max={max} step={step} disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))} />
      <span className="w-20 text-right text-sm tabular-nums text-muted">{format ? format(value) : value}</span>
    </div>
  );
}

export function Segmented<T extends string>({ value, onChange, options, disabled, ariaLabel }: {
  value: T; onChange: (v: T) => void; options: Option<T>[]; disabled?: boolean; ariaLabel?: string;
}) {
  return (
    <div role="radiogroup" aria-label={ariaLabel} className="inline-flex flex-wrap gap-1 rounded-lg border border-border bg-surface-2 p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          disabled={disabled}
          onClick={() => onChange(o.value)}
          className={`rounded-md px-3 py-1.5 text-sm transition-colors ${value === o.value ? "bg-brand text-brand-contrast font-semibold" : "text-muted hover:text-text"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Checkbox({ checked, onChange, label, disabled, info }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; disabled?: boolean; info?: ReactNode }) {
  const box = (
    <label className="inline-flex cursor-pointer items-center gap-2 text-sm">
      <input type="checkbox" className="h-4 w-4 accent-[var(--brand)]" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
  return info ? <span className="inline-flex items-center gap-1.5">{box}<InfoTip>{info}</InfoTip></span> : box;
}

export function TimeInput({ id, value, onChange, max, disabled }: { id?: string; value: number; onChange: (v: number) => void; max?: number; disabled?: boolean }) {
  // Edição livre em HH:MM:SS.mmm; valida ao sair do campo
  return (
    <input
      id={id}
      key={value}
      className="field font-mono"
      defaultValue={formatTimecode(value)}
      disabled={disabled}
      inputMode="decimal"
      placeholder="00:00:00.000"
      onBlur={(e) => {
        const v = parseTimecode(e.target.value);
        if (v === null || v < 0 || (max !== undefined && v > max)) {
          e.target.value = formatTimecode(value);
          return;
        }
        onChange(v);
      }}
      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
    />
  );
}

import { formatTimecode, parseTimecode } from "@/lib/format";
