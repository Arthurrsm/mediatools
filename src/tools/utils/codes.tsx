"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Play, Square, Upload } from "lucide-react";
import { Section } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Checkbox, Field, NumberInput, Segmented, Select } from "@/components/ui/Fields";
import { downloadBlob } from "@/lib/files";
import { CopyButton, InputBox, OutputBox, TextInput } from "./ui";

const enc = new TextEncoder();
const dec = new TextDecoder("utf-8", { fatal: true });
const safe = (f: () => string): { out: string; err: string } => { try { return { out: f(), err: "" }; } catch (e) { return { out: "", err: (e as Error).message }; } };
function Err({ msg }: { msg: string }) { return msg ? <p role="alert" className="text-sm text-danger">{msg}</p> : null; }
function Direction({ value, onChange, a, b }: { value: "enc" | "dec"; onChange: (v: "enc" | "dec") => void; a: string; b: string }) {
  return <Segmented value={value} onChange={onChange} options={[{ value: "enc", label: a }, { value: "dec", label: b }]} />;
}

// ───────────── Código binário (e hex, octal, decimal) ─────────────
export function BinaryCode() {
  const [t, setT] = useState("");
  const [dir, setDir] = useState<"enc" | "dec">("enc");
  const [base, setBase] = useState<"2" | "16" | "8" | "10">("2");
  const b = Number(base);
  const width = { 2: 8, 16: 2, 8: 3, 10: 0 }[b]!;
  const { out, err } = useMemo(() => safe(() => {
    if (!t.trim()) return "";
    if (dir === "enc") return Array.from(enc.encode(t), (x) => width ? x.toString(b).padStart(width, "0") : String(x)).join(" ").toUpperCase();
    let tokens = t.trim().split(/[\s,]+/);
    if (tokens.length === 1 && b !== 10) { const s = tokens[0].replace(/^0x/i, ""); tokens = s.match(new RegExp(`.{1,${width}}`, "g")) ?? []; }
    const bytes = tokens.map((x) => { const n = parseInt(x.replace(/^0x/i, ""), b); if (!Number.isFinite(n) || n > 255 || n < 0) throw new Error(`“${x}” não é um byte válido nessa base.`); return n; });
    try { return dec.decode(new Uint8Array(bytes)); } catch { throw new Error("Os bytes não formam um texto UTF-8 válido."); }
  }), [t, dir, b, width]);
  return (
    <div className="space-y-5">
      <Section title="Opções">
        <div className="flex flex-wrap gap-3">
          <Direction value={dir} onChange={setDir} a="Texto → código" b="Código → texto" />
          <Segmented value={base} onChange={setBase} options={[{ value: "2", label: "Binário" }, { value: "16", label: "Hexadecimal" }, { value: "8", label: "Octal" }, { value: "10", label: "Decimal" }]} />
        </div>
      </Section>
      <InputBox value={t} onChange={setT} mono={dir === "dec"} placeholder={dir === "enc" ? "Digite o texto…" : "ex.: 01001111 01101001"} />
      <Err msg={err} />
      <OutputBox value={out} mono={dir === "enc"} />
    </div>
  );
}

// ───────────── Código Morse ─────────────
const MORSE: Record<string, string> = {
  A: ".-", B: "-...", C: "-.-.", D: "-..", E: ".", F: "..-.", G: "--.", H: "....", I: "..", J: ".---", K: "-.-", L: ".-..", M: "--", N: "-.", O: "---", P: ".--.", Q: "--.-", R: ".-.", S: "...", T: "-", U: "..-", V: "...-", W: ".--", X: "-..-", Y: "-.--", Z: "--..",
  "0": "-----", "1": ".----", "2": "..---", "3": "...--", "4": "....-", "5": ".....", "6": "-....", "7": "--...", "8": "---..", "9": "----.",
  ".": ".-.-.-", ",": "--..--", "?": "..--..", "'": ".----.", "!": "-.-.--", "/": "-..-.", "(": "-.--.", ")": "-.--.-", "&": ".-...", ":": "---...", ";": "-.-.-.", "=": "-...-", "+": ".-.-.", "-": "-....-", "_": "..--.-", '"': ".-..-.", "$": "...-..-", "@": ".--.-.", "Ç": "-.-..",
};
const FROM_MORSE = Object.fromEntries(Object.entries(MORSE).map(([k, v]) => [v, k]));
export function MorseCode() {
  const [t, setT] = useState("");
  const [dir, setDir] = useState<"enc" | "dec">("enc");
  const [playing, setPlaying] = useState(false);
  const ctxRef = useRef<AudioContext | null>(null);
  const out = useMemo(() => {
    if (dir === "enc") return t.toUpperCase().replace(/Ç/g, "Ç").normalize("NFD").replace(/[\u0300-\u0326\u0328-\u036f]/g, "").normalize("NFC").split(/\s+/).filter(Boolean).map((w) => [...w].map((c) => MORSE[c] ?? "").filter(Boolean).join(" ")).join(" / ");
    return t.trim().replace(/[—–_]/g, "-").replace(/[·•]/g, ".").split(/\s*[/|]\s*|\s{3,}/).map((w) => w.split(/\s+/).map((c) => FROM_MORSE[c] ?? (c ? "�" : "")).join("")).join(" ");
  }, [t, dir]);
  const code = dir === "enc" ? out : t;
  const play = () => {
    if (playing) { ctxRef.current?.close(); ctxRef.current = null; setPlaying(false); return; }
    const ctx = new AudioContext(); ctxRef.current = ctx;
    const unit = 0.08; let time = ctx.currentTime + 0.1;
    const osc = ctx.createOscillator(); const g = ctx.createGain(); osc.frequency.value = 650; g.gain.value = 0; osc.connect(g).connect(ctx.destination); osc.start();
    for (const ch of code) {
      if (ch === "." || ch === "-") { const d = ch === "." ? unit : unit * 3; g.gain.setValueAtTime(0.4, time); g.gain.setValueAtTime(0, time + d); time += d + unit; }
      else if (ch === " ") time += unit * 2;
      else if (ch === "/") time += unit * 2;
    }
    osc.stop(time); setPlaying(true);
    osc.onended = () => { setPlaying(false); ctx.close(); ctxRef.current = null; };
  };
  useEffect(() => () => { ctxRef.current?.close(); }, []);
  return (
    <div className="space-y-5">
      <Section title="Opções"><Direction value={dir} onChange={setDir} a="Texto → Morse" b="Morse → texto" /></Section>
      <InputBox value={t} onChange={setT} mono={dir === "dec"} placeholder={dir === "enc" ? "Digite o texto…" : "ex.: ... --- ... (palavras separadas por /)"} />
      <OutputBox value={out} mono={dir === "enc"} extra={<Button variant="secondary" size="sm" disabled={!code.trim()} onClick={play}>{playing ? <Square size={15} /> : <Play size={15} />} {playing ? "Parar" : "Ouvir"}</Button>} />
    </div>
  );
}

// ───────────── Base64 ─────────────
const b64enc = (bytes: Uint8Array) => { let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
const b64dec = (s: string) => { const clean = s.replace(/^data:[^,]*,/, "").replace(/\s/g, "").replace(/-/g, "+").replace(/_/g, "/"); const bin = atob(clean + "===".slice((clean.length + 3) % 4)); return Uint8Array.from(bin, (c) => c.charCodeAt(0)); };
export function Base64Tool() {
  const [t, setT] = useState("");
  const [dir, setDir] = useState<"enc" | "dec">("enc");
  const [urlSafe, setUrlSafe] = useState(false);
  const [fileOut, setFileOut] = useState<{ name: string; data: string } | null>(null);
  const { out, err } = useMemo(() => safe(() => {
    if (!t) return "";
    if (dir === "enc") { const r = b64enc(enc.encode(t)); return urlSafe ? r.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") : r; }
    try { return dec.decode(b64dec(t)); } catch (e) { if ((e as Error).name === "InvalidCharacterError") throw new Error("Base64 inválido."); throw new Error("O conteúdo decodificado não é texto (é um arquivo binário). Use “Baixar como arquivo”."); }
  }), [t, dir, urlSafe]);
  return (
    <div className="space-y-5">
      <Section title="Opções">
        <div className="flex flex-wrap items-center gap-4">
          <Direction value={dir} onChange={setDir} a="Codificar" b="Decodificar" />
          {dir === "enc" && <Checkbox checked={urlSafe} onChange={setUrlSafe} label="Seguro para URL (base64url)" info="Troca + e / por - e _ e tira o = do fim, para o resultado poder ir num link ou nome de arquivo sem quebrar." />}
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-sm hover:border-brand">
            <Upload size={15} /> Arquivo → Base64
            <input type="file" className="sr-only" onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; if (f.size > 20 * 1024 * 1024) { alert("Arquivo maior que 20 MB."); return; } const data = `data:${f.type || "application/octet-stream"};base64,${b64enc(new Uint8Array(await f.arrayBuffer()))}`; setFileOut({ name: f.name, data }); }} />
          </label>
        </div>
      </Section>
      {fileOut ? (
        <OutputBox value={fileOut.data} title={`Base64 de ${fileOut.name}`} mono rows={6} file={`${fileOut.name}.base64.txt`} extra={<Button variant="ghost" size="sm" onClick={() => setFileOut(null)}>Voltar ao texto</Button>} />
      ) : (
        <>
          <InputBox value={t} onChange={setT} mono={dir === "dec"} />
          <Err msg={err} />
          <OutputBox value={out} mono={dir === "enc"} extra={dir === "dec" && t ? <Button variant="secondary" size="sm" onClick={() => { try { const m = /^data:([^;,]+)/.exec(t.trim())?.[1]; downloadBlob(new Blob([b64dec(t) as BlobPart], { type: m ?? "application/octet-stream" }), `arquivo.${m?.split("/")[1]?.replace("jpeg", "jpg") ?? "bin"}`); } catch { /* inválido */ } }}>Baixar como arquivo</Button> : undefined} />
        </>
      )}
    </div>
  );
}

// ───────────── URL ─────────────
export function UrlEncode() {
  const [t, setT] = useState("");
  const [dir, setDir] = useState<"enc" | "dec">("enc");
  const [full, setFull] = useState(false);
  const { out, err } = useMemo(() => safe(() => !t ? "" : dir === "enc" ? (full ? encodeURI(t) : encodeURIComponent(t)) : (() => { try { return decodeURIComponent(t.replace(/\+/g, " ")); } catch { throw new Error("Sequência % inválida."); } })()), [t, dir, full]);
  const parts = useMemo(() => { try { const u = new URL(dir === "enc" ? t.trim() : out.trim()); return u; } catch { return null; } }, [t, out, dir]);
  return (
    <div className="space-y-5">
      <Section title="Opções"><div className="flex flex-wrap items-center gap-4"><Direction value={dir} onChange={setDir} a="Codificar" b="Decodificar" />{dir === "enc" && <Checkbox checked={full} onChange={setFull} label="URL completa (mantém : / ? & =)" />}</div></Section>
      <InputBox value={t} onChange={setT} mono rows={4} />
      <Err msg={err} />
      <OutputBox value={out} mono rows={4} />
      {parts && (
        <Section title="Partes da URL">
          <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[10rem_1fr]">
            {[["Protocolo", parts.protocol], ["Domínio", parts.hostname], ["Porta", parts.port], ["Caminho", parts.pathname], ["Âncora", parts.hash], ...[...parts.searchParams].map(([k, v]) => ["Parâmetro", `${k} = ${v}`])].filter(([, v]) => v).map(([k, v], i) => <div key={i} className="contents"><dt className="text-muted">{k}</dt><dd className="break-all font-mono">{v}</dd></div>)}
          </dl>
        </Section>
      )}
    </div>
  );
}

// ───────────── Hash ─────────────
function md5(bytes: Uint8Array): string {
  const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0);
  const S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  const len = bytes.length;
  const n = (((len + 8) >> 6) + 1) * 16;
  const w = new Uint32Array(n);
  for (let i = 0; i < len; i++) w[i >> 2] |= bytes[i] << ((i % 4) * 8);
  w[len >> 2] |= 0x80 << ((len % 4) * 8);
  w[n - 2] = (len * 8) >>> 0; w[n - 1] = Math.floor(len / 0x20000000);
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  for (let o = 0; o < n; o += 16) {
    let A = a0, B = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let F: number, g: number;
      if (i < 16) { F = (B & C) | (~B & D); g = i; } else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; } else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; } else { F = C ^ (B | ~D); g = (7 * i) % 16; }
      F = (F + A + K[i] + w[o + g]) >>> 0;
      A = D; D = C; C = B;
      const s = S[(i >> 4) * 4 + (i % 4)];
      B = (B + ((F << s) | (F >>> (32 - s)))) >>> 0;
    }
    a0 = (a0 + A) >>> 0; b0 = (b0 + B) >>> 0; c0 = (c0 + C) >>> 0; d0 = (d0 + D) >>> 0;
  }
  return [a0, b0, c0, d0].map((x) => Array.from({ length: 4 }, (_, i) => ((x >>> (i * 8)) & 255).toString(16).padStart(2, "0")).join("")).join("");
}
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
export function HashGenerator() {
  const [t, setT] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [upper, setUpper] = useState(false);
  const [res, setRes] = useState<[string, string][]>([]);
  useEffect(() => {
    let alive = true;
    (async () => {
      const bytes = file ? new Uint8Array(await file.arrayBuffer()) : enc.encode(t);
      const out: [string, string][] = [["MD5", md5(bytes)]];
      for (const alg of ["SHA-1", "SHA-256", "SHA-384", "SHA-512"]) out.push([alg, hex(await crypto.subtle.digest(alg, bytes as BufferSource))]);
      out.push(["CRC32", (await import("@/lib/zip")).crc32(bytes).toString(16).padStart(8, "0")]);
      if (alive) setRes(out);
    })();
    return () => { alive = false; };
  }, [t, file]);
  return (
    <div className="space-y-5">
      {file ? (
        <Section title="Arquivo" actions={<Button variant="ghost" size="sm" onClick={() => setFile(null)}>Usar texto</Button>}><p className="text-sm">{file.name}</p></Section>
      ) : <InputBox value={t} onChange={setT} rows={5} />}
      <Section title="Hashes" actions={<div className="flex items-center gap-3"><Checkbox checked={upper} onChange={setUpper} label="Maiúsculas" />
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-sm hover:border-brand"><Upload size={15} /> Arquivo<input type="file" className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label></div>}>
        <ul className="space-y-2">
          {res.map(([k, v]) => { const val = upper ? v.toUpperCase() : v; return (
            <li key={k} className="flex flex-wrap items-center gap-3"><span className="w-16 text-sm font-semibold">{k}</span><code className="min-w-0 flex-1 break-all rounded bg-surface-2 px-2 py-1 text-xs" data-testid={`hash-${k}`}>{val}</code><CopyButton text={val} /></li>
          ); })}
        </ul>
      </Section>
    </div>
  );
}

// ───────────── Cifras ─────────────
const shiftChar = (c: string, k: number) => {
  const code = c.charCodeAt(0);
  if (code >= 65 && code <= 90) return String.fromCharCode(((code - 65 + k) % 26 + 26) % 26 + 65);
  if (code >= 97 && code <= 122) return String.fromCharCode(((code - 97 + k) % 26 + 26) % 26 + 97);
  return c;
};
export function Ciphers() {
  const [t, setT] = useState("");
  const [kind, setKind] = useState("caesar");
  const [dir, setDir] = useState<"enc" | "dec">("enc");
  const [shift, setShift] = useState(3);
  const [key, setKey] = useState("CHAVE");
  const out = useMemo(() => {
    const s = t.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const sign = dir === "enc" ? 1 : -1;
    if (kind === "caesar") return [...s].map((c) => shiftChar(c, sign * shift)).join("");
    if (kind === "rot13") return [...s].map((c) => shiftChar(c, 13)).join("");
    if (kind === "atbash") return [...s].map((c) => { const k = c.charCodeAt(0); return k >= 65 && k <= 90 ? String.fromCharCode(155 - k) : k >= 97 && k <= 122 ? String.fromCharCode(219 - k) : c; }).join("");
    const ks = key.toUpperCase().replace(/[^A-Z]/g, "");
    if (!ks) return s;
    let j = 0;
    return [...s].map((c) => /[a-z]/i.test(c) ? shiftChar(c, sign * (ks.charCodeAt(j++ % ks.length) - 65)) : c).join("");
  }, [t, kind, dir, shift, key]);
  return (
    <div className="space-y-5">
      <Section title="Cifra">
        <div className="flex flex-wrap items-end gap-4">
          <Segmented value={kind} onChange={setKind} options={[{ value: "caesar", label: "César" }, { value: "rot13", label: "ROT13" }, { value: "atbash", label: "Atbash" }, { value: "vigenere", label: "Vigenère" }]} />
          {(kind === "caesar" || kind === "vigenere") && <Direction value={dir} onChange={setDir} a="Cifrar" b="Decifrar" />}
          {kind === "caesar" && <Field label="Deslocamento" htmlFor="ci-s" info="Quantas posições cada letra anda no alfabeto, de 1 a 25. Com 3, A vira D e B vira E. Para decifrar, use o mesmo número."><NumberInput id="ci-s" min={1} max={25} value={shift} onChange={(v) => Number.isFinite(v) && setShift(Math.min(25, v))} /></Field>}
          {kind === "vigenere" && <Field label="Palavra-chave" htmlFor="ci-k" info="Palavra que define quanto cada letra é deslocada (A = 0, B = 1…). Só letras contam; números e espaços são ignorados. Quem for decifrar precisa da mesma palavra."><TextInput id="ci-k" value={key} onChange={setKey} filter={(x) => x.normalize("NFD").replace(/[^A-Za-z]/g, "")} /></Field>}
        </div>
      </Section>
      <InputBox value={t} onChange={setT} />
      <OutputBox value={out} />
    </div>
  );
}

// ───────────── Bases numéricas ─────────────
const baseDigits = (b: string) => "0123456789abcdefghijklmnopqrstuvwxyz".slice(0, Number(b));
export function NumberBases() {
  const [v, setV] = useState("255");
  const [from, setFrom] = useState("10");
  const { vals, err } = useMemo(() => {
    const s = v.trim().replace(/^0[xbo]/i, "").replace(/[\s_]/g, "").toLowerCase();
    if (!s) return { vals: null, err: "" };
    const digits = "0123456789abcdefghijklmnopqrstuvwxyz".slice(0, Number(from));
    if (![...s.replace(/^-/, "")].every((c) => digits.includes(c))) return { vals: null, err: `“${v}” não é um número válido na base ${from}.` };
    try {
      const neg = s.startsWith("-");
      let n = 0n; for (const c of s.replace(/^-/, "")) n = n * BigInt(from) + BigInt(digits.indexOf(c));
      if (neg) n = -n;
      return { vals: [["Binário (2)", n.toString(2)], ["Octal (8)", n.toString(8)], ["Decimal (10)", n.toString(10)], ["Hexadecimal (16)", n.toString(16).toUpperCase()], ["Base 32", n.toString(32).toUpperCase()], ["Base 36", n.toString(36).toUpperCase()]], err: "" };
    } catch { return { vals: null, err: "Número inválido." }; }
  }, [v, from]);
  return (
    <div className="space-y-5">
      <Section title="Número">
        <div className="grid gap-4 sm:grid-cols-[1fr_14rem]">
          <Field label="Valor" htmlFor="nb-v" info={`Na base ${from}, use só: ${baseDigits(from).toUpperCase().split("").join(" ")}. Pode começar com - para negativos.`}><TextInput id="nb-v" value={v} onChange={setV} mono filter={(x) => { const ok = baseDigits(from); const neg = x.trimStart().startsWith("-"); return (neg ? "-" : "") + [...x].filter((c) => ok.includes(c.toLowerCase())).join(""); }} /></Field>
          <Field label="Está na base" htmlFor="nb-f" info="Sistema de numeração do valor que você digitou: binário (só 0 e 1), octal (0 a 7), decimal (o comum, 0 a 9), hexadecimal (0 a 9 e A a F) e bases maiores, que usam mais letras."><Select id="nb-f" value={from} onChange={setFrom} options={[{ value: "2", label: "Binária (2)" }, { value: "8", label: "Octal (8)" }, { value: "10", label: "Decimal (10)" }, { value: "16", label: "Hexadecimal (16)" }, { value: "32", label: "Base 32" }, { value: "36", label: "Base 36" }]} /></Field>
        </div>
        <Err msg={err} />
      </Section>
      {vals && <Section title="Resultado"><ul className="space-y-2">{vals.map(([k, x]) => <li key={k} className="flex flex-wrap items-center gap-3"><span className="w-36 text-sm text-muted">{k}</span><code className="min-w-0 flex-1 break-all rounded bg-surface-2 px-2 py-1" data-testid={`base-${k.split(" ")[0]}`}>{x}</code><CopyButton text={x} /></li>)}</ul></Section>}
    </div>
  );
}

// ───────────── Números romanos ─────────────
const ROM: [number, string][] = [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
export function toRoman(n: number): string { let s = ""; for (const [v, r] of ROM) while (n >= v) { s += r; n -= v; } return s; }
export function fromRoman(s: string): number {
  const t = s.toUpperCase().trim();
  if (!/^M{0,3}(CM|CD|D?C{0,3})(XC|XL|L?X{0,3})(IX|IV|V?I{0,3})$/.test(t) || !t) return NaN;
  let n = 0, i = 0; for (const [v, r] of ROM) while (t.startsWith(r, i)) { n += v; i += r.length; } return n;
}
export function RomanNumerals() {
  const [v, setV] = useState("2026");
  const out = useMemo(() => {
    const t = v.trim();
    if (!t) return { res: "", err: "" };
    if (/^\d+$/.test(t)) { const n = Number(t); return n >= 1 && n <= 3999 ? { res: toRoman(n), err: "" } : { res: "", err: "Use números de 1 a 3999." }; }
    const n = fromRoman(t);
    return Number.isNaN(n) ? { res: "", err: "Número romano inválido." } : { res: String(n), err: "" };
  }, [v]);
  return (
    <div className="space-y-5">
      <Section title="Digite um número (1–3999) ou um número romano">
        <TextInput value={v} onChange={setV} placeholder="ex.: 1987 ou MCMLXXXVII" maxLength={16} filter={(x) => /^\s*\d/.test(x) ? x.replace(/\D/g, "").slice(0, 4) : x.toUpperCase().replace(/[^IVXLCDM]/g, "")} />
        <Err msg={out.err} />
      </Section>
      {out.res && <Section title="Resultado" actions={<CopyButton text={out.res} />}><p className="text-3xl font-bold tracking-wide" data-testid="output-value">{out.res}</p></Section>}
    </div>
  );
}

// ───────────── Número por extenso ─────────────
const UN = ["zero", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez", "onze", "doze", "treze", "quatorze", "quinze", "dezesseis", "dezessete", "dezoito", "dezenove"];
const DZ = ["", "", "vinte", "trinta", "quarenta", "cinquenta", "sessenta", "setenta", "oitenta", "noventa"];
const CT = ["", "cento", "duzentos", "trezentos", "quatrocentos", "quinhentos", "seiscentos", "setecentos", "oitocentos", "novecentos"];
function ate999(n: number, fem = false): string {
  if (n === 100) return "cem";
  const c = Math.floor(n / 100), r = n % 100;
  const parts: string[] = [];
  if (c) parts.push(CT[c].replace(/os$/, fem ? "as" : "os"));
  if (r) {
    if (r < 20) parts.push(fem && r === 1 ? "uma" : fem && r === 2 ? "duas" : UN[r]);
    else { const d = Math.floor(r / 10), u = r % 10; parts.push(u ? `${DZ[d]} e ${fem && u === 1 ? "uma" : fem && u === 2 ? "duas" : UN[u]}` : DZ[d]); }
  }
  return parts.join(" e ");
}
const ESC: [string, string][] = [["", ""], ["mil", "mil"], ["milhão", "milhões"], ["bilhão", "bilhões"], ["trilhão", "trilhões"], ["quatrilhão", "quatrilhões"]];
export function porExtenso(n: bigint, fem = false): string {
  if (n === 0n) return "zero";
  if (n < 0n) return `menos ${porExtenso(-n, fem)}`;
  const groups: number[] = [];
  while (n > 0n) { groups.push(Number(n % 1000n)); n /= 1000n; }
  if (groups.length > ESC.length) throw new Error("Número grande demais.");
  const parts: { txt: string; v: number }[] = [];
  for (let i = groups.length - 1; i >= 0; i--) {
    const g = groups[i];
    if (!g) continue;
    let txt = i === 1 && g === 1 ? "mil" : ate999(g, fem && i < 2);
    if (i === 1 && g !== 1) txt += " mil";
    if (i >= 2) txt += " " + (g === 1 ? ESC[i][0] : ESC[i][1]);
    parts.push({ txt, v: g });
  }
  // "e" antes do último grupo quando ele é < 100 ou centena redonda
  return parts.map((p, i) => (i > 0 && i === parts.length - 1 && (p.v < 100 || p.v % 100 === 0) ? "e " : "") + p.txt).join(" ").replace(/ (?=e )/g, " ").replace(/ +/g, " ");
}
export function NumberToWords() {
  const [v, setV] = useState("1234,56");
  const [mode, setMode] = useState("brl");
  const out = useMemo(() => {
    const t = v.trim().replace(/\s|R\$/g, "");
    if (!t) return "";
    const m = /^(-?)(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d+))?$/.exec(t);
    if (!m) return "Digite um número (ex.: 1.234,56).";
    const int = BigInt(m[2].replace(/\./g, ""));
    const frac = m[3] ?? "";
    const neg = m[1] ? "menos " : "";
    try {
      if (mode === "brl") {
        const cents = Math.round(Number(`0.${frac || 0}`) * 100);
        const reais = int ? `${porExtenso(int)}${int >= 1_000_000n && int % 1_000_000n === 0n ? " de" : ""} ${int === 1n ? "real" : "reais"}` : "";
        const cent = cents ? `${porExtenso(BigInt(cents))} ${cents === 1 ? "centavo" : "centavos"}` : "";
        return neg + ([reais, cent].filter(Boolean).join(" e ") || "zero real");
      }
      const base = porExtenso(int, mode === "fem");
      if (!frac) return neg + base;
      return `${neg}${base} vírgula ${[...frac].every((c) => c === "0") ? frac.split("").map(() => "zero").join(" ") : (frac.match(/^0+/)?.[0].split("").map(() => "zero ").join("") ?? "") + porExtenso(BigInt(frac))}`;
    } catch (e) { return (e as Error).message; }
  }, [v, mode]);
  return (
    <div className="space-y-5">
      <Section title="Número">
        <div className="flex flex-wrap items-end gap-4">
          <TextInput value={v} onChange={setV} placeholder="ex.: 1.500,75" filter="sdec" />
          <Segmented value={mode} onChange={setMode} options={[{ value: "brl", label: "Em reais (R$)" }, { value: "num", label: "Número" }, { value: "fem", label: "Feminino (ex.: duas)" }]} />
        </div>
      </Section>
      {out && <Section title="Por extenso" actions={<CopyButton text={out} />}><p className="text-lg" data-testid="output-value">{out.charAt(0).toUpperCase() + out.slice(1)}</p></Section>}
    </div>
  );
}

// ───────────── Entidades HTML ─────────────
export function HtmlEntities() {
  const [t, setT] = useState("");
  const [dir, setDir] = useState<"enc" | "dec">("enc");
  const [all, setAll] = useState(false);
  const out = useMemo(() => {
    if (dir === "enc") return [...t].map((c) => c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : c === '"' ? "&quot;" : c === "'" ? "&#39;" : all && c.codePointAt(0)! > 126 ? `&#${c.codePointAt(0)};` : c).join("");
    const el = document.createElement("textarea"); el.innerHTML = t; return el.value;
  }, [t, dir, all]);
  return (
    <div className="space-y-5">
      <Section title="Opções"><div className="flex flex-wrap items-center gap-4"><Direction value={dir} onChange={setDir} a="Codificar" b="Decodificar" />{dir === "enc" && <Checkbox checked={all} onChange={setAll} label="Codificar também acentos e símbolos" />}</div></Section>
      <InputBox value={t} onChange={setT} mono />
      <OutputBox value={out} mono />
    </div>
  );
}

// ───────────── Formatador de JSON ─────────────
export function JsonFormatter() {
  const [t, setT] = useState("");
  const [indent, setIndent] = useState("2");
  const [sort, setSort] = useState(false);
  const { out, err } = useMemo(() => safe(() => {
    if (!t.trim()) return "";
    let data: unknown;
    try { data = JSON.parse(t); } catch (e) {
      const msg = (e as Error).message;
      const pos = Number(/position (\d+)/.exec(msg)?.[1]);
      const where = Number.isFinite(pos) ? ` (linha ${t.slice(0, pos).split("\n").length}, coluna ${pos - t.lastIndexOf("\n", pos - 1)})` : "";
      throw new Error(`JSON inválido${where}: ${msg}`);
    }
    const sorter = (x: unknown): unknown => Array.isArray(x) ? x.map(sorter) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x as object).sort().map((k) => [k, sorter((x as Record<string, unknown>)[k])])) : x;
    if (sort) data = sorter(data);
    return indent === "min" ? JSON.stringify(data) : JSON.stringify(data, null, indent === "tab" ? "\t" : Number(indent));
  }), [t, indent, sort]);
  return (
    <div className="space-y-5">
      <InputBox value={t} onChange={setT} mono placeholder='{"exemplo": [1, 2, 3]}' />
      <Section title="Formato">
        <div className="flex flex-wrap items-center gap-4">
          <Segmented value={indent} onChange={setIndent} options={[{ value: "2", label: "2 espaços" }, { value: "4", label: "4 espaços" }, { value: "tab", label: "Tabulação" }, { value: "min", label: "Minificar" }]} />
          <Checkbox checked={sort} onChange={setSort} label="Ordenar chaves" info="Coloca os campos de cada objeto em ordem alfabética. Ajuda a comparar dois JSONs." />
        </div>
        {t.trim() && <p className={`mt-3 text-sm ${err ? "text-danger" : "text-brand"}`} role={err ? "alert" : undefined}>{err || "JSON válido ✓"}</p>}
      </Section>
      <OutputBox value={out} mono rows={14} file="dados.json" />
    </div>
  );
}
