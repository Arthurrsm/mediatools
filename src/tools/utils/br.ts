/** Documentos brasileiros: geração (para testes de software) e validação pelos dígitos verificadores. */
import { randInt, pick } from "./ui";

const digits = (n: number) => Array.from({ length: n }, () => randInt(10));
const only = (s: string) => s.replace(/\D/g, "");

export const UFS = ["AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG", "PA", "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO"] as const;
export type UF = (typeof UFS)[number];
const cpfRegion: Record<string, number> = { RS: 0, DF: 1, GO: 1, MS: 1, MT: 1, TO: 1, AC: 2, AM: 2, AP: 2, PA: 2, RO: 2, RR: 2, CE: 3, MA: 3, PI: 3, AL: 4, PB: 4, PE: 4, RN: 4, BA: 5, SE: 5, MG: 6, ES: 7, RJ: 7, SP: 8, PR: 9, SC: 9 };

function cpfDv(d: number[]): number[] {
  const calc = (len: number) => { let s = 0; for (let i = 0; i < len; i++) s += d[i] * (len + 1 - i); const r = (s * 10) % 11; return r === 10 ? 0 : r; };
  const a = calc(9); d = [...d.slice(0, 9), a]; return [a, calc(10)];
}
export function genCpf(uf?: string, mask = true): string {
  let d: number[];
  do { d = digits(9); if (uf && uf in cpfRegion) d[8] = cpfRegion[uf]; } while (new Set(d).size === 1);
  const s = [...d, ...cpfDv(d)].join("");
  return mask ? s.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4") : s;
}
export function validCpf(v: string): boolean {
  const s = only(v);
  if (s.length !== 11 || /^(\d)\1+$/.test(s)) return false;
  const d = [...s].map(Number);
  const [a, b] = cpfDv(d);
  return a === d[9] && b === d[10];
}
export function cpfState(v: string): string {
  const s = only(v);
  if (s.length !== 11) return "";
  const r = Number(s[8]);
  return Object.entries(cpfRegion).filter(([, x]) => x === r).map(([u]) => u).join(", ");
}

function cnpjDv(d: number[]): number[] {
  const w1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2], w2 = [6, ...w1];
  const calc = (w: number[], arr: number[]) => { const s = w.reduce((acc, x, i) => acc + x * arr[i], 0); const r = s % 11; return r < 2 ? 0 : 11 - r; };
  const a = calc(w1, d); return [a, calc(w2, [...d.slice(0, 12), a])];
}
export function genCnpj(mask = true): string {
  const d = [...digits(8), 0, 0, 0, 1];
  const s = [...d, ...cnpjDv(d)].join("");
  return mask ? s.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5") : s;
}
export function validCnpj(v: string): boolean {
  const s = only(v);
  if (s.length !== 14 || /^(\d)\1+$/.test(s)) return false;
  const d = [...s].map(Number);
  const [a, b] = cnpjDv(d);
  return a === d[12] && b === d[13];
}

/** RG no padrão de São Paulo (SSP-SP), com dígito verificador. */
export function genRg(mask = true): string {
  const d = digits(8);
  const s = d.reduce((acc, x, i) => acc + x * (2 + i), 0);
  const r = 11 - (s % 11);
  const dv = r === 10 ? "X" : r === 11 ? "0" : String(r);
  const v = d.join("") + dv;
  return mask ? v.replace(/(\d{2})(\d{3})(\d{3})(\w)/, "$1.$2.$3-$4") : v;
}

export function genCnh(): string {
  for (;;) {
    const d = digits(9);
    if (new Set(d).size === 1) continue;
    let v = 0; for (let i = 0; i < 9; i++) v += d[i] * (9 - i);
    let dv1 = v % 11, dsc = 0;
    if (dv1 >= 10) { dv1 = 0; dsc = 2; }
    v = 0; for (let i = 0; i < 9; i++) v += d[i] * (1 + i);
    const x = v % 11;
    const dv2 = x >= 10 ? 0 : x - dsc;
    if (dv2 < 0) continue;
    return d.join("") + dv1 + dv2;
  }
}

const tituloUf: Record<string, number> = { SP: 1, MG: 2, RJ: 3, RS: 4, BA: 5, PR: 6, CE: 7, PE: 8, SC: 9, GO: 10, MA: 11, PB: 12, PA: 13, ES: 14, PI: 15, RN: 16, AL: 17, MT: 18, MS: 19, DF: 20, SE: 21, AM: 22, RO: 23, AC: 24, AP: 25, RR: 26, TO: 27 };
export function genTitulo(uf: string = pick(UFS), mask = true): string {
  const seq = digits(8);
  const u = tituloUf[uf] ?? 1;
  const ud = [Math.floor(u / 10), u % 10];
  const fix = (r: number) => (r === 10 ? 0 : r === 0 && (u === 1 || u === 2) ? 1 : r);
  const dv1 = fix(seq.reduce((a, x, i) => a + x * (2 + i), 0) % 11);
  const dv2 = fix((ud[0] * 7 + ud[1] * 8 + dv1 * 9) % 11);
  const s = `${seq.join("")}${ud.join("")}${dv1}${dv2}`;
  return mask ? s.replace(/(\d{4})(\d{4})(\d{4})/, "$1 $2 $3") : s;
}

export function genPis(mask = true): string {
  const d = digits(10);
  const w = [3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const r = 11 - (w.reduce((a, x, i) => a + x * d[i], 0) % 11);
  const s = d.join("") + (r >= 10 ? 0 : r);
  return mask ? s.replace(/(\d{3})(\d{5})(\d{2})(\d)/, "$1.$2.$3-$4") : s;
}

export function genRenavam(): string {
  const d = digits(10);
  const w = [3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const r = (w.reduce((a, x, i) => a + x * d[i], 0) * 10) % 11;
  return d.join("") + (r === 10 ? 0 : r);
}

const L = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
export function genPlaca(mercosul = true): string {
  const l = () => L[randInt(26)], n = () => String(randInt(10));
  return mercosul ? `${l()}${l()}${l()}${n()}${l()}${n()}${n()}` : `${l()}${l()}${l()}-${n()}${n()}${n()}${n()}`;
}

/** Cartão Nacional de Saúde (definitivo, começa com 1 ou 2). */
export function genCns(): string {
  const pis = [1 + randInt(2), ...digits(10)];
  let s = pis.reduce((a, x, i) => a + x * (15 - i), 0);
  let dv = 11 - (s % 11);
  let res: string;
  if (dv === 11) dv = 0;
  if (dv === 10) { s += 2; dv = 11 - (s % 11); res = `${pis.join("")}001${dv}`; } else res = `${pis.join("")}000${dv}`;
  return res.replace(/(\d{3})(\d{4})(\d{4})(\d{4})/, "$1 $2 $3 $4");
}

export function luhnValid(num: string): boolean {
  const s = only(num);
  if (s.length < 12) return false;
  let sum = 0;
  for (let i = 0; i < s.length; i++) { let d = Number(s[s.length - 1 - i]); if (i % 2) { d *= 2; if (d > 9) d -= 9; } sum += d; }
  return sum % 10 === 0;
}
export function luhnComplete(prefix: string, len: number): string {
  let s = prefix + Array.from({ length: len - prefix.length - 1 }, () => randInt(10)).join("");
  for (let c = 0; c < 10; c++) if (luhnValid(s + c)) return s + c;
  return s + "0";
}

export const DDD: Record<string, number[]> = { SP: [11, 12, 13, 14, 15, 16, 17, 18, 19], RJ: [21, 22, 24], ES: [27, 28], MG: [31, 32, 33, 34, 35, 37, 38], PR: [41, 42, 43, 44, 45, 46], SC: [47, 48, 49], RS: [51, 53, 54, 55], DF: [61], GO: [62, 64], TO: [63], MT: [65, 66], MS: [67], AC: [68], RO: [69], BA: [71, 73, 74, 75, 77], SE: [79], PE: [81, 87], AL: [82], PB: [83], RN: [84], CE: [85, 88], PI: [86, 89], PA: [91, 93, 94], AM: [92, 97], RR: [95], AP: [96], MA: [98, 99] };
export const CAPITAL: Record<string, string> = { AC: "Rio Branco", AL: "Maceió", AP: "Macapá", AM: "Manaus", BA: "Salvador", CE: "Fortaleza", DF: "Brasília", ES: "Vitória", GO: "Goiânia", MA: "São Luís", MT: "Cuiabá", MS: "Campo Grande", MG: "Belo Horizonte", PA: "Belém", PB: "João Pessoa", PR: "Curitiba", PE: "Recife", PI: "Teresina", RJ: "Rio de Janeiro", RN: "Natal", RS: "Porto Alegre", RO: "Porto Velho", RR: "Boa Vista", SC: "Florianópolis", SP: "São Paulo", SE: "Aracaju", TO: "Palmas" };
