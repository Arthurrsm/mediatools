"use client";
import type { ReactNode } from "react";

export function Field({ label, hint, children, htmlFor }: { label: ReactNode; hint?: ReactNode; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={htmlFor} className="text-sm font-medium">{label}</label>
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

export function NumberInput({ id, value, onChange, min, max, step = 1, disabled, suffix }: {
  id?: string; value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; disabled?: boolean; suffix?: string;
}) {
  return (
    <div className="flex items-center gap-2">
      <input
        id={id}
        type="number"
        className="field"
        value={Number.isFinite(value) ? value : ""}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value === "" ? NaN : Number(e.target.value))}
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

export function Checkbox({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; disabled?: boolean }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-sm">
      <input type="checkbox" className="h-4 w-4 accent-[var(--brand)]" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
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
