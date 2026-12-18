"use client";
import { cleanNumber } from "@/components/ui/Fields";
import { useEffect, useState, type ReactNode } from "react";
import { Check, Copy, Download, Eraser } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Section } from "@/components/ui/Card";
import { downloadBlob } from "@/lib/files";

/** Componentes compartilhados pelas ferramentas utilitárias. */

export function CopyButton({ text, label = "Copiar", size = "sm" }: { text: string; label?: string; size?: "sm" | "md" }) {
  const [ok, setOk] = useState(false);
  return (
    <Button variant="secondary" size={size} disabled={!text} onClick={async () => {
      try { await navigator.clipboard.writeText(text); } catch {
        const t = document.createElement("textarea"); t.value = text; document.body.appendChild(t); t.select(); document.execCommand("copy"); t.remove();
      }
      setOk(true); setTimeout(() => setOk(false), 1500);
    }}>
      {ok ? <Check size={15} /> : <Copy size={15} />} {ok ? "Copiado!" : label}
    </Button>
  );
}

export function DownloadText({ text, name, label = "Baixar .txt", type = "text/plain" }: { text: string; name: string; label?: string; type?: string }) {
  return <Button variant="secondary" size="sm" disabled={!text} onClick={() => downloadBlob(new Blob([text], { type: `${type};charset=utf-8` }), name)}><Download size={15} /> {label}</Button>;
}

export function TextArea({ value, onChange, placeholder, rows = 8, readOnly, id, mono, testId }: {
  value: string; onChange?: (v: string) => void; placeholder?: string; rows?: number; readOnly?: boolean; id?: string; mono?: boolean; testId?: string;
}) {
  return (
    <textarea id={id} data-testid={testId} className={`field min-h-24 w-full resize-y ${mono ? "font-mono text-sm" : ""}`} rows={rows} value={value} readOnly={readOnly}
      placeholder={placeholder} spellCheck={!mono && !readOnly} onChange={(e) => onChange?.(e.target.value)} />
  );
}

/** Entrada de texto padrão com contador e botão de limpar. */
export function InputBox({ value, onChange, placeholder = "Digite ou cole o texto aqui…", rows = 8, title = "Texto", mono }: {
  value: string; onChange: (v: string) => void; placeholder?: string; rows?: number; title?: string; mono?: boolean;
}) {
  return (
    <Section title={title} actions={<Button variant="ghost" size="sm" onClick={() => onChange("")} disabled={!value}><Eraser size={15} /> Limpar</Button>}>
      <TextArea value={value} onChange={onChange} placeholder={placeholder} rows={rows} mono={mono} testId="input" />
    </Section>
  );
}

/** Saída de texto com copiar e baixar. */
export function OutputBox({ value, title = "Resultado", rows = 8, mono, file = "resultado.txt", extra }: {
  value: string; title?: string; rows?: number; mono?: boolean; file?: string; extra?: ReactNode;
}) {
  return (
    <Section title={title} actions={<div className="flex flex-wrap gap-2">{extra}<CopyButton text={value} /><DownloadText text={value} name={file} /></div>}>
      <TextArea value={value} readOnly rows={rows} mono={mono} testId="output" />
    </Section>
  );
}

export function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded-lg border border-border bg-surface-2 p-3 text-center">
      <div className="text-xl font-bold tabular-nums" data-testid={`stat-${label}`}>{value}</div>
      <div className="mt-0.5 text-xs text-muted">{label}</div>
    </div>
  );
}

export type InputFilter = "int" | "sint" | "dec" | "sdec" | ((v: string) => string);
/** Aplica o filtro do campo: "int" inteiros positivos, "sint" inteiros com sinal, "dec"/"sdec" decimais (vírgula ou ponto). */
export function applyFilter(v: string, f?: InputFilter): string {
  if (!f) return v;
  if (typeof f === "function") return f(v);
  if (f === "dec" || f === "sdec") return brNumber(v, f === "sdec");
  return cleanNumber(v, { integer: true, negative: f === "sint" });
}
/** Número no formato brasileiro: dígitos, ponto de milhar, uma vírgula decimal (ou um ponto decimal) e o sinal de menos no início. */
export function brNumber(v: string, negative = true): string {
  let s = v.replace(/[^\d.,-]/g, "");
  const neg = negative && s.trimStart().startsWith("-");
  s = s.replace(/-/g, "");
  const c = s.indexOf(",");
  if (c >= 0) s = s.slice(0, c + 1) + s.slice(c + 1).replace(/[.,]/g, "");
  return (neg ? "-" : "") + s;
}

export function TextInput({ value, onChange, placeholder, id, type = "text", mono, filter, inputMode, maxLength, ...rest }: {
  value: string | number; onChange: (v: string) => void; placeholder?: string; id?: string; type?: string; mono?: boolean; min?: number; max?: number; step?: number | string; inputMode?: "numeric" | "decimal" | "text" | "tel";
  /** Restringe o que pode ser digitado (veja InputFilter). */
  filter?: InputFilter; maxLength?: number;
}) {
  const im = inputMode ?? (filter === "int" || filter === "sint" ? "numeric" : filter === "dec" || filter === "sdec" ? "decimal" : undefined);
  return <input id={id} type={type} className={`field ${mono ? "font-mono" : ""}`} value={value} placeholder={placeholder} inputMode={im} maxLength={maxLength} autoComplete={filter ? "off" : undefined}
    onChange={(e) => onChange(applyFilter(e.target.value, filter))} {...rest} />;
}

/** Valor que persiste no navegador (localStorage). */
export function useStored<T>(key: string, initial: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(initial);
  useEffect(() => {
    try { const s = localStorage.getItem(`mt:${key}`); if (s !== null) setV(JSON.parse(s)); } catch { /* ignora */ }
  }, [key]);
  const set = (x: T) => { setV(x); try { localStorage.setItem(`mt:${key}`, JSON.stringify(x)); } catch { /* ignora */ } };
  return [v, set];
}

/** Número aleatório criptograficamente seguro em [0, n). */
export function randInt(n: number): number {
  if (n <= 0) return 0;
  const max = Math.floor(0xffffffff / n) * n;
  const a = new Uint32Array(1);
  do crypto.getRandomValues(a); while (a[0] >= max);
  return a[0] % n;
}
export const pick = <T,>(a: readonly T[]): T => a[randInt(a.length)];
export function shuffle<T>(a: T[]): T[] {
  const x = [...a];
  for (let i = x.length - 1; i > 0; i--) { const j = randInt(i + 1); [x[i], x[j]] = [x[j], x[i]]; }
  return x;
}

/** Interpreta números no formato brasileiro ("1.234,56") ou internacional ("1234.56"). */
export function parseNum(s: string): number {
  const t = String(s).trim().replace(/\s/g, "");
  if (!t) return NaN;
  if (/,\d*$/.test(t) || (t.includes(",") && t.includes(".") && t.lastIndexOf(",") > t.lastIndexOf("."))) return Number(t.replace(/\./g, "").replace(",", "."));
  return Number(t.replace(/,/g, ""));
}
export const fmtNum = (n: number, max = 2) => Number.isFinite(n) ? n.toLocaleString("pt-BR", { maximumFractionDigits: max }) : "—";
export const fmtBRL = (n: number) => Number.isFinite(n) ? n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : "—";
