"use client";
import { useMemo, useState } from "react";
import { Section } from "@/components/ui/Card";
import { Checkbox, Field, NumberInput, Segmented, Select } from "@/components/ui/Fields";
import { Button } from "@/components/ui/Button";
import { CopyButton, InputBox, OutputBox, Stat, TextInput, pick, randInt, shuffle } from "./ui";

const stripAccents = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").normalize("NFC");
const lines = (s: string) => s.replace(/\r\n?/g, "\n").split("\n");

// ───────────── Contador de caracteres ─────────────
export function CharCounter() {
  const [t, setT] = useState("");
  const s = useMemo(() => {
    const words = t.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? [];
    const freq = new Map<string, number>();
    for (const w of words) { const k = w.toLocaleLowerCase("pt-BR"); if (k.length > 2) freq.set(k, (freq.get(k) ?? 0) + 1); }
    return {
      chars: [...t].length,
      noSpace: [...t.replace(/\s/g, "")].length,
      words: words.length,
      lines: t ? lines(t).length : 0,
      paras: t.split(/\n\s*\n/).filter((p) => p.trim()).length,
      sentences: (t.match(/[^.!?…]+[.!?…]+/g) ?? []).length || (t.trim() ? 1 : 0),
      letters: (t.match(/\p{L}/gu) ?? []).length,
      digits: (t.match(/\p{N}/gu) ?? []).length,
      read: Math.ceil(words.length / 200),
      top: [...freq].sort((a, b) => b[1] - a[1]).slice(0, 10),
    };
  }, [t]);
  return (
    <div className="space-y-5">
      <InputBox value={t} onChange={setT} rows={10} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Caracteres" value={s.chars} /><Stat label="Sem espaços" value={s.noSpace} /><Stat label="Palavras" value={s.words} /><Stat label="Linhas" value={s.lines} />
        <Stat label="Parágrafos" value={s.paras} /><Stat label="Frases" value={s.sentences} /><Stat label="Letras" value={s.letters} /><Stat label="Tempo de leitura" value={`${s.read} min`} />
      </div>
      {s.top.length > 0 && (
        <Section title="Palavras mais usadas">
          <ul className="flex flex-wrap gap-2 text-sm">{s.top.map(([w, n]) => <li key={w} className="rounded-full border border-border px-3 py-1">{w} <span className="text-muted">×{n}</span></li>)}</ul>
        </Section>
      )}
    </div>
  );
}

// ───────────── Localizar e substituir ─────────────
export function FindReplace() {
  const [t, setT] = useState("");
  const [find, setFind] = useState("");
  const [rep, setRep] = useState("");
  const [cs, setCs] = useState(false);
  const [whole, setWhole] = useState(false);
  const [regex, setRegex] = useState(false);
  const { out, count, error } = useMemo(() => {
    if (!find) return { out: t, count: 0, error: "" };
    try {
      let src = regex ? find : find.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (whole) src = `(?<![\\p{L}\\p{N}_])(?:${src})(?![\\p{L}\\p{N}_])`;
      const re = new RegExp(src, `g${cs ? "" : "i"}u`);
      const count = (t.match(re) ?? []).length;
      return { out: t.replace(re, regex ? rep.replace(/\\n/g, "\n").replace(/\\t/g, "\t") : rep.replace(/\$/g, "$$$$")), count, error: "" };
    } catch (e) { return { out: t, count: 0, error: `Expressão regular inválida: ${(e as Error).message}` }; }
  }, [t, find, rep, cs, whole, regex]);
  return (
    <div className="space-y-5">
      <InputBox value={t} onChange={setT} />
      <Section title="Localizar e substituir">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Localizar" htmlFor="fr-f"><TextInput id="fr-f" value={find} onChange={setFind} placeholder="texto a procurar" /></Field>
          <Field label="Substituir por" htmlFor="fr-r"><TextInput id="fr-r" value={rep} onChange={setRep} placeholder="(vazio apaga)" /></Field>
        </div>
        <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
          <Checkbox checked={cs} onChange={setCs} label="Diferenciar maiúsculas" />
          <Checkbox checked={whole} onChange={setWhole} label="Palavra inteira" info="Só encontra a palavra sozinha, não dentro de outras. Com esta opção, “mar” não encontra “marca” nem “amar”." />
          <Checkbox checked={regex} onChange={setRegex} label="Expressão regular" info="Modo avançado: o campo Localizar vira um padrão (regex). Ex.: \d+ encontra qualquer número, ^ marca o início da linha e $ o fim. Em Substituir, $1 repete o primeiro grupo entre parênteses, \n insere uma quebra de linha e \t uma tabulação." />
        </div>
        <p className="mt-3 text-sm" data-testid="count">{error ? <span className="text-danger">{error}</span> : find ? `${count} ocorrência${count === 1 ? "" : "s"} encontrada${count === 1 ? "" : "s"}.` : "Digite o que procurar."}</p>
      </Section>
      <OutputBox value={out} />
    </div>
  );
}

// ───────────── Maiúsculas e minúsculas ─────────────
const smallWords = new Set(["a", "o", "as", "os", "e", "de", "da", "do", "das", "dos", "em", "no", "na", "nos", "nas", "por", "para", "com", "um", "uma", "ou", "à", "ao", "aos", "às"]);
export function CaseConverter() {
  const [t, setT] = useState("");
  const [mode, setMode] = useState("upper");
  const out = useMemo(() => {
    const L = (s: string) => s.toLocaleLowerCase("pt-BR"), U = (s: string) => s.toLocaleUpperCase("pt-BR");
    switch (mode) {
      case "upper": return U(t);
      case "lower": return L(t);
      case "title": return L(t).replace(/[\p{L}\p{N}][\p{L}\p{N}'’]*/gu, (w, i) => (i > 0 && smallWords.has(w) ? w : U(w[0]) + w.slice(1)));
      case "words": return L(t).replace(/(^|[^\p{L}\p{N}'’])(\p{L})/gu, (_, a, b) => a + U(b));
      case "sentence": return L(t).replace(/(^\s*|[.!?…]\s+|\n\s*)(\p{L})/gu, (_, a, b) => a + U(b));
      case "invert": return [...t].map((c) => (c === U(c) ? L(c) : U(c))).join("");
      case "alt": { let k = 0; return [...t].map((c) => /\p{L}/u.test(c) ? (k++ % 2 ? U(c) : L(c)) : c).join(""); }
    }
    return t;
  }, [t, mode]);
  return (
    <div className="space-y-5">
      <InputBox value={t} onChange={setT} />
      <Section title="Converter para">
        <Segmented value={mode} onChange={setMode} options={[
          { value: "upper", label: "MAIÚSCULAS" }, { value: "lower", label: "minúsculas" }, { value: "sentence", label: "Primeira da frase" },
          { value: "title", label: "Título" }, { value: "words", label: "Cada Palavra" }, { value: "invert", label: "iNVERTER cAIXA" }, { value: "alt", label: "aLtErNaDo" },
        ]} />
      </Section>
      <OutputBox value={out} />
    </div>
  );
}

// ───────────── Texto invertido ─────────────
export function ReverseText() {
  const [t, setT] = useState("");
  const [mode, setMode] = useState("chars");
  const seg = typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter("pt-BR", { granularity: "grapheme" }) : null;
  const rev = (s: string) => (seg ? Array.from(seg.segment(s), (x) => x.segment) : [...s]).reverse().join("");
  const out = mode === "chars" ? rev(t) : mode === "words" ? lines(t).map((l) => l.split(/(\s+)/).reverse().join("")).join("\n") : mode === "lines" ? lines(t).reverse().join("\n") : lines(t).map((l) => l.split(/(\s+)/).map(rev).join("")).join("\n");
  return (
    <div className="space-y-5">
      <InputBox value={t} onChange={setT} />
      <Section title="Inverter">
        <Segmented value={mode} onChange={setMode} options={[{ value: "chars", label: "Todo o texto" }, { value: "words", label: "Ordem das palavras" }, { value: "each", label: "Letras de cada palavra" }, { value: "lines", label: "Ordem das linhas" }]} />
      </Section>
      <OutputBox value={out} />
    </div>
  );
}

// ───────────── De cabeça para baixo ─────────────
const flipMap: Record<string, string> = Object.fromEntries([..."abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.,!?'\"()[]{}<>_&;"].map((c, i) => [c, [..."ɐqɔpǝɟƃɥᴉɾʞlɯuodbɹsʇnʌʍxʎz∀ꓭƆꓷƎℲ⅁HIſꓘ⅂WNOԀꝹꓤS⊥∩ΛMX⅄Z0ƖᄅƐㄣϛ9ㄥ86˙'¡¿,„)(][}{><‾⅋؛"][i]]));
export function UpsideDown() {
  const [t, setT] = useState("");
  const [mirror, setMirror] = useState(false);
  const out = useMemo(() => {
    const flip = [...stripAccents(t)].map((c) => flipMap[c] ?? c);
    return mirror ? lines(t).map((l) => [...l].reverse().join("")).join("\n") : flip.reverse().join("");
  }, [t, mirror]);
  return (
    <div className="space-y-5">
      <InputBox value={t} onChange={setT} rows={5} />
      <Section title="Modo"><Segmented value={mirror ? "m" : "f"} onChange={(v) => setMirror(v === "m")} options={[{ value: "f", label: "De cabeça para baixo" }, { value: "m", label: "Espelhado (de trás para frente)" }]} /></Section>
      <OutputBox value={out} rows={5} />
    </div>
  );
}

// ───────────── Letras diferentes ─────────────
function mathAlpha(upper: number, lower: number, digit?: number, exceptions: Record<string, string> = {}) {
  return (s: string) => [...stripAccents(s)].map((c) => {
    if (exceptions[c]) return exceptions[c];
    const k = c.charCodeAt(0);
    if (k >= 65 && k <= 90) return String.fromCodePoint(upper + k - 65);
    if (k >= 97 && k <= 122) return String.fromCodePoint(lower + k - 97);
    if (digit !== undefined && k >= 48 && k <= 57) return String.fromCodePoint(digit + k - 48);
    return c;
  }).join("");
}
const mapChars = (from: string, to: string[]) => (s: string) => [...stripAccents(s)].map((c) => { const i = from.indexOf(c); return i >= 0 ? to[i] : c; }).join("");
const AZ = "abcdefghijklmnopqrstuvwxyz";
const fancy: { name: string; fn: (s: string) => string }[] = [
  { name: "Negrito", fn: mathAlpha(0x1d400, 0x1d41a, 0x1d7ce) },
  { name: "Itálico", fn: mathAlpha(0x1d434, 0x1d44e, undefined, { h: "ℎ" }) },
  { name: "Negrito itálico", fn: mathAlpha(0x1d468, 0x1d482) },
  { name: "Sem serifa negrito", fn: mathAlpha(0x1d5d4, 0x1d5ee, 0x1d7ec) },
  { name: "Sem serifa itálico", fn: mathAlpha(0x1d608, 0x1d622) },
  { name: "Cursiva", fn: mathAlpha(0x1d4d0, 0x1d4ea) },
  { name: "Gótica", fn: mathAlpha(0x1d56c, 0x1d586) },
  { name: "Contorno", fn: mathAlpha(0x1d538, 0x1d552, 0x1d7d8, { C: "ℂ", H: "ℍ", N: "ℕ", P: "ℙ", Q: "ℚ", R: "ℝ", Z: "ℤ" }) },
  { name: "Máquina de escrever", fn: mathAlpha(0x1d670, 0x1d68a, 0x1d7f6) },
  { name: "Largo", fn: (s) => [...s].map((c) => { const k = c.charCodeAt(0); return k >= 33 && k <= 126 ? String.fromCharCode(k + 0xfee0) : c === " " ? "\u3000" : c; }).join("") },
  { name: "Círculos", fn: (s) => [...stripAccents(s)].map((c) => { const k = c.charCodeAt(0); if (k >= 65 && k <= 90) return String.fromCodePoint(0x24b6 + k - 65); if (k >= 97 && k <= 122) return String.fromCodePoint(0x24d0 + k - 97); if (k >= 49 && k <= 57) return String.fromCodePoint(0x2460 + k - 49); if (c === "0") return "⓪"; return c; }).join("") },
  { name: "Círculos escuros", fn: (s) => [...stripAccents(s)].map((c) => { const k = c.toUpperCase().charCodeAt(0); return k >= 65 && k <= 90 ? String.fromCodePoint(0x1f150 + k - 65) : c; }).join("") },
  { name: "Quadrados", fn: (s) => [...stripAccents(s)].map((c) => { const k = c.toUpperCase().charCodeAt(0); return k >= 65 && k <= 90 ? String.fromCodePoint(0x1f130 + k - 65) : c; }).join("") },
  { name: "Quadrados escuros", fn: (s) => [...stripAccents(s)].map((c) => { const k = c.toUpperCase().charCodeAt(0); return k >= 65 && k <= 90 ? String.fromCodePoint(0x1f170 + k - 65) : c; }).join("") },
  { name: "Versalete", fn: mapChars(AZ, [..."ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡxʏᴢ"]) },
  { name: "Sobrescrito", fn: mapChars(AZ + "0123456789", [..."ᵃᵇᶜᵈᵉᶠᵍʰⁱʲᵏˡᵐⁿᵒᵖqʳˢᵗᵘᵛʷˣʸᶻ⁰¹²³⁴⁵⁶⁷⁸⁹"]) },
  { name: "Riscado", fn: (s) => [...s].map((c) => (c === " " ? c : c + "\u0336")).join("") },
  { name: "Sublinhado", fn: (s) => [...s].map((c) => c + "\u0332").join("") },
  { name: "Bolhas", fn: (s) => [...s].map((c) => (c === " " ? c : c + "\u0325\u0366")).join("") },
  { name: "Entre colchetes", fn: (s) => [...s].map((c) => (c === " " ? c : `[${c}]`)).join("") },
  { name: "Zalgo", fn: (s) => [...s].map((c) => c === " " ? c : c + Array.from({ length: 4 }, () => String.fromCharCode(0x300 + randInt(0x70))).join("")).join("") },
];
export function FancyText() {
  const [t, setT] = useState("MediaTools");
  return (
    <div className="space-y-5">
      <InputBox value={t} onChange={setT} rows={3} />
      <Section title="Estilos (copie e cole no Instagram, WhatsApp, Discord…)">
        <ul className="divide-y divide-border">
          {fancy.map((f) => { const v = f.fn(t); return (
            <li key={f.name} className="flex items-center gap-3 py-2.5">
              <span className="w-36 shrink-0 text-xs text-muted">{f.name}</span>
              <span className="min-w-0 flex-1 break-all text-lg">{v}</span>
              <CopyButton text={v} />
            </li>
          ); })}
        </ul>
      </Section>
    </div>
  );
}

// ───────────── Remover acentos ─────────────
export function RemoveAccents() {
  const [t, setT] = useState("");
  const [special, setSpecial] = useState(false);
  const out = useMemo(() => { let s = stripAccents(t).replace(/[ºª]/g, (m) => (m === "º" ? "o" : "a")); if (special) s = s.replace(/[^\w\s.,;:!?()\-'"/]/g, ""); return s; }, [t, special]);
  return (
    <div className="space-y-5">
      <InputBox value={t} onChange={setT} />
      <Section><Checkbox checked={special} onChange={setSpecial} label="Remover também caracteres especiais (símbolos, emojis)" /></Section>
      <OutputBox value={out} />
    </div>
  );
}

// ───────────── Linhas duplicadas ─────────────
export function RemoveDuplicateLines() {
  const [t, setT] = useState("");
  const [cs, setCs] = useState(true);
  const [trim, setTrim] = useState(true);
  const [empty, setEmpty] = useState(true);
  const { out, removed } = useMemo(() => {
    const seen = new Set<string>(); const res: string[] = []; let removed = 0;
    for (const raw of lines(t)) {
      const l = trim ? raw.trim() : raw;
      if (empty && !l) { removed++; continue; }
      const k = cs ? l : l.toLocaleLowerCase("pt-BR");
      if (seen.has(k) && l) { removed++; continue; }
      seen.add(k); res.push(l);
    }
    return { out: t ? res.join("\n") : "", removed };
  }, [t, cs, trim, empty]);
  return (
    <div className="space-y-5">
      <InputBox value={t} onChange={setT} placeholder="Uma entrada por linha…" />
      <Section>
        <div className="flex flex-wrap gap-x-5 gap-y-2"><Checkbox checked={cs} onChange={setCs} label="Diferenciar maiúsculas" /><Checkbox checked={trim} onChange={setTrim} label="Ignorar espaços nas pontas" /><Checkbox checked={empty} onChange={setEmpty} label="Remover linhas vazias" /></div>
        <p className="mt-3 text-sm" data-testid="count">{removed} linha{removed === 1 ? "" : "s"} removida{removed === 1 ? "" : "s"}.</p>
      </Section>
      <OutputBox value={out} />
    </div>
  );
}

// ───────────── Ordenar linhas ─────────────
export function SortLines() {
  const [t, setT] = useState("");
  const [mode, setMode] = useState("az");
  const [seed, setSeed] = useState(0);
  const out = useMemo(() => {
    const l = lines(t).filter((x) => x.trim());
    const coll = new Intl.Collator("pt-BR", { numeric: true, sensitivity: "base" });
    switch (mode) {
      case "az": return l.sort(coll.compare).join("\n");
      case "za": return l.sort(coll.compare).reverse().join("\n");
      case "num": return l.sort((a, b) => (parseFloat(a.replace(",", ".")) || 0) - (parseFloat(b.replace(",", ".")) || 0)).join("\n");
      case "len": return l.sort((a, b) => a.length - b.length || coll.compare(a, b)).join("\n");
      case "rev": return l.reverse().join("\n");
      case "rand": return shuffle(l).join("\n");
    }
    return t;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t, mode, seed]);
  return (
    <div className="space-y-5">
      <InputBox value={t} onChange={setT} placeholder="Uma entrada por linha…" />
      <Section title="Ordem">
        <div className="flex flex-wrap items-center gap-3">
          <Segmented value={mode} onChange={setMode} options={[{ value: "az", label: "A → Z" }, { value: "za", label: "Z → A" }, { value: "num", label: "Numérica" }, { value: "len", label: "Por tamanho" }, { value: "rev", label: "Inverter" }, { value: "rand", label: "Embaralhar" }]} />
          {mode === "rand" && <Button variant="secondary" size="sm" onClick={() => setSeed(seed + 1)}>Embaralhar de novo</Button>}
        </div>
      </Section>
      <OutputBox value={out} />
    </div>
  );
}

// ───────────── Limpar texto ─────────────
export function CleanText() {
  const [t, setT] = useState("");
  const [o, setO] = useState({ spaces: true, trim: true, empty: true, join: false, tabs: true, quotes: false, html: false });
  const tog = (k: keyof typeof o) => (v: boolean) => setO({ ...o, [k]: v });
  const out = useMemo(() => {
    let s = t.replace(/\r\n?/g, "\n");
    if (o.html) s = s.replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
    if (o.tabs) s = s.replace(/\t/g, " ");
    if (o.spaces) s = s.replace(/[ \u00a0]{2,}/g, " ");
    if (o.trim) s = s.split("\n").map((l) => l.trim()).join("\n");
    if (o.empty) s = s.replace(/\n{2,}/g, "\n");
    if (o.join) s = s.replace(/\s*\n\s*/g, " ");
    if (o.quotes) s = s.replace(/[“”«»]/g, '"').replace(/[‘’]/g, "'").replace(/[–—]/g, "-").replace(/…/g, "...");
    return s.trim();
  }, [t, o]);
  return (
    <div className="space-y-5">
      <InputBox value={t} onChange={setT} />
      <Section title="O que limpar">
        <div className="grid gap-2 sm:grid-cols-2">
          <Checkbox checked={o.spaces} onChange={tog("spaces")} label="Espaços duplicados" />
          <Checkbox checked={o.trim} onChange={tog("trim")} label="Espaços no início e fim das linhas" />
          <Checkbox checked={o.empty} onChange={tog("empty")} label="Linhas em branco" />
          <Checkbox checked={o.tabs} onChange={tog("tabs")} label="Tabulações" />
          <Checkbox checked={o.join} onChange={tog("join")} label="Quebras de linha (juntar tudo em uma linha)" />
          <Checkbox checked={o.quotes} onChange={tog("quotes")} label="Aspas curvas, travessões e reticências" info={'Troca “ ” por " ", — e – por - e … por ... Útil ao colar texto do Word em sistemas que não aceitam esses símbolos.'} />
          <Checkbox checked={o.html} onChange={tog("html")} label="Tags HTML" />
        </div>
      </Section>
      <OutputBox value={out} />
    </div>
  );
}

// ───────────── Editar linhas (prefixo, sufixo, numeração) ─────────────
export function EditLines() {
  const [t, setT] = useState("");
  const [pre, setPre] = useState("");
  const [suf, setSuf] = useState("");
  const [num, setNum] = useState(false);
  const [joinWith, setJoinWith] = useState("\n");
  const out = useMemo(() => {
    if (!t) return "";
    const ls = lines(t);
    const w = String(ls.length).length;
    return ls.map((l, i) => `${num ? `${String(i + 1).padStart(w, "0")}. ` : ""}${pre}${l}${suf}`).join(joinWith);
  }, [t, pre, suf, num, joinWith]);
  return (
    <div className="space-y-5">
      <InputBox value={t} onChange={setT} placeholder="Uma entrada por linha…" />
      <Section title="Em cada linha">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Adicionar no início" htmlFor="el-p"><TextInput id="el-p" value={pre} onChange={setPre} placeholder='ex.: "' /></Field>
          <Field label="Adicionar no fim" htmlFor="el-s"><TextInput id="el-s" value={suf} onChange={setSuf} placeholder='ex.: ",' /></Field>
          <Field label="Separar linhas com" htmlFor="el-j"><Select id="el-j" value={joinWith} onChange={setJoinWith} options={[{ value: "\n", label: "Quebra de linha" }, { value: ", ", label: "Vírgula" }, { value: "; ", label: "Ponto e vírgula" }, { value: " ", label: "Espaço" }, { value: "\t", label: "Tabulação" }]} /></Field>
        </div>
        <div className="mt-3"><Checkbox checked={num} onChange={setNum} label="Numerar as linhas" /></div>
      </Section>
      <OutputBox value={out} />
    </div>
  );
}

// ───────────── Comparar textos ─────────────
type Op = { t: "=" | "+" | "-"; s: string };
function diff(a: string[], b: string[]): Op[] {
  const n = a.length, m = b.length;
  if (n * m > 25_000_000) return [...a.map((s) => ({ t: "-" as const, s })), ...b.map((s) => ({ t: "+" as const, s }))];
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out: Op[] = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { out.push({ t: "=", s: a[i] }); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) out.push({ t: "-", s: a[i++] });
    else out.push({ t: "+", s: b[j++] });
  }
  while (i < n) out.push({ t: "-", s: a[i++] });
  while (j < m) out.push({ t: "+", s: b[j++] });
  return out;
}
export function CompareTexts() {
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [by, setBy] = useState<"lines" | "words">("lines");
  const ops = useMemo(() => by === "lines" ? diff(lines(a), lines(b)) : diff(a.split(/(\s+)/), b.split(/(\s+)/)), [a, b, by]);
  const added = ops.filter((o) => o.t === "+" && o.s.trim()).length, removed = ops.filter((o) => o.t === "-" && o.s.trim()).length;
  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-2">
        <InputBox value={a} onChange={setA} title="Texto original" />
        <InputBox value={b} onChange={setB} title="Texto modificado" />
      </div>
      <Section title="Diferenças" actions={<Segmented value={by} onChange={setBy} options={[{ value: "lines", label: "Por linha" }, { value: "words", label: "Por palavra" }]} />}>
        <p className="mb-3 text-sm" data-testid="count">{a === b ? "Os textos são idênticos." : `${added} adicionad${by === "lines" ? "a" : "o"}${added === 1 ? "" : "s"}, ${removed} removid${by === "lines" ? "a" : "o"}${removed === 1 ? "" : "s"}.`}</p>
        <div className={`max-h-[60vh] overflow-auto rounded-lg border border-border bg-surface-2 p-3 font-mono text-sm ${by === "lines" ? "" : "whitespace-pre-wrap"}`}>
          {ops.map((o, i) => by === "lines"
            ? <div key={i} className={`whitespace-pre-wrap ${o.t === "+" ? "bg-brand/20" : o.t === "-" ? "bg-danger/20 line-through" : ""}`}>{o.t === "=" ? "  " : `${o.t} `}{o.s || " "}</div>
            : <span key={i} className={o.t === "+" ? "bg-brand/25" : o.t === "-" ? "bg-danger/25 line-through" : ""}>{o.s}</span>)}
        </div>
      </Section>
    </div>
  );
}

// ───────────── Lorem ipsum ─────────────
const LOREM = "lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua enim ad minim veniam quis nostrud exercitation ullamco laboris nisi aliquip ex ea commodo consequat duis aute irure in reprehenderit voluptate velit esse cillum fugiat nulla pariatur excepteur sint occaecat cupidatat non proident sunt culpa qui officia deserunt mollit anim id est laborum curabitur pretium tincidunt lacus nulla gravida orci a odio nullam varius turpis et commodo pharetra eros bibendum elit nec luctus magna felis sollicitudin mauris integer dignissim".split(" ");
export function LoremIpsum() {
  const [n, setN] = useState(3);
  const [unit, setUnit] = useState("p");
  const [classic, setClassic] = useState(true);
  const [seed, setSeed] = useState(0);
  const out = useMemo(() => {
    const sentence = () => { const len = 6 + randInt(10); const w = Array.from({ length: len }, () => pick(LOREM)); w[0] = w[0][0].toUpperCase() + w[0].slice(1); return w.join(" ") + (randInt(6) ? "." : "?"); };
    const para = () => Array.from({ length: 4 + randInt(4) }, sentence).join(" ");
    let r = unit === "p" ? Array.from({ length: n }, para).join("\n\n") : unit === "s" ? Array.from({ length: n }, sentence).join(" ") : Array.from({ length: n }, () => pick(LOREM)).join(" ");
    if (classic) r = "Lorem ipsum dolor sit amet, consectetur adipiscing elit. " + r.replace(/^\S+\s/, "");
    return r;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [n, unit, classic, seed]);
  return (
    <div className="space-y-5">
      <Section title="Gerar">
        <div className="flex flex-wrap items-end gap-4">
          <Field label="Quantidade" htmlFor="li-n"><NumberInput id="li-n" min={1} max={200} value={n} onChange={(v) => Number.isFinite(v) && setN(Math.min(200, v))} /></Field>
          <Segmented value={unit} onChange={setUnit} options={[{ value: "p", label: "Parágrafos" }, { value: "s", label: "Frases" }, { value: "w", label: "Palavras" }]} />
          <Button variant="secondary" onClick={() => setSeed(seed + 1)}>Gerar outro</Button>
        </div>
        <div className="mt-3"><Checkbox checked={classic} onChange={setClassic} label='Começar com "Lorem ipsum dolor sit amet…"' /></div>
      </Section>
      <OutputBox value={out} rows={12} file="lorem-ipsum.txt" />
    </div>
  );
}
