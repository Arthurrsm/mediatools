"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Flag, Pause, Play, RotateCcw, Search } from "lucide-react";
import { Section } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Checkbox, Field, Segmented, Select } from "@/components/ui/Fields";
import { CopyButton, DownloadText, Stat, TextArea, TextInput, fmtBRL, fmtNum, parseNum, useStored } from "./ui";

function Result({ children }: { children: React.ReactNode }) {
  return <div className="mt-4 rounded-lg border border-brand/40 bg-brand/10 p-4 text-lg" data-testid="result">{children}</div>;
}
const N = (label: string, v: string, set: (s: string) => void, id: string, ph = "", o: { info?: React.ReactNode; signed?: boolean } = {}) => <Field label={label} htmlFor={id} info={o.info}><TextInput id={id} value={v} onChange={set} placeholder={ph} filter={o.signed ? "sdec" : "dec"} /></Field>;
const timeChars = (v: string) => v.replace(/[^\d:]/g, "");

// ───────────── Porcentagem ─────────────
export function PercentCalculator() {
  const [v, setV] = useState<Record<string, string>>({});
  const g = (k: string) => parseNum(v[k] ?? "");
  const s = (k: string) => (x: string) => setV((o) => ({ ...o, [k]: x }));
  const row = (title: string, a: string, mid: string, b: string, res: number, suffix = "") => (
    <Section title={title}>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <div className="w-28"><TextInput value={v[a] ?? ""} onChange={s(a)} filter="sdec" /></div><span>{mid}</span>
        <div className="w-28"><TextInput value={v[b] ?? ""} onChange={s(b)} filter="sdec" /></div>
        <span>=</span><strong className="text-lg text-brand" data-testid={`pct-${a}`}>{Number.isFinite(res) ? `${fmtNum(res, 4)}${suffix}` : "—"}</strong>
      </div>
    </Section>
  );
  return (
    <div className="space-y-4">
      {row("Quanto é X% de Y?", "a1", "% de", "b1", (g("a1") / 100) * g("b1"))}
      {row("X é quantos % de Y?", "a2", "é quantos % de", "b2", (g("a2") / g("b2")) * 100, "%")}
      {row("Variação percentual de X para Y (aumento ou desconto)", "a3", "para", "b3", ((g("b3") - g("a3")) / g("a3")) * 100, "%")}
      {row("Aumentar X em Y%", "a4", "+", "b4", g("a4") * (1 + g("b4") / 100))}
      {row("Diminuir X em Y% (desconto)", "a5", "−", "b5", g("a5") * (1 - g("b5") / 100))}
      {row("Valor original antes de um aumento: X já com Y% de acréscimo", "a6", "com", "b6", g("a6") / (1 + g("b6") / 100))}
    </div>
  );
}

// ───────────── Regra de três ─────────────
export function RuleOfThree() {
  const [a, setA] = useState(""), [b, setB] = useState(""), [c, setC] = useState("");
  const [inv, setInv] = useState(false);
  const A = parseNum(a), B = parseNum(b), C = parseNum(c);
  const x = inv ? (A * B) / C : (B * C) / A;
  return (
    <div className="space-y-5">
      <Section title="Valores">
        <Segmented value={inv ? "i" : "d"} onChange={(v) => setInv(v === "i")} options={[{ value: "d", label: "Diretamente proporcional" }, { value: "i", label: "Inversamente proporcional" }]} />
        <div className="mt-4 grid max-w-md grid-cols-[1fr_auto_1fr] items-center gap-3 text-center">
          <TextInput value={a} onChange={setA} placeholder="A" filter="sdec" /><span>→</span><TextInput value={b} onChange={setB} placeholder="B" filter="sdec" />
          <TextInput value={c} onChange={setC} placeholder="C" filter="sdec" /><span>→</span><div className="field font-bold text-brand" data-testid="result">{Number.isFinite(x) ? fmtNum(x, 6) : "X"}</div>
        </div>
        <p className="mt-4 text-sm text-muted">{inv ? "Inversa: quando um aumenta, o outro diminui (ex.: mais trabalhadores, menos dias). X = A × B ÷ C." : "Direta: se A corresponde a B, então C corresponde a X. X = B × C ÷ A."}</p>
      </Section>
    </div>
  );
}

// ───────────── Datas ─────────────
const today = () => new Date().toISOString().slice(0, 10);
const parseDate = (s: string) => { const d = new Date(`${s}T12:00:00`); return Number.isNaN(d.getTime()) ? null : d; };
const fmtDate = (d: Date) => d.toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long", year: "numeric" });
function ymd(a: Date, b: Date) {
  let y = b.getFullYear() - a.getFullYear(), m = b.getMonth() - a.getMonth(), d = b.getDate() - a.getDate();
  if (d < 0) { m--; d += new Date(b.getFullYear(), b.getMonth(), 0).getDate(); }
  if (m < 0) { y--; m += 12; }
  return { y, m, d };
}
const plural = (n: number, s: string, p: string) => `${n} ${n === 1 ? s : p}`;
/** Feriados nacionais (fixos + Carnaval, Sexta-feira Santa e Corpus Christi). */
function holidays(year: number): Set<string> {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const easter = new Date(year, Math.floor((h + l - 7 * m + 114) / 31) - 1, ((h + l - 7 * m + 114) % 31) + 1, 12);
  const rel = (n: number) => { const x = new Date(easter); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
  const fixed = ["01-01", "04-21", "05-01", "09-07", "10-12", "11-02", "11-15", "11-20", "12-25"].map((x) => `${year}-${x}`);
  return new Set([...fixed, rel(-48), rel(-47), rel(-2), rel(60)]);
}
const isBusiness = (d: Date, hol: boolean) => { const w = d.getDay(); return w !== 0 && w !== 6 && (!hol || !holidays(d.getFullYear()).has(d.toISOString().slice(0, 10))); };

export function AgeCalculator() {
  const [birth, setBirth] = useState("2000-01-01");
  const [ref, setRef] = useState(today());
  const r = useMemo(() => {
    const a = parseDate(birth), b = parseDate(ref);
    if (!a || !b || a > b) return null;
    const { y, m, d } = ymd(a, b);
    const days = Math.round((b.getTime() - a.getTime()) / 864e5);
    const next = new Date(b.getFullYear(), a.getMonth(), a.getDate(), 12);
    if (next.getTime() < b.getTime() - 1000) next.setFullYear(next.getFullYear() + 1);
    const toNext = Math.round((next.getTime() - b.getTime()) / 864e5);
    return { y, m, d, days, weeks: Math.floor(days / 7), months: y * 12 + m, hours: days * 24, toNext, weekday: a.toLocaleDateString("pt-BR", { weekday: "long" }) };
  }, [birth, ref]);
  return (
    <div className="space-y-5">
      <Section title="Datas">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Data de nascimento" htmlFor="ag-b"><TextInput id="ag-b" type="date" value={birth} onChange={setBirth} /></Field>
          <Field label="Idade em" htmlFor="ag-r"><TextInput id="ag-r" type="date" value={ref} onChange={setRef} /></Field>
        </div>
        {r ? <Result><strong>{plural(r.y, "ano", "anos")}</strong>, {plural(r.m, "mês", "meses")} e {plural(r.d, "dia", "dias")}</Result> : <p className="mt-3 text-sm text-danger">A data de nascimento deve ser anterior à data de referência.</p>}
      </Section>
      {r && <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Meses vividos" value={fmtNum(r.months)} /><Stat label="Semanas" value={fmtNum(r.weeks)} /><Stat label="Dias" value={fmtNum(r.days)} /><Stat label="Horas (aprox.)" value={fmtNum(r.hours)} />
        <Stat label="Próximo aniversário" value={r.toNext === 0 ? "Hoje! 🎉" : `em ${r.toNext} dias`} /><Stat label="Nasceu numa" value={r.weekday} />
      </div>}
    </div>
  );
}

export function DateCalculator() {
  const [mode, setMode] = useState("diff");
  const [a, setA] = useState(today()), [b, setB] = useState(today());
  const [n, setN] = useState("30"), [unit, setUnit] = useState("d"), [op, setOp] = useState("+");
  const [business, setBusiness] = useState(false), [hol, setHol] = useState(true);
  const diff = useMemo(() => {
    const x = parseDate(a), y = parseDate(b);
    if (!x || !y) return null;
    const [s, e] = x <= y ? [x, y] : [y, x];
    const days = Math.round((e.getTime() - s.getTime()) / 864e5);
    let bd = 0; const c = new Date(s); while (c < e) { c.setDate(c.getDate() + 1); if (isBusiness(c, hol)) bd++; }
    return { days, bd, ...ymd(s, e) };
  }, [a, b, hol]);
  const add = useMemo(() => {
    const x = parseDate(a); const k = Math.floor(parseNum(n));
    if (!x || !Number.isFinite(k)) return null;
    const sign = op === "+" ? 1 : -1; const d = new Date(x);
    if (unit === "d" && business) { let left = k; while (left > 0) { d.setDate(d.getDate() + sign); if (isBusiness(d, hol)) left--; } }
    else if (unit === "d") d.setDate(d.getDate() + sign * k);
    else if (unit === "w") d.setDate(d.getDate() + sign * k * 7);
    else if (unit === "m") d.setMonth(d.getMonth() + sign * k);
    else d.setFullYear(d.getFullYear() + sign * k);
    return d;
  }, [a, n, unit, op, business, hol]);
  return (
    <div className="space-y-5">
      <Section title="Calcular">
        <Segmented value={mode} onChange={setMode} options={[{ value: "diff", label: "Dias entre duas datas" }, { value: "add", label: "Somar ou subtrair de uma data" }]} />
        <div className="mt-4 flex flex-wrap items-end gap-4">
          <Field label={mode === "diff" ? "Data inicial" : "Data"} htmlFor="dc-a"><TextInput id="dc-a" type="date" value={a} onChange={setA} /></Field>
          {mode === "diff" ? <Field label="Data final" htmlFor="dc-b"><TextInput id="dc-b" type="date" value={b} onChange={setB} /></Field> : <>
            <Field label="Operação" htmlFor="dc-op"><Select id="dc-op" value={op} onChange={setOp} options={[{ value: "+", label: "Somar" }, { value: "-", label: "Subtrair" }]} /></Field>
            <Field label="Quantidade" htmlFor="dc-n"><TextInput id="dc-n" value={n} onChange={setN} filter="int" maxLength={6} /></Field>
            <Field label="Unidade" htmlFor="dc-u"><Select id="dc-u" value={unit} onChange={setUnit} options={[{ value: "d", label: "Dias" }, { value: "w", label: "Semanas" }, { value: "m", label: "Meses" }, { value: "y", label: "Anos" }]} /></Field>
            {unit === "d" && <Checkbox checked={business} onChange={setBusiness} label="Contar só dias úteis" info="Pula sábados e domingos (e os feriados nacionais, se a opção abaixo estiver marcada)." />}
          </>}
          <Checkbox checked={hol} onChange={setHol} label="Considerar feriados nacionais" />
        </div>
        {mode === "diff" && diff && <Result><strong>{plural(diff.days, "dia", "dias")}</strong> ({plural(diff.y, "ano", "anos")}, {plural(diff.m, "mês", "meses")} e {plural(diff.d, "dia", "dias")}) · <strong>{plural(diff.bd, "dia útil", "dias úteis")}</strong></Result>}
        {mode === "add" && add && <Result><strong>{add.toLocaleDateString("pt-BR")}</strong> — {fmtDate(add)}</Result>}
      </Section>
    </div>
  );
}

// ───────────── Horas ─────────────
const parseHM = (s: string): number | null => { const m = /^\s*(-?)(\d+)(?::(\d{1,2}))?(?::(\d{1,2}))?\s*$/.exec(s); if (!m) return null; const v = Number(m[2]) * 3600 + Number(m[3] ?? 0) * 60 + Number(m[4] ?? 0); return m[1] ? -v : v; };
const fmtHM = (sec: number, withSec: boolean) => { const neg = sec < 0; sec = Math.abs(Math.round(sec)); const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60; return `${neg ? "-" : ""}${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}${withSec ? `:${String(s).padStart(2, "0")}` : ""}`; };
export function HoursCalculator() {
  const [rows, setRows] = useState<{ op: string; v: string }[]>([{ op: "+", v: "08:30" }, { op: "+", v: "01:45" }, { op: "-", v: "00:30" }]);
  const [start, setStart] = useState("08:00"), [end, setEnd] = useState("17:30"), [pause, setPause] = useState("01:00");
  const total = rows.reduce((acc, r) => { const s = parseHM(r.v); return s === null ? acc : acc + (r.op === "+" ? s : -s); }, 0);
  const withSec = rows.some((r) => /:\d+:\d+/.test(r.v));
  const s = parseHM(start), e = parseHM(end), p = parseHM(pause) ?? 0;
  const worked = s !== null && e !== null ? ((e - s + 86400) % 86400) - p : null;
  return (
    <div className="space-y-5">
      <Section title="Somar e subtrair horas (HH:MM ou HH:MM:SS)">
        <ul className="space-y-2">
          {rows.map((r, i) => <li key={i} className="flex items-center gap-2">
            <div className="w-28"><Select value={r.op} onChange={(op) => setRows(rows.map((x, j) => j === i ? { ...x, op } : x))} options={[{ value: "+", label: "Somar" }, { value: "-", label: "Subtrair" }]} /></div>
            <div className="w-36"><TextInput value={r.v} onChange={(v) => setRows(rows.map((x, j) => j === i ? { ...x, v } : x))} mono placeholder="00:00" filter={timeChars} maxLength={9} /></div>
            {parseHM(r.v) === null && r.v && <span className="text-xs text-danger">inválido</span>}
            <Button variant="ghost" size="sm" onClick={() => setRows(rows.filter((_, j) => j !== i))} disabled={rows.length < 2}>Remover</Button>
          </li>)}
        </ul>
        <Button variant="secondary" size="sm" className="mt-3" onClick={() => setRows([...rows, { op: "+", v: "" }])}>+ Adicionar linha</Button>
        <Result>Total: <strong className="font-mono">{fmtHM(total, withSec)}</strong> <span className="text-sm text-muted">({fmtNum(total / 3600, 2)} horas decimais)</span></Result>
      </Section>
      <Section title="Horas trabalhadas no dia">
        <div className="flex flex-wrap gap-4">
          <Field label="Entrada" htmlFor="hc-s"><TextInput id="hc-s" type="time" value={start} onChange={setStart} /></Field>
          <Field label="Saída" htmlFor="hc-e"><TextInput id="hc-e" type="time" value={end} onChange={setEnd} /></Field>
          <Field label="Intervalo" htmlFor="hc-p" info="Tempo de pausa descontado do total, no formato HH:MM (ex.: 01:00 para uma hora de almoço). Use 00:00 se não houve pausa."><TextInput id="hc-p" value={pause} onChange={setPause} mono filter={timeChars} maxLength={8} /></Field>
        </div>
        {worked !== null && <Result>Trabalhou <strong className="font-mono">{fmtHM(worked, false)}</strong> {worked > 8 * 3600 && <span className="text-sm text-muted">· {fmtHM(worked - 8 * 3600, false)} além de 8 h</span>}</Result>}
      </Section>
    </div>
  );
}

// ───────────── IMC ─────────────
export function BmiCalculator() {
  const [w, setW] = useState(""), [h, setH] = useState("");
  const W = parseNum(w), Hm = (() => { const x = parseNum(h); return x > 3 ? x / 100 : x; })();
  const bmi = W / (Hm * Hm);
  const cls = !Number.isFinite(bmi) || bmi <= 0 ? null : bmi < 18.5 ? ["Abaixo do peso", "text-warning"] : bmi < 25 ? ["Peso normal", "text-brand"] : bmi < 30 ? ["Sobrepeso", "text-warning"] : bmi < 35 ? ["Obesidade grau I", "text-danger"] : bmi < 40 ? ["Obesidade grau II", "text-danger"] : ["Obesidade grau III", "text-danger"];
  return (
    <div className="space-y-5">
      <Section title="Seus dados">
        <div className="grid max-w-md gap-4 sm:grid-cols-2">{N("Peso (kg)", w, setW, "bmi-w", "70")}{N("Altura (m ou cm)", h, setH, "bmi-h", "1,75")}</div>
        {cls && <Result>IMC <strong>{fmtNum(bmi, 1)}</strong> · <strong className={cls[1]}>{cls[0]}</strong>
          <p className="mt-1 text-sm text-muted">Peso considerado normal para sua altura: {fmtNum(18.5 * Hm * Hm, 1)} a {fmtNum(24.9 * Hm * Hm, 1)} kg.</p></Result>}
      </Section>
      <Section title="Tabela (OMS, adultos)">
        <table className="w-full text-sm"><tbody>{[["Menos de 18,5", "Abaixo do peso"], ["18,5 a 24,9", "Peso normal"], ["25 a 29,9", "Sobrepeso"], ["30 a 34,9", "Obesidade grau I"], ["35 a 39,9", "Obesidade grau II"], ["40 ou mais", "Obesidade grau III"]].map(([a, b]) => <tr key={a} className={`border-b border-border ${cls?.[0] === b ? "font-semibold text-brand" : ""}`}><td className="py-1.5">{a}</td><td>{b}</td></tr>)}</tbody></table>
        <p className="mt-3 text-xs text-muted">O IMC é uma referência geral e não substitui avaliação médica. Não se aplica a crianças, gestantes e atletas.</p>
      </Section>
    </div>
  );
}

// ───────────── Juros ─────────────
export function InterestCalculator() {
  const [kind, setKind] = useState("comp");
  const [p, setP] = useState("1000"), [m, setM] = useState("100"), [r, setR] = useState("1"), [rp, setRp] = useState("m"), [t, setT] = useState("12"), [tp, setTp] = useState("m");
  const P = parseNum(p) || 0, M = parseNum(m) || 0;
  const rate = parseNum(r) / 100;
  const months = (parseNum(t) || 0) * (tp === "y" ? 12 : 1);
  const rm = rp === "y" ? (kind === "comp" ? (1 + rate) ** (1 / 12) - 1 : rate / 12) : rate;
  const table: { n: number; juros: number; total: number; investido: number }[] = [];
  let total = P, invested = P;
  for (let n = 1; n <= Math.min(months, 600); n++) {
    const j = kind === "comp" ? total * rm : P * rm;
    total += j + (kind === "comp" ? M : 0); invested += kind === "comp" ? M : 0;
    table.push({ n, juros: j, total, investido: invested });
  }
  const last = table[table.length - 1];
  return (
    <div className="space-y-5">
      <Section title="Simulação">
        <Segmented value={kind} onChange={setKind} options={[{ value: "comp", label: "Juros compostos" }, { value: "simp", label: "Juros simples" }]} />
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          {N("Valor inicial (R$)", p, setP, "ji-p", "", { info: "Quanto você aplica (ou pega emprestado) no começo." })}
          {kind === "comp" && N("Aporte mensal (R$)", m, setM, "ji-m", "", { info: "Valor que você acrescenta todo mês, no fim de cada mês. Deixe 0 se não houver." })}
          <div className="flex items-end gap-2">{N("Taxa de juros (%)", r, setR, "ji-r", "", { info: "Percentual de juros por período (ex.: 1 para 1% ao mês). Escolha ao lado se a taxa é ao mês ou ao ano; a conversão entre as duas é feita sozinha." })}<Select value={rp} onChange={setRp} options={[{ value: "m", label: "ao mês" }, { value: "y", label: "ao ano" }]} /></div>
          <div className="flex items-end gap-2">{N("Período", t, setT, "ji-t", "", { info: "Por quanto tempo o dinheiro fica aplicado. Escolha ao lado se é em meses ou anos." })}<Select value={tp} onChange={setTp} options={[{ value: "m", label: "meses" }, { value: "y", label: "anos" }]} /></div>
        </div>
        {last && <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3"><Stat label="Valor final" value={fmtBRL(last.total)} /><Stat label="Total investido" value={fmtBRL(last.investido)} /><Stat label="Total em juros" value={fmtBRL(last.total - last.investido)} /></div>}
      </Section>
      {table.length > 0 && (
        <Section title="Mês a mês">
          <div className="max-h-96 overflow-auto"><table className="w-full text-sm tabular-nums"><thead className="sticky top-0 bg-surface"><tr className="border-b border-border text-left"><th className="py-1.5">Mês</th><th>Juros no mês</th><th>Total investido</th><th>Saldo</th></tr></thead>
            <tbody>{table.map((x) => <tr key={x.n} className="border-b border-border/50"><td className="py-1">{x.n}</td><td>{fmtBRL(x.juros)}</td><td>{fmtBRL(x.investido)}</td><td>{fmtBRL(x.total)}</td></tr>)}</tbody></table></div>
        </Section>
      )}
    </div>
  );
}

// ───────────── Unidades ─────────────
type UnitDef = Record<string, [string, number]>;
const UNITS: Record<string, { label: string; units: UnitDef }> = {
  len: { label: "Comprimento", units: { km: ["Quilômetro", 1000], m: ["Metro", 1], cm: ["Centímetro", 0.01], mm: ["Milímetro", 0.001], mi: ["Milha", 1609.344], yd: ["Jarda", 0.9144], ft: ["Pé", 0.3048], in: ["Polegada", 0.0254], nmi: ["Milha náutica", 1852] } },
  mass: { label: "Massa", units: { t: ["Tonelada", 1000], kg: ["Quilograma", 1], g: ["Grama", 0.001], mg: ["Miligrama", 1e-6], lb: ["Libra", 0.45359237], oz: ["Onça", 0.028349523125], arroba: ["Arroba", 15] } },
  temp: { label: "Temperatura", units: { c: ["Celsius (°C)", 0], f: ["Fahrenheit (°F)", 0], k: ["Kelvin (K)", 0] } },
  area: { label: "Área", units: { km2: ["Quilômetro²", 1e6], ha: ["Hectare", 1e4], alq: ["Alqueire paulista", 24200], m2: ["Metro²", 1], cm2: ["Centímetro²", 1e-4], acre: ["Acre", 4046.8564224], ft2: ["Pé²", 0.09290304] } },
  vol: { label: "Volume", units: { m3: ["Metro³", 1000], l: ["Litro", 1], ml: ["Mililitro", 0.001], gal: ["Galão (EUA)", 3.785411784], cup: ["Xícara (240 ml)", 0.24], tbsp: ["Colher de sopa (15 ml)", 0.015], floz: ["Onça líquida (EUA)", 0.0295735] } },
  speed: { label: "Velocidade", units: { kmh: ["km/h", 1 / 3.6], ms: ["m/s", 1], mph: ["mph", 0.44704], kn: ["Nó", 0.514444] } },
  time: { label: "Tempo", units: { s: ["Segundo", 1], min: ["Minuto", 60], h: ["Hora", 3600], d: ["Dia", 86400], wk: ["Semana", 604800], mo: ["Mês (30 dias)", 2592000], y: ["Ano (365 dias)", 31536000] } },
  data: { label: "Dados digitais", units: { b: ["Byte", 1], kb: ["Kilobyte (KB)", 1e3], mb: ["Megabyte (MB)", 1e6], gb: ["Gigabyte (GB)", 1e9], tb: ["Terabyte (TB)", 1e12], kib: ["Kibibyte (KiB)", 1024], mib: ["Mebibyte (MiB)", 1024 ** 2], gib: ["Gibibyte (GiB)", 1024 ** 3], bit: ["Bit", 0.125] } },
  energy: { label: "Energia", units: { j: ["Joule", 1], kj: ["Quilojoule", 1000], cal: ["Caloria", 4.184], kcal: ["Quilocaloria", 4184], wh: ["Watt-hora", 3600], kwh: ["Quilowatt-hora", 3.6e6] } },
};
const toC = (v: number, u: string) => (u === "c" ? v : u === "f" ? ((v - 32) * 5) / 9 : v - 273.15);
const fromC = (v: number, u: string) => (u === "c" ? v : u === "f" ? (v * 9) / 5 + 32 : v + 273.15);
export function UnitConverter() {
  const [cat, setCat] = useState("len");
  const [v, setV] = useState("1");
  const [from, setFrom] = useState("km");
  const units = UNITS[cat].units;
  const x = parseNum(v);
  const conv = (to: string) => cat === "temp" ? fromC(toC(x, from), to) : (x * units[from][1]) / units[to][1];
  return (
    <div className="space-y-5">
      <Section title="Converter">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Grandeza" htmlFor="uc-c"><Select id="uc-c" value={cat} onChange={(c) => { setCat(c); setFrom(Object.keys(UNITS[c].units)[0]); }} options={Object.entries(UNITS).map(([k, u]) => ({ value: k, label: u.label }))} /></Field>
          {N("Valor", v, setV, "uc-v", "", { signed: true })}
          <Field label="De" htmlFor="uc-f"><Select id="uc-f" value={from in units ? from : Object.keys(units)[0]} onChange={setFrom} options={Object.entries(units).map(([k, u]) => ({ value: k, label: u[0] }))} /></Field>
        </div>
      </Section>
      {Number.isFinite(x) && from in units && (
        <Section title="Resultado">
          <ul className="divide-y divide-border">{Object.entries(units).filter(([k]) => k !== from).map(([k, u]) => { const r = conv(k); const s = Math.abs(r) >= 1e-4 && Math.abs(r) < 1e12 ? fmtNum(r, 6) : r.toExponential(4); return <li key={k} className="flex items-center justify-between gap-3 py-2"><span className="text-muted">{u[0]}</span><span className="font-mono" data-testid={`unit-${k}`}>{s}</span></li>; })}</ul>
        </Section>
      )}
    </div>
  );
}

// ───────────── CEP ─────────────
interface Cep { cep: string; logradouro: string; complemento: string; bairro: string; localidade: string; uf: string; estado?: string; ddd: string; ibge: string; erro?: boolean }
export function CepLookup() {
  const [mode, setMode] = useState("cep");
  const [cep, setCep] = useState("");
  const [uf, setUf] = useState("SP"), [city, setCity] = useState(""), [street, setStreet] = useState("");
  const [res, setRes] = useState<Cep[] | null>(null);
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const search = async () => {
    setErr(""); setRes(null);
    let url: string;
    if (mode === "cep") { const d = cep.replace(/\D/g, ""); if (d.length !== 8) { setErr("O CEP tem 8 dígitos."); return; } url = `https://viacep.com.br/ws/${d}/json/`; }
    else { if (city.trim().length < 3 || street.trim().length < 3) { setErr("Digite pelo menos 3 letras da cidade e da rua."); return; } url = `https://viacep.com.br/ws/${uf}/${encodeURIComponent(city.trim())}/${encodeURIComponent(street.trim())}/json/`; }
    setBusy(true);
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(String(r.status));
      const j = await r.json();
      const list = (Array.isArray(j) ? j : [j]) as Cep[];
      if (!list.length || list[0].erro) setErr("Nenhum endereço encontrado."); else setRes(list.slice(0, 50));
    } catch { setErr("Não foi possível consultar agora. Verifique sua conexão (esta ferramenta usa o serviço público ViaCEP)."); }
    finally { setBusy(false); }
  };
  return (
    <div className="space-y-5">
      <Section title="Buscar">
        <Segmented value={mode} onChange={(v) => { setMode(v); setRes(null); setErr(""); }} options={[{ value: "cep", label: "Pelo CEP" }, { value: "addr", label: "Pelo endereço" }]} />
        <form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); void search(); }}>
          {mode === "cep" ? <Field label="CEP" htmlFor="cep-c"><TextInput id="cep-c" value={cep} onChange={setCep} placeholder="01310-100" inputMode="numeric" filter={(x) => x.replace(/[^\d-]/g, "")} maxLength={9} /></Field> : <>
            <Field label="UF" htmlFor="cep-uf"><Select id="cep-uf" value={uf} onChange={setUf} options={["AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG", "PA", "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO"].map((x) => ({ value: x, label: x }))} /></Field>
            <Field label="Cidade" htmlFor="cep-ci"><TextInput id="cep-ci" value={city} onChange={setCity} /></Field>
            <Field label="Rua" htmlFor="cep-r"><TextInput id="cep-r" value={street} onChange={setStreet} /></Field>
          </>}
          <Button type="submit" disabled={busy}><Search size={16} /> {busy ? "Buscando…" : "Buscar"}</Button>
        </form>
        {err && <p role="alert" className="mt-3 text-sm text-danger">{err}</p>}
      </Section>
      {res && res.map((c) => {
        const txt = [c.logradouro, c.complemento, c.bairro, `${c.localidade} - ${c.uf}`, `CEP ${c.cep}`].filter(Boolean).join(", ");
        return (
          <Section key={c.cep + c.logradouro} title={`CEP ${c.cep}`} actions={<CopyButton text={txt} label="Copiar endereço" />}>
            <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-1 text-sm">
              {[["Logradouro", c.logradouro], ["Complemento", c.complemento], ["Bairro", c.bairro], ["Cidade", c.localidade], ["Estado", c.estado ? `${c.estado} (${c.uf})` : c.uf], ["DDD", c.ddd], ["Código IBGE", c.ibge]].filter(([, v]) => v).map(([k, v]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd>{v}</dd></div>)}
            </dl>
          </Section>
        );
      })}
    </div>
  );
}

// ───────────── Moedas ─────────────
const CUR = [["BRL", "Real"], ["USD", "Dólar americano"], ["EUR", "Euro"], ["GBP", "Libra esterlina"], ["ARS", "Peso argentino"], ["CAD", "Dólar canadense"], ["AUD", "Dólar australiano"], ["JPY", "Iene japonês"], ["CHF", "Franco suíço"], ["CNY", "Yuan chinês"], ["CLP", "Peso chileno"], ["MXN", "Peso mexicano"], ["UYU", "Peso uruguaio"], ["PYG", "Guarani paraguaio"], ["BTC", "Bitcoin"], ["ETH", "Ethereum"]];
export function CurrencyConverter() {
  const [v, setV] = useState("100"), [from, setFrom] = useState("USD"), [to, setTo] = useState("BRL");
  const [rate, setRate] = useState<{ bid: number; at: string } | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    if (from === to) { setRate({ bid: 1, at: "" }); return; }
    let alive = true; setErr(""); setRate(null);
    const fetchPair = async (a: string, b: string) => { const r = await fetch(`https://economia.awesomeapi.com.br/json/last/${a}-${b}`); if (!r.ok) throw new Error(); const j = await r.json(); const x = j[`${a}${b}`]; if (!x) throw new Error(); return { bid: Number(x.bid), at: x.create_date as string }; };
    (async () => {
      try { return await fetchPair(from, to); } catch { /* par inexistente: passa pelo real */ }
      const a = from === "BRL" ? { bid: 1, at: "" } : await fetchPair(from, "BRL");
      const b = to === "BRL" ? { bid: 1, at: "" } : await fetchPair(to, "BRL");
      return { bid: a.bid / b.bid, at: a.at || b.at };
    })().then((r) => alive && setRate(r)).catch(() => alive && setErr("Não foi possível obter a cotação agora (serviço AwesomeAPI). Tente de novo em instantes."));
    return () => { alive = false; };
  }, [from, to]);
  const x = parseNum(v);
  const opts = CUR.map(([c, n]) => ({ value: c, label: `${c} — ${n}` }));
  return (
    <div className="space-y-5">
      <Section title="Converter">
        <div className="grid gap-4 sm:grid-cols-[1fr_1fr_auto_1fr] sm:items-end">
          {N("Valor", v, setV, "cur-v")}
          <Field label="De" htmlFor="cur-f"><Select id="cur-f" value={from} onChange={setFrom} options={opts} /></Field>
          <Button variant="ghost" onClick={() => { setFrom(to); setTo(from); }} aria-label="Inverter">⇄</Button>
          <Field label="Para" htmlFor="cur-t"><Select id="cur-t" value={to} onChange={setTo} options={opts} /></Field>
        </div>
        {err && <p role="alert" className="mt-3 text-sm text-danger">{err}</p>}
        {rate && Number.isFinite(x) && <Result>
          <strong>{x.toLocaleString("pt-BR", { maximumFractionDigits: 8 })} {from}</strong> = <strong className="text-brand">{(x * rate.bid).toLocaleString("pt-BR", { maximumFractionDigits: to === "BTC" || to === "ETH" ? 8 : 2 })} {to}</strong>
          <p className="mt-1 text-sm text-muted">1 {from} = {rate.bid.toLocaleString("pt-BR", { maximumFractionDigits: 6 })} {to}{rate.at && ` · cotação comercial de ${new Date(rate.at.replace(" ", "T")).toLocaleString("pt-BR")}`}</p>
        </Result>}
        <p className="mt-3 text-xs text-muted">Cotações de referência (compra comercial) da AwesomeAPI. Bancos e casas de câmbio cobram taxas e spread.</p>
      </Section>
    </div>
  );
}

// ───────────── Cronômetro e temporizador ─────────────
const fmtClock = (ms: number, cs = true) => { const t = Math.max(0, ms); const h = Math.floor(t / 3.6e6), m = Math.floor((t % 3.6e6) / 6e4), s = Math.floor((t % 6e4) / 1000), c = Math.floor((t % 1000) / 10); return `${h ? `${String(h).padStart(2, "0")}:` : ""}${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}${cs ? `,${String(c).padStart(2, "0")}` : ""}`; };
function beep() { try { const c = new AudioContext(); [0, 0.35, 0.7].forEach((t) => { const o = c.createOscillator(); const g = c.createGain(); o.frequency.value = 880; o.connect(g).connect(c.destination); g.gain.setValueAtTime(0.3, c.currentTime + t); g.gain.setValueAtTime(0, c.currentTime + t + 0.2); o.start(c.currentTime + t); o.stop(c.currentTime + t + 0.25); }); setTimeout(() => c.close(), 1500); } catch { /* sem áudio */ } }
export function StopwatchTimer() {
  const [mode, setMode] = useState("sw");
  const [now, setNow] = useState(0);
  const [base, setBase] = useState(0); // ms acumulados
  const [since, setSince] = useState<number | null>(null);
  const [laps, setLaps] = useState<number[]>([]);
  const [dur, setDur] = useState({ h: "0", m: "5", s: "0" });
  const [done, setDone] = useState(false);
  const raf = useRef(0);
  useEffect(() => { if (since === null) return; const tick = () => { setNow(performance.now()); raf.current = requestAnimationFrame(tick); }; tick(); return () => cancelAnimationFrame(raf.current); }, [since]);
  const elapsed = base + (since !== null ? now - since : 0);
  const total = (Number(dur.h) * 3600 + Number(dur.m) * 60 + Number(dur.s)) * 1000;
  const left = total - elapsed;
  useEffect(() => { if (mode === "tm" && since !== null && left <= 0) { setBase(total); setSince(null); setDone(true); beep(); } }, [left, mode, since, total]);
  const start = () => { setDone(false); const t = performance.now(); setNow(t); setSince(t); };
  const pause = () => { setBase(elapsed); setSince(null); };
  const reset = () => { setBase(0); setSince(null); setLaps([]); setDone(false); };
  return (
    <div className="space-y-5">
      <Section>
        <Segmented value={mode} onChange={(v) => { reset(); setMode(v); }} options={[{ value: "sw", label: "Cronômetro" }, { value: "tm", label: "Temporizador" }]} />
        {mode === "tm" && since === null && base === 0 && (
          <div className="mt-4 flex gap-3">{(["h", "m", "s"] as const).map((k) => <Field key={k} label={{ h: "Horas", m: "Minutos", s: "Segundos" }[k]} htmlFor={`tm-${k}`}><TextInput id={`tm-${k}`} value={dur[k]} onChange={(v) => setDur({ ...dur, [k]: v === "" ? "" : String(Math.min(k === "h" ? 99 : 59, Number(v))) })} filter="int" maxLength={2} /></Field>)}</div>
        )}
        <p className={`my-8 text-center font-mono text-6xl font-bold tabular-nums sm:text-8xl ${done ? "animate-pulse text-danger" : ""}`} data-testid="clock">{fmtClock(mode === "tm" ? left : elapsed, mode === "sw")}</p>
        {done && <p className="mb-4 text-center text-lg font-semibold text-danger">Tempo esgotado!</p>}
        <div className="flex flex-wrap justify-center gap-3">
          {since === null ? <Button size="lg" onClick={start} disabled={mode === "tm" && (total <= 0 || left <= 0)}><Play size={18} /> {base ? "Continuar" : "Iniciar"}</Button> : <Button size="lg" variant="secondary" onClick={pause}><Pause size={18} /> Pausar</Button>}
          {mode === "sw" && since !== null && <Button size="lg" variant="secondary" onClick={() => setLaps([elapsed, ...laps])}><Flag size={18} /> Volta</Button>}
          <Button size="lg" variant="ghost" onClick={reset}><RotateCcw size={18} /> Zerar</Button>
        </div>
      </Section>
      {laps.length > 0 && <Section title="Voltas"><ol className="divide-y divide-border font-mono text-sm">{laps.map((l, i) => <li key={i} className="flex justify-between py-1.5"><span>Volta {laps.length - i}</span><span className="text-muted">+{fmtClock(l - (laps[i + 1] ?? 0))}</span><span>{fmtClock(l)}</span></li>)}</ol></Section>}
    </div>
  );
}

// ───────────── Bloco de notas ─────────────
export function Notepad() {
  const [t, setT] = useStored("notepad", "");
  const words = (t.match(/\S+/g) ?? []).length;
  return (
    <div className="space-y-3">
      <Section title="Suas anotações" actions={<div className="flex flex-wrap gap-2"><CopyButton text={t} /><DownloadText text={t} name="anotacoes.txt" /><Button variant="ghost" size="sm" disabled={!t} onClick={() => { if (confirm("Apagar todo o texto?")) setT(""); }}>Apagar</Button></div>}>
        <TextArea value={t} onChange={setT} rows={20} placeholder="Escreva aqui. O texto fica salvo automaticamente neste navegador." testId="notepad" />
        <p className="mt-2 text-xs text-muted">{[...t].length} caracteres · {words} palavras · salvo automaticamente neste navegador (não é enviado para nenhum servidor).</p>
      </Section>
    </div>
  );
}
