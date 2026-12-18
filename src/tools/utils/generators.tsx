"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Download, RefreshCw, Upload, ClipboardPaste } from "lucide-react";
import { Section } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Checkbox, Field, NumberInput, Range, Segmented, Select, cleanNumber } from "@/components/ui/Fields";
import { downloadBlob } from "@/lib/files";
import { CopyButton, DownloadText, OutputBox, TextArea, TextInput, pick, randInt, shuffle, type InputFilter } from "./ui";
import { CAPITAL, DDD, UFS, cpfState, genCnh, genCnpj, genCns, genCpf, genPis, genPlaca, genRenavam, genRg, genTitulo, luhnComplete, luhnValid, validCnpj, validCpf } from "./br";

function Count({ value, onChange, max = 100 }: { value: number; onChange: (n: number) => void; max?: number }) {
  return <Field label="Quantidade" htmlFor="g-n"><NumberInput id="g-n" min={1} max={max} value={value} onChange={(v) => Number.isFinite(v) && onChange(Math.min(max, v))} /></Field>;
}
/** Valor do Pix: número com no máximo 2 casas decimais. */
const pixAmount = (v: string) => { const c = cleanNumber(v, { negative: false }); const m = c.match(/^(\d*)([,.]\d{0,2})?/); return m ? m[0] : ""; };
/** Identificador do Pix (txid): só letras e números, sem acentos. */
const pixTxid = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9]/g, "");
const cardDigits = (v: string) => v.replace(/[^\d ]/g, "");
const phoneChars = (v: string) => v.replace(/[^\d ()-]/g, "");
const hexColor = (v: string) => "#" + v.replace(/[^0-9a-fA-F]/g, "").slice(0, 6);
const digits = (v: string) => v.replace(/\D/g, "");
/** O que cada tipo de código de barras aceita. */
const barcodeFilters: Record<string, [InputFilter, string]> = {
  CODE128: [(v) => v.replace(/[^\x20-\x7e]/g, ""), "Qualquer texto, números e símbolos comuns, sem acentos."],
  EAN13: [(v) => digits(v).slice(0, 13), "Só números: 12 dígitos (o 13º, verificador, é calculado sozinho) ou os 13 completos."],
  EAN8: [(v) => digits(v).slice(0, 8), "Só números: 7 dígitos (o 8º, verificador, é calculado sozinho) ou os 8 completos."],
  UPC: [(v) => digits(v).slice(0, 12), "Só números: 11 dígitos (o 12º, verificador, é calculado sozinho) ou os 12 completos."],
  CODE39: [(v) => v.toUpperCase().replace(/[^0-9A-Z \-.$/+%]/g, ""), "Letras maiúsculas sem acento, números, espaço e os símbolos - . $ / + %."],
  ITF14: [(v) => digits(v).slice(0, 14), "Só números: 13 dígitos (o verificador é calculado) ou os 14 completos."],
  ITF: [digits, "Só números, em quantidade par (os dígitos são codificados em pares)."],
  codabar: [(v) => v.toUpperCase().replace(/[^0-9ABCD\-$:/.+]/g, ""), "Números e - $ : / . +, começando e terminando com A, B, C ou D (ex.: A12345B)."],
  MSI: [digits, "Só números."],
  pharmacode: [(v) => digits(v).slice(0, 6), "Só números, de 3 a 131070."],
};
const canvasBlob = (c: HTMLCanvasElement) => new Promise<Blob>((r) => c.toBlob((b) => r(b!), "image/png"));

// ───────────── QR Code ─────────────
function crc16(s: string): string {
  let crc = 0xffff;
  for (const b of new TextEncoder().encode(s)) { crc ^= b << 8; for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff; }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}
const emv = (id: string, v: string) => `${id}${String(v.length).padStart(2, "0")}${v}`;
const plain = (s: string, n: number) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9 .\-@]/g, "").slice(0, n);
export function pixPayload(key: string, name: string, city: string, amount: string, txid: string, desc: string): string {
  const acc = emv("00", "br.gov.bcb.pix") + emv("01", key.trim()) + (desc ? emv("02", plain(desc, 50)) : "");
  let p = emv("00", "01") + emv("26", acc) + emv("52", "0000") + emv("53", "986");
  const v = Number(amount.replace(",", "."));
  if (v > 0) p += emv("54", v.toFixed(2));
  p += emv("58", "BR") + emv("59", plain(name, 25) || "N") + emv("60", plain(city, 15) || "BRASIL") + emv("62", emv("05", plain(txid, 25).replace(/ /g, "") || "***"));
  p += "6304";
  return p + crc16(p);
}
const vEsc = (s: string) => s.replace(/([\\;,:"])/g, "\\$1");
export function QrGenerator() {
  const [type, setType] = useState("text");
  const [f, setF] = useState<Record<string, string>>({ text: "https://", enc: "WPA", country: "55" });
  const [size, setSize] = useState(512);
  const [fg, setFg] = useState("#000000");
  const [bg, setBg] = useState("#ffffff");
  const [ecl, setEcl] = useState<"L" | "M" | "Q" | "H">("M");
  const [err, setErr] = useState("");
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const set = (k: string) => (v: string) => setF((o) => ({ ...o, [k]: v }));
  const value = useMemo(() => {
    const g = (k: string) => f[k] ?? "";
    switch (type) {
      case "wifi": return `WIFI:T:${g("enc") === "nopass" ? "nopass" : g("enc")};S:${vEsc(g("ssid"))};${g("enc") !== "nopass" ? `P:${vEsc(g("pass"))};` : ""}${g("hidden") === "1" ? "H:true;" : ""};`;
      case "whatsapp": return `https://wa.me/${(g("country") + g("phone")).replace(/\D/g, "")}${g("msg") ? `?text=${encodeURIComponent(g("msg"))}` : ""}`;
      case "email": return `mailto:${g("to")}?${new URLSearchParams(Object.entries({ subject: g("subject"), body: g("body") }).filter(([, v]) => v)).toString().replace(/\+/g, "%20")}`;
      case "tel": return `tel:${g("phone").replace(/[^\d+]/g, "")}`;
      case "sms": return `SMSTO:${g("phone").replace(/[^\d+]/g, "")}:${g("msg")}`;
      case "vcard": return ["BEGIN:VCARD", "VERSION:3.0", `N:${g("last")};${g("first")};;;`, `FN:${`${g("first")} ${g("last")}`.trim()}`, g("org") && `ORG:${g("org")}`, g("phone") && `TEL;TYPE=CELL:${g("phone")}`, g("email") && `EMAIL:${g("email")}`, g("url") && `URL:${g("url")}`, "END:VCARD"].filter(Boolean).join("\n");
      case "pix": return g("key") ? pixPayload(g("key"), g("name"), g("city"), g("amount"), g("txid"), g("desc")) : "";
      default: return g("text");
    }
  }, [type, f]);
  useEffect(() => {
    if (!canvasRef.current) return;
    if (!value) { canvasRef.current.getContext("2d")?.clearRect(0, 0, 9999, 9999); return; }
    import("qrcode").then((Q) => Q.toCanvas(canvasRef.current!, value, { width: size, margin: 2, color: { dark: fg, light: bg }, errorCorrectionLevel: ecl }))
      .then(() => {
        // a biblioteca fixa largura/altura em px no estilo; a prévia deve ter sempre o mesmo tamanho na tela
        const c = canvasRef.current; if (c) { c.style.width = ""; c.style.height = ""; }
        setErr("");
      }).catch((e) => setErr(/too big|amount of data/i.test(String(e)) ? "Conteúdo grande demais para um QR Code." : String(e)));
  }, [value, size, fg, bg, ecl]);
  const inp = (k: string, label: string, ph = "", o: { info?: React.ReactNode; filter?: InputFilter; maxLength?: number; type?: string } = {}) => <Field label={label} htmlFor={`qr-${k}`} info={o.info}><TextInput id={`qr-${k}`} type={o.type ?? "text"} value={f[k] ?? ""} onChange={set(k)} placeholder={ph} filter={o.filter} maxLength={o.maxLength} /></Field>;
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_22rem]">
      <div className="space-y-5">
        <Section title="Conteúdo">
          <Segmented value={type} onChange={setType} options={[{ value: "text", label: "Link / texto" }, { value: "pix", label: "Pix" }, { value: "wifi", label: "Wi-Fi" }, { value: "whatsapp", label: "WhatsApp" }, { value: "vcard", label: "Contato" }, { value: "email", label: "E-mail" }, { value: "tel", label: "Telefone" }, { value: "sms", label: "SMS" }]} />
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {type === "text" && <div className="sm:col-span-2"><TextArea value={f.text ?? ""} onChange={set("text")} rows={4} testId="qr-text" placeholder="https://seusite.com ou qualquer texto" /></div>}
            {type === "wifi" && <>{inp("ssid", "Nome da rede (SSID)")}{inp("pass", "Senha")}<Field label="Segurança" htmlFor="qr-enc" info="Tipo de proteção da rede. Quase todos os roteadores atuais usam WPA/WPA2/WPA3. Escolha WEP só em roteadores muito antigos e “Sem senha” para redes abertas. Confira nas configurações do roteador ou do Wi-Fi do celular."><Select id="qr-enc" value={f.enc ?? "WPA"} onChange={set("enc")} options={[{ value: "WPA", label: "WPA/WPA2/WPA3" }, { value: "WEP", label: "WEP" }, { value: "nopass", label: "Sem senha" }]} /></Field><div className="self-end"><Checkbox checked={f.hidden === "1"} onChange={(v) => set("hidden")(v ? "1" : "")} label="Rede oculta" /></div></>}
            {type === "whatsapp" && <>{inp("country", "País (DDI)", "55", { filter: "int", maxLength: 4, info: "Código do país, sem o +. Brasil é 55." })}{inp("phone", "Número com DDD", "11 91234-5678")}<div className="sm:col-span-2">{inp("msg", "Mensagem (opcional)")}</div></>}
            {type === "email" && <>{inp("to", "Para", "nome@exemplo.com")}{inp("subject", "Assunto")}<div className="sm:col-span-2">{inp("body", "Mensagem")}</div></>}
            {(type === "tel" || type === "sms") && <>{inp("phone", "Telefone", "+55 11 91234-5678")}{type === "sms" && inp("msg", "Mensagem")}</>}
            {type === "vcard" && <>{inp("first", "Nome")}{inp("last", "Sobrenome")}{inp("phone", "Celular")}{inp("email", "E-mail")}{inp("org", "Empresa")}{inp("url", "Site")}</>}
            {type === "pix" && <>{inp("key", "Chave Pix", "CPF, CNPJ, e-mail, celular (+55…) ou chave aleatória", { info: "A chave cadastrada no seu banco. Celular vai com +55 e DDD (ex.: +5511912345678); CPF e CNPJ só com números." })}{inp("name", "Nome do recebedor", "", { maxLength: 25, info: "Nome que aparece para quem paga. O padrão do Pix aceita até 25 caracteres; acentos e símbolos são removidos." })}{inp("city", "Cidade", "", { maxLength: 15, info: "Cidade do recebedor. O padrão do Pix aceita até 15 caracteres; acentos são removidos." })}{inp("amount", "Valor (opcional)", "0,00", { filter: pixAmount, info: "Valor em reais, com vírgula ou ponto para os centavos (ex.: 25,90). Deixe vazio para quem paga digitar o valor." })}{inp("txid", "Identificador (opcional)", "ex.: PEDIDO123", { filter: pixTxid, maxLength: 25, info: "Código para você reconhecer este pagamento no extrato (ex.: número do pedido). Só letras e números, sem espaços, acentos ou símbolos, até 25 caracteres. Vazio, o banco usa um identificador padrão." })}{inp("desc", "Descrição (opcional)", "", { maxLength: 50, info: "Mensagem curta para quem paga. Nem todos os bancos mostram essa descrição." })}</>}
          </div>
          {type === "pix" && <p className="mt-3 text-xs text-muted">Gera um Pix “copia e cola” estático, no padrão do Banco Central. Confira os dados no app do banco antes de divulgar.</p>}
        </Section>
        <Section title="Aparência">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Tamanho" htmlFor="qr-sz"><Range id="qr-sz" value={size} onChange={setSize} min={128} max={2048} step={64} format={(v) => `${v} px`} /></Field>
            <Field label="Correção de erros" htmlFor="qr-ecl" info="Quanto do QR Code pode ficar danificado, sujo ou coberto (por um logo, por exemplo) e ainda assim ser lido. Níveis maiores deixam o código mais denso. Para uso comum, Média é suficiente."><Select id="qr-ecl" value={ecl} onChange={setEcl} options={[{ value: "L", label: "Baixa (7%)" }, { value: "M", label: "Média (15%)" }, { value: "Q", label: "Alta (25%)" }, { value: "H", label: "Máxima (30%)" }]} /></Field>
            <Field label="Cor" htmlFor="qr-fg"><input id="qr-fg" type="color" className="h-10 w-full cursor-pointer rounded-lg border border-border bg-surface" value={fg} onChange={(e) => setFg(e.target.value)} /></Field>
            <Field label="Fundo" htmlFor="qr-bg"><input id="qr-bg" type="color" className="h-10 w-full cursor-pointer rounded-lg border border-border bg-surface" value={bg} onChange={(e) => setBg(e.target.value)} /></Field>
          </div>
        </Section>
      </div>
      <Section title="QR Code" className="self-start lg:sticky lg:top-20">
        <canvas ref={canvasRef} className="mx-auto aspect-square h-auto w-full max-w-[20rem] rounded-lg [image-rendering:pixelated]" data-testid="qr-canvas" />
        {err && <p role="alert" className="mt-2 text-sm text-danger">{err}</p>}
        <div className="mt-4 flex flex-wrap gap-2">
          <Button disabled={!value || !!err} onClick={async () => downloadBlob(await canvasBlob(canvasRef.current!), "qrcode.png")}><Download size={16} /> PNG</Button>
          <Button variant="secondary" disabled={!value || !!err} onClick={async () => { const Q = await import("qrcode"); downloadBlob(new Blob([await Q.toString(value, { type: "svg", width: size, margin: 2, color: { dark: fg, light: bg }, errorCorrectionLevel: ecl })], { type: "image/svg+xml" }), "qrcode.svg"); }}><Download size={16} /> SVG</Button>
          {type === "pix" && value && <CopyButton text={value} label="Copiar Pix copia e cola" />}
        </div>
      </Section>
    </div>
  );
}

// ───────────── Leitor de QR Code ─────────────
export function QrReader() {
  const [result, setResult] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [preview, setPreview] = useState("");
  const read = async (file: Blob) => {
    setErr(""); setResult(null);
    setPreview((p) => { if (p) URL.revokeObjectURL(p); return URL.createObjectURL(file); });
    try {
      const bmp = await createImageBitmap(file);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const BD = (window as any).BarcodeDetector;
      if (BD) {
        try { const r = await new BD({ formats: ["qr_code"] }).detect(bmp); if (r[0]) { setResult(r[0].rawValue); return; } } catch { /* cai para o jsQR */ }
      }
      const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
      const c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
      const ctx = c.getContext("2d")!; ctx.drawImage(bmp, 0, 0, c.width, c.height);
      const jsQR = (await import("jsqr")).default;
      const d = ctx.getImageData(0, 0, c.width, c.height);
      const r = jsQR(d.data, c.width, c.height, { inversionAttempts: "attemptBoth" });
      if (r) setResult(r.data); else setErr("Nenhum QR Code encontrado na imagem. Tente uma foto mais nítida, mais próxima e bem iluminada.");
    } catch { setErr("Não foi possível abrir a imagem."); }
  };
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => { const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith("image/")); if (f) void read(f); };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, []);
  const isUrl = result && /^https?:\/\//i.test(result);
  return (
    <div className="space-y-5">
      <Section title="Imagem com QR Code">
        <label className="flex cursor-pointer flex-col items-center gap-2 rounded-card border-2 border-dashed border-border p-8 text-center hover:border-brand">
          <Upload className="text-brand" /> <span className="font-medium">Escolha uma imagem ou foto</span>
          <span className="text-xs text-muted"><ClipboardPaste size={12} className="inline" /> Você também pode colar uma captura de tela (Ctrl+V)</span>
          <input type="file" accept="image/*" className="sr-only" data-testid="qr-file" onChange={(e) => { const f = e.target.files?.[0]; if (f) void read(f); }} />
        </label>
        {preview && <img src={preview} alt="Imagem enviada" className="mx-auto mt-4 max-h-64 rounded-lg" />}
        {err && <p role="alert" className="mt-3 text-sm text-danger">{err}</p>}
      </Section>
      {result !== null && (
        <OutputBox value={result} title="Conteúdo do QR Code" rows={4} extra={isUrl ? <a className="inline-flex items-center rounded-lg border border-border px-3 py-1.5 text-sm hover:border-brand" href={result} target="_blank" rel="noopener noreferrer nofollow">Abrir link</a> : undefined} />
      )}
    </div>
  );
}

// ───────────── Código de barras ─────────────
const barcodeFormats = [
  { value: "CODE128", label: "CODE 128 (texto livre)", ex: "MediaTools-123" },
  { value: "EAN13", label: "EAN-13 (produtos)", ex: "789123456789" },
  { value: "EAN8", label: "EAN-8", ex: "7891234" },
  { value: "UPC", label: "UPC-A", ex: "12345678901" },
  { value: "CODE39", label: "CODE 39", ex: "CODE39" },
  { value: "ITF14", label: "ITF-14 (caixas)", ex: "1789123456789" },
  { value: "ITF", label: "ITF (intercalado 2 de 5)", ex: "123456" },
  { value: "codabar", label: "Codabar", ex: "A12345B" },
  { value: "MSI", label: "MSI", ex: "123456" },
  { value: "pharmacode", label: "Pharmacode", ex: "1234" },
];
export function BarcodeGenerator() {
  const [fmt, setFmt] = useState("CODE128");
  const [v, setV] = useState("MediaTools-123");
  const [showText, setShowText] = useState(true);
  const [height, setHeight] = useState(100);
  const [width, setWidth] = useState(2);
  const [err, setErr] = useState("");
  const svgRef = useRef<SVGSVGElement>(null);
  useEffect(() => {
    import("jsbarcode").then(({ default: JsBarcode }) => {
      if (!svgRef.current) return;
      let ok = true;
      try {
        JsBarcode(svgRef.current, v || " ", { format: fmt, displayValue: showText, height, width, margin: 10, background: "#ffffff", lineColor: "#000000", valid: (x: boolean) => { ok = x; } });
      } catch { ok = false; }
      setErr(ok ? "" : `Valor inválido para ${barcodeFormats.find((f) => f.value === fmt)?.label}. Exemplo válido: ${barcodeFormats.find((f) => f.value === fmt)?.ex}`);
    });
  }, [fmt, v, showText, height, width]);
  const svgText = () => new XMLSerializer().serializeToString(svgRef.current!);
  return (
    <div className="space-y-5">
      <Section title="Código">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Tipo" htmlFor="bc-f" info="EAN-13 e EAN-8 são os códigos de produtos no varejo (EAN-13 é o mais comum no Brasil); UPC-A é o equivalente nos EUA. ITF-14 vai em caixas de transporte. CODE 128 aceita qualquer texto e serve para uso interno (estoque, etiquetas). CODE 39, Codabar, MSI e Pharmacode são padrões antigos ou de nicho."><Select id="bc-f" value={fmt} onChange={(x) => { setFmt(x); setV(barcodeFormats.find((f) => f.value === x)!.ex); }} options={barcodeFormats} /></Field>
          <Field label="Valor" htmlFor="bc-v" info={barcodeFilters[fmt]?.[1] ?? "Qualquer texto sem acentos."}><TextInput id="bc-v" value={v} onChange={setV} mono filter={barcodeFilters[fmt]?.[0]} /></Field>
          <Field label="Altura" htmlFor="bc-h"><Range id="bc-h" value={height} onChange={setHeight} min={30} max={250} format={(x) => `${x} px`} /></Field>
          <Field label="Largura das barras" htmlFor="bc-w" info="Espessura da barra mais fina, em pixels. Barras mais largas deixam o código maior e mais fácil de ler por leitores simples e em impressoras de baixa resolução."><Range id="bc-w" value={width} onChange={setWidth} min={1} max={5} format={(x) => `${x} px`} /></Field>
        </div>
        <div className="mt-3"><Checkbox checked={showText} onChange={setShowText} label="Mostrar o número embaixo" /></div>
        {(fmt === "EAN13" || fmt === "EAN8" || fmt === "UPC") && <p className="mt-2 text-xs text-muted">O último dígito (verificador) é calculado sozinho se você digitar um a menos.</p>}
      </Section>
      <Section title="Resultado">
        <div className="overflow-x-auto rounded-lg bg-white p-3 text-center"><svg ref={svgRef} className={`mx-auto h-auto max-h-64 max-w-full ${err ? "opacity-20" : ""}`} data-testid="barcode" /></div>
        {err && <p role="alert" className="mt-2 text-sm text-danger">{err}</p>}
        <div className="mt-4 flex flex-wrap gap-2">
          <Button disabled={!!err} onClick={async () => {
            const img = new Image(); img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText())}`; await img.decode();
            const c = document.createElement("canvas"); c.width = img.width * 2; c.height = img.height * 2; const ctx = c.getContext("2d")!; ctx.scale(2, 2); ctx.drawImage(img, 0, 0);
            downloadBlob(await canvasBlob(c), `codigo-de-barras-${v}.png`);
          }}><Download size={16} /> PNG</Button>
          <Button variant="secondary" disabled={!!err} onClick={() => downloadBlob(new Blob([svgText()], { type: "image/svg+xml" }), `codigo-de-barras-${v}.svg`)}><Download size={16} /> SVG</Button>
        </div>
      </Section>
    </div>
  );
}

// ───────────── Senhas ─────────────
const SETS = { upper: "ABCDEFGHIJKLMNOPQRSTUVWXYZ", lower: "abcdefghijklmnopqrstuvwxyz", digits: "0123456789", symbols: "!@#$%&*()-_=+[]{};:,.<>?/" };
export function PasswordGenerator() {
  const [len, setLen] = useState(16);
  const [o, setO] = useState({ upper: true, lower: true, digits: true, symbols: true, ambiguous: true });
  const [n, setN] = useState(5);
  const [seed, setSeed] = useState(0);
  const pw = useMemo(() => {
    const sets = (Object.keys(SETS) as (keyof typeof SETS)[]).filter((k) => o[k]).map((k) => o.ambiguous ? SETS[k].replace(/[Il1O0o|]/g, "") : SETS[k]);
    if (!sets.length) return { list: [] as string[], bits: 0 };
    const all = sets.join("");
    const list = Array.from({ length: n }, () => {
      const chars = sets.map((s) => s[randInt(s.length)]); // pelo menos um de cada tipo
      while (chars.length < len) chars.push(all[randInt(all.length)]);
      return shuffle(chars.slice(0, Math.max(len, 1))).join("");
    });
    return { list, bits: Math.round(len * Math.log2(all.length)) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [len, o, n, seed]);
  const strength = pw.bits >= 100 ? ["Muito forte", "bg-brand"] : pw.bits >= 70 ? ["Forte", "bg-brand"] : pw.bits >= 50 ? ["Razoável", "bg-warning"] : ["Fraca", "bg-danger"];
  const tog = (k: keyof typeof o) => (v: boolean) => setO({ ...o, [k]: v });
  return (
    <div className="space-y-5">
      <Section title="Opções">
        <Field label="Tamanho" htmlFor="pw-l"><Range id="pw-l" value={len} onChange={setLen} min={4} max={128} format={(v) => `${v} caracteres`} /></Field>
        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          <Checkbox checked={o.upper} onChange={tog("upper")} label="Letras maiúsculas (A-Z)" />
          <Checkbox checked={o.lower} onChange={tog("lower")} label="Letras minúsculas (a-z)" />
          <Checkbox checked={o.digits} onChange={tog("digits")} label="Números (0-9)" />
          <Checkbox checked={o.symbols} onChange={tog("symbols")} label="Símbolos (!@#$…)" />
          <Checkbox checked={o.ambiguous} onChange={tog("ambiguous")} label="Evitar caracteres parecidos (I, l, 1, O, 0)" />
        </div>
        <div className="mt-4 flex flex-wrap items-end gap-4"><Count value={n} onChange={setN} max={50} /><Button onClick={() => setSeed(seed + 1)}><RefreshCw size={16} /> Gerar novas</Button></div>
      </Section>
      {pw.list.length > 0 ? (
        <Section title="Senhas geradas" actions={<CopyButton text={pw.list.join("\n")} label="Copiar todas" />}>
          <div className="mb-4 flex items-center gap-3 text-sm"><span className={`h-2 w-24 rounded-full ${strength[1]}`} /><span>{strength[0]} · {pw.bits} bits de entropia</span></div>
          <ul className="space-y-2" data-testid="passwords">{pw.list.map((p, i) => <li key={i} className="flex items-center gap-3"><code className="min-w-0 flex-1 break-all rounded bg-surface-2 px-3 py-2 text-base">{p}</code><CopyButton text={p} /></li>)}</ul>
          <p className="mt-3 text-xs text-muted">Geradas no seu navegador com o gerador criptográfico do sistema. Nada é enviado pela internet.</p>
        </Section>
      ) : <p className="text-sm text-danger">Marque pelo menos um tipo de caractere.</p>}
    </div>
  );
}

// ───────────── CPF / CNPJ ─────────────
function DocGen({ kind }: { kind: "cpf" | "cnpj" }) {
  const [n, setN] = useState(1);
  const [mask, setMask] = useState(true);
  const [uf, setUf] = useState("");
  const [seed, setSeed] = useState(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const list = useMemo(() => Array.from({ length: n }, () => kind === "cpf" ? genCpf(uf || undefined, mask) : genCnpj(mask)), [n, mask, uf, seed, kind]);
  return (
    <div className="space-y-5">
      <Section title="Opções">
        <div className="flex flex-wrap items-end gap-4">
          <Count value={n} onChange={setN} />
          {kind === "cpf" && <Field label="Estado de emissão" htmlFor="cpf-uf"><Select id="cpf-uf" value={uf} onChange={setUf} options={[{ value: "", label: "Qualquer" }, ...UFS.map((u) => ({ value: u, label: u }))]} /></Field>}
          <Checkbox checked={mask} onChange={setMask} label="Com pontuação" />
          <Button onClick={() => setSeed(seed + 1)}><RefreshCw size={16} /> Gerar</Button>
        </div>
      </Section>
      <OutputBox value={list.join("\n")} title={`${kind.toUpperCase()}${n > 1 ? "s" : ""} gerado${n > 1 ? "s" : ""}`} mono rows={Math.min(12, Math.max(2, n))} file={`${kind}.txt`} />
      <p className="text-xs text-muted">Números válidos apenas no formato (dígitos verificadores corretos), gerados aleatoriamente para testar sistemas. Não pertencem a pessoas ou empresas reais conhecidas e não devem ser usados para cadastros verdadeiros.</p>
    </div>
  );
}
export const CpfGenerator = () => <DocGen kind="cpf" />;
export const CnpjGenerator = () => <DocGen kind="cnpj" />;

export function CpfCnpjValidator() {
  const [t, setT] = useState("");
  const rows = useMemo(() => t.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
    const d = l.replace(/\D/g, "");
    if (d.length === 11) return { v: l, kind: "CPF", ok: validCpf(d), extra: validCpf(d) ? `Região fiscal: ${cpfState(d)}` : "" };
    if (d.length === 14) return { v: l, kind: "CNPJ", ok: validCnpj(d), extra: validCnpj(d) ? (d.slice(8, 12) === "0001" ? "Matriz" : `Filial ${d.slice(8, 12)}`) : "" };
    return { v: l, kind: "?", ok: false, extra: "Não tem 11 (CPF) nem 14 (CNPJ) dígitos" };
  }), [t]);
  return (
    <div className="space-y-5">
      <Section title="CPF ou CNPJ (um por linha)"><TextArea value={t} onChange={setT} rows={6} mono testId="input" placeholder="123.456.789-09" /></Section>
      {rows.length > 0 && (
        <Section title="Resultado">
          <ul className="divide-y divide-border" data-testid="validation">
            {rows.map((r, i) => <li key={i} className="flex flex-wrap items-center gap-3 py-2"><code className="w-48">{r.v}</code><span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${r.ok ? "bg-brand/20 text-brand" : "bg-danger/20 text-danger"}`}>{r.kind} {r.ok ? "válido" : "inválido"}</span><span className="text-sm text-muted">{r.extra}</span></li>)}
          </ul>
          <p className="mt-3 text-xs text-muted">A validação confere os dígitos verificadores. Para saber se o CPF ou CNPJ existe e está regular, consulte a Receita Federal.</p>
        </Section>
      )}
    </div>
  );
}

const docKinds = [
  { value: "rg", label: "RG (padrão SP)", gen: () => genRg() },
  { value: "cnh", label: "CNH", gen: () => genCnh() },
  { value: "titulo", label: "Título de eleitor", gen: () => genTitulo() },
  { value: "pis", label: "PIS/PASEP/NIS", gen: () => genPis() },
  { value: "cns", label: "Cartão do SUS (CNS)", gen: () => genCns() },
  { value: "renavam", label: "RENAVAM", gen: () => genRenavam() },
  { value: "placa", label: "Placa Mercosul", gen: () => genPlaca(true) },
  { value: "placa-antiga", label: "Placa antiga", gen: () => genPlaca(false) },
];
export function DocumentGenerator() {
  const [kind, setKind] = useState("rg");
  const [n, setN] = useState(5);
  const [seed, setSeed] = useState(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const list = useMemo(() => Array.from({ length: n }, docKinds.find((k) => k.value === kind)!.gen), [kind, n, seed]);
  return (
    <div className="space-y-5">
      <Section title="Documento">
        <div className="flex flex-wrap items-end gap-4">
          <Field label="Tipo" htmlFor="dg-k"><Select id="dg-k" value={kind} onChange={setKind} options={docKinds} /></Field>
          <Count value={n} onChange={setN} />
          <Button onClick={() => setSeed(seed + 1)}><RefreshCw size={16} /> Gerar</Button>
        </div>
      </Section>
      <OutputBox value={list.join("\n")} title="Gerados" mono rows={Math.min(12, Math.max(3, n))} file={`${kind}.txt`} />
      <p className="text-xs text-muted">Números fictícios com dígitos verificadores corretos, para testar sistemas. Não use em cadastros reais.</p>
    </div>
  );
}

// ───────────── Pessoas fictícias ─────────────
const NOMES_M = ["Miguel", "Arthur", "Gael", "Heitor", "Theo", "Davi", "Gabriel", "Bernardo", "Samuel", "João", "Lucas", "Pedro", "Rafael", "Gustavo", "Matheus", "Felipe", "Bruno", "Thiago", "Eduardo", "Leonardo", "Rodrigo", "Diego", "André", "Carlos", "Marcelo", "Paulo", "Ricardo", "Vinícius", "Caio", "Enzo"];
const NOMES_F = ["Helena", "Alice", "Laura", "Maria", "Valentina", "Heloísa", "Sophia", "Isabella", "Manuela", "Júlia", "Luiza", "Lorena", "Lívia", "Giovanna", "Beatriz", "Mariana", "Camila", "Fernanda", "Amanda", "Larissa", "Letícia", "Gabriela", "Patrícia", "Juliana", "Aline", "Carolina", "Bianca", "Clara", "Cecília", "Yasmin"];
const SOBRENOMES = ["Silva", "Santos", "Oliveira", "Souza", "Rodrigues", "Ferreira", "Alves", "Pereira", "Lima", "Gomes", "Costa", "Ribeiro", "Martins", "Carvalho", "Almeida", "Lopes", "Soares", "Fernandes", "Vieira", "Barbosa", "Rocha", "Dias", "Nascimento", "Andrade", "Moreira", "Nunes", "Marques", "Machado", "Mendes", "Freitas", "Cardoso", "Ramos", "Teixeira", "Correia", "Moura", "Cavalcanti"];
const RUAS = ["Rua das Flores", "Avenida Brasil", "Rua São José", "Rua Sete de Setembro", "Avenida Getúlio Vargas", "Rua Tiradentes", "Rua XV de Novembro", "Rua Dom Pedro II", "Avenida Paulista", "Rua das Palmeiras", "Rua Santa Luzia", "Rua Rui Barbosa", "Travessa da Paz", "Alameda dos Ipês", "Rua Castro Alves"];
const BAIRROS = ["Centro", "Jardim América", "Vila Nova", "Boa Vista", "Santa Cruz", "São Pedro", "Bela Vista", "Jardim Primavera", "Industrial", "Parque das Árvores"];
const SIGNOS: [string, number][] = [["Capricórnio", 120], ["Aquário", 219], ["Peixes", 320], ["Áries", 420], ["Touro", 521], ["Gêmeos", 621], ["Câncer", 722], ["Leão", 823], ["Virgem", 923], ["Libra", 1023], ["Escorpião", 1122], ["Sagitário", 1222], ["Capricórnio", 1231]];
const slug = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]/g, "");
function person(sex: string, minAge: number, maxAge: number, uf: string) {
  const s = sex === "any" ? pick(["M", "F"]) : sex;
  const first = pick(s === "M" ? NOMES_M : NOMES_F);
  const last1 = pick(SOBRENOMES), last2 = pick(SOBRENOMES.filter((x) => x !== last1));
  const age = minAge + randInt(maxAge - minAge + 1);
  const now = new Date();
  const birth = new Date(now.getFullYear() - age - 1, now.getMonth(), now.getDate() + 1 + randInt(364));
  const md = (birth.getMonth() + 1) * 100 + birth.getDate();
  const st = uf || pick(UFS);
  const ddd = pick(DDD[st]);
  const p2 = (n: number) => String(n).padStart(2, "0");
  return {
    Nome: `${first} ${last1} ${last2}`, Sexo: s === "M" ? "Masculino" : "Feminino", Idade: String(age),
    Nascimento: `${p2(birth.getDate())}/${p2(birth.getMonth() + 1)}/${birth.getFullYear()}`, Signo: SIGNOS.find(([, x]) => md <= x)![0],
    CPF: genCpf(st), RG: genRg(), Email: `${slug(first)}.${slug(last2)}${randInt(100)}@exemplo.com.br`,
    Celular: `(${ddd}) 9${String(1000 + randInt(9000))}-${String(randInt(10000)).padStart(4, "0")}`,
    Endereço: `${pick(RUAS)}, ${1 + randInt(2500)}`, Bairro: pick(BAIRROS), Cidade: CAPITAL[st], Estado: st,
    CEP: `${String(10000 + randInt(89999))}-${String(randInt(1000)).padStart(3, "0")}`,
    Altura: `${(s === "M" ? 1.62 + randInt(30) / 100 : 1.52 + randInt(28) / 100).toFixed(2).replace(".", ",")} m`,
    Peso: `${s === "M" ? 60 + randInt(40) : 48 + randInt(35)} kg`, "Tipo sanguíneo": pick(["O+", "O+", "A+", "A+", "B+", "AB+", "O-", "A-", "B-", "AB-"]),
  };
}
export function PersonGenerator() {
  const [n, setN] = useState(1);
  const [sex, setSex] = useState("any");
  const [uf, setUf] = useState("");
  const [age, setAge] = useState([18, 60]);
  const [seed, setSeed] = useState(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const people = useMemo(() => Array.from({ length: n }, () => person(sex, Math.min(age[0], age[1]), Math.max(age[0], age[1]), uf)), [n, sex, uf, age, seed]);
  const json = JSON.stringify(people, null, 2);
  const csv = "\uFEFF" + [Object.keys(people[0]).join(";"), ...people.map((p) => Object.values(p).join(";"))].join("\r\n");
  return (
    <div className="space-y-5">
      <Section title="Opções">
        <div className="flex flex-wrap items-end gap-4">
          <Count value={n} onChange={setN} max={50} />
          <Field label="Sexo" htmlFor="pg-s"><Select id="pg-s" value={sex} onChange={setSex} options={[{ value: "any", label: "Qualquer" }, { value: "M", label: "Masculino" }, { value: "F", label: "Feminino" }]} /></Field>
          <Field label="Estado" htmlFor="pg-uf"><Select id="pg-uf" value={uf} onChange={setUf} options={[{ value: "", label: "Qualquer" }, ...UFS.map((u) => ({ value: u, label: u }))]} /></Field>
          <Field label="Idade de" htmlFor="pg-a1"><NumberInput id="pg-a1" min={0} max={100} value={age[0]} onChange={(v) => Number.isFinite(v) && setAge([Math.min(100, v), age[1]])} /></Field>
          <Field label="até" htmlFor="pg-a2"><NumberInput id="pg-a2" min={0} max={100} value={age[1]} onChange={(v) => Number.isFinite(v) && setAge([age[0], Math.min(100, v)])} /></Field>
          <Button onClick={() => setSeed(seed + 1)}><RefreshCw size={16} /> Gerar</Button>
        </div>
      </Section>
      <Section title={n > 1 ? `${n} pessoas` : "Pessoa"} actions={<div className="flex flex-wrap gap-2"><CopyButton text={json} label="Copiar JSON" /><DownloadText text={csv} name="pessoas.csv" label="Baixar CSV" type="text/csv" /></div>}>
        <div className="grid gap-4 md:grid-cols-2">
          {people.slice(0, 20).map((p, i) => (
            <dl key={i} className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-1 rounded-lg border border-border p-3 text-sm">
              {Object.entries(p).map(([k, v]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="break-all">{v}</dd></div>)}
            </dl>
          ))}
        </div>
        {n > 20 && <p className="mt-3 text-sm text-muted">Mostrando 20 de {n}. Baixe o CSV ou copie o JSON para ver todas.</p>}
      </Section>
      <p className="text-xs text-muted">Dados totalmente fictícios, combinados ao acaso, para testes de sistemas. Qualquer semelhança com pessoas reais é coincidência.</p>
    </div>
  );
}

// ───────────── Cartão de crédito (testes) ─────────────
const BRANDS = [
  { value: "visa", label: "Visa", pre: ["4"], len: 16 },
  { value: "master", label: "Mastercard", pre: ["51", "52", "53", "54", "55"], len: 16 },
  { value: "elo", label: "Elo", pre: ["636368", "438935", "504175", "451416", "636297"], len: 16 },
  { value: "amex", label: "American Express", pre: ["34", "37"], len: 15 },
  { value: "hiper", label: "Hipercard", pre: ["606282"], len: 16 },
  { value: "diners", label: "Diners Club", pre: ["36"], len: 14 },
];
export function CardGenerator() {
  const [brand, setBrand] = useState("visa");
  const [n, setN] = useState(3);
  const [seed, setSeed] = useState(0);
  const [check, setCheck] = useState("");
  const list = useMemo(() => {
    const b = BRANDS.find((x) => x.value === brand)!;
    const y = new Date().getFullYear();
    return Array.from({ length: n }, () => {
      const num = luhnComplete(pick(b.pre), b.len);
      return { num: num.replace(b.len === 15 ? /(\d{4})(\d{6})(\d{5})/ : /(\d{4})(?=\d)/g, b.len === 15 ? "$1 $2 $3" : "$1 "), val: `${String(1 + randInt(12)).padStart(2, "0")}/${y + 1 + randInt(5)}`, cvv: String(randInt(b.len === 15 ? 10000 : 1000)).padStart(b.len === 15 ? 4 : 3, "0") };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brand, n, seed]);
  return (
    <div className="space-y-5">
      <Section title="Opções">
        <div className="flex flex-wrap items-end gap-4">
          <Field label="Bandeira" htmlFor="cc-b" info="A bandeira define o início do número (ex.: Visa começa com 4, Mastercard com 51 a 55) e a quantidade de dígitos. Os números são fictícios: passam na validação de formato (Luhn), mas não funcionam para compras."><Select id="cc-b" value={brand} onChange={setBrand} options={BRANDS} /></Field>
          <Count value={n} onChange={setN} max={50} />
          <Button onClick={() => setSeed(seed + 1)}><RefreshCw size={16} /> Gerar</Button>
        </div>
      </Section>
      <Section title="Cartões de teste" actions={<CopyButton text={list.map((c) => `${c.num.replace(/ /g, "")};${c.val};${c.cvv}`).join("\n")} label="Copiar todos" />}>
        <ul className="divide-y divide-border">{list.map((c, i) => <li key={i} className="flex flex-wrap items-center gap-4 py-2 font-mono"><span className="flex-1">{c.num}</span><span className="text-muted">Val. {c.val}</span><span className="text-muted">CVV {c.cvv}</span><CopyButton text={c.num.replace(/ /g, "")} /></li>)}</ul>
        <p className="mt-3 text-xs text-muted">Números fictícios que só passam na verificação de formato (algoritmo de Luhn). Servem para testar formulários e lojas em modo de teste; não têm saldo nem conta e não funcionam em compras.</p>
      </Section>
      <Section title="Verificar um número (algoritmo de Luhn)">
        <TextInput value={check} onChange={setCheck} placeholder="Digite o número do cartão" mono filter={cardDigits} maxLength={23} />
        {check.replace(/\D/g, "").length >= 12 && <p className={`mt-2 text-sm ${luhnValid(check) ? "text-brand" : "text-danger"}`}>{luhnValid(check) ? "Formato válido." : "Formato inválido."}</p>}
      </Section>
    </div>
  );
}

// ───────────── Sorteador ─────────────
export function RandomPicker() {
  const [mode, setMode] = useState("num");
  const [min, setMin] = useState(1), [max, setMax] = useState(100), [qty, setQty] = useState(1);
  const [unique, setUnique] = useState(true), [sorted, setSorted] = useState(false);
  const [names, setNames] = useState(""), [teams, setTeams] = useState(2);
  const [res, setRes] = useState<string[] | string[][] | null>(null);
  const [err, setErr] = useState("");
  const draw = () => {
    setErr("");
    if (mode === "num") {
      const lo = Math.min(min, max), hi = Math.max(min, max), range = hi - lo + 1;
      if (unique && qty > range) { setErr(`Só existem ${range} números entre ${lo} e ${hi}.`); return; }
      let out: number[];
      if (unique) { const s = new Set<number>(); while (s.size < qty) s.add(lo + randInt(range)); out = [...s]; }
      else out = Array.from({ length: qty }, () => lo + randInt(range));
      if (sorted) out.sort((a, b) => a - b);
      setRes(out.map(String));
      return;
    }
    const list = names.split(/\r?\n|,/).map((x) => x.trim()).filter(Boolean);
    if (!list.length) { setErr("Digite os nomes, um por linha."); return; }
    if (mode === "names") { if (qty > list.length) { setErr(`A lista tem só ${list.length} nomes.`); return; } setRes(shuffle(list).slice(0, qty)); return; }
    const sh = shuffle(list); const g: string[][] = Array.from({ length: Math.max(1, Math.min(teams, sh.length)) }, () => []);
    sh.forEach((x, i) => g[i % g.length].push(x)); setRes(g);
  };
  return (
    <div className="space-y-5">
      <Section title="O que sortear">
        <Segmented value={mode} onChange={(v) => { setMode(v); setRes(null); }} options={[{ value: "num", label: "Números" }, { value: "names", label: "Nomes" }, { value: "teams", label: "Equipes" }]} />
        <div className="mt-4 flex flex-wrap items-end gap-4">
          {mode === "num" && <>
            <Field label="De" htmlFor="rp-min"><NumberInput id="rp-min" value={min} onChange={(v) => Number.isFinite(v) && setMin(v)} /></Field>
            <Field label="Até" htmlFor="rp-max"><NumberInput id="rp-max" value={max} onChange={(v) => Number.isFinite(v) && setMax(v)} /></Field>
            <Count value={qty} onChange={setQty} max={1000} />
            <div className="flex flex-col gap-1"><Checkbox checked={unique} onChange={setUnique} label="Sem repetir" /><Checkbox checked={sorted} onChange={setSorted} label="Em ordem crescente" /></div>
          </>}
          {mode !== "num" && <div className="w-full"><TextArea value={names} onChange={setNames} rows={6} placeholder="Um nome por linha" testId="names" /></div>}
          {mode === "names" && <Count value={qty} onChange={setQty} max={1000} />}
          {mode === "teams" && <Field label="Número de equipes" htmlFor="rp-t"><NumberInput id="rp-t" min={2} max={100} value={teams} onChange={(v) => Number.isFinite(v) && setTeams(Math.min(100, v))} /></Field>}
          <Button size="lg" onClick={draw} data-testid="draw">Sortear</Button>
        </div>
        {err && <p role="alert" className="mt-3 text-sm text-danger">{err}</p>}
      </Section>
      {res && (
        <Section title="Resultado" actions={<CopyButton text={Array.isArray(res[0]) ? (res as string[][]).map((g, i) => `Equipe ${i + 1}: ${g.join(", ")}`).join("\n") : (res as string[]).join(", ")} />}>
          {Array.isArray(res[0]) ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{(res as string[][]).map((g, i) => <div key={i} className="rounded-lg border border-border p-3"><p className="mb-2 font-semibold text-brand">Equipe {i + 1}</p><ul className="text-sm">{g.map((x) => <li key={x}>{x}</li>)}</ul></div>)}</div>
          ) : (
            <div className="flex flex-wrap gap-2" data-testid="result">{(res as string[]).map((x, i) => <span key={i} className={`rounded-lg bg-surface-2 px-4 py-2 font-bold ${res.length === 1 ? "text-4xl" : "text-lg"}`}>{x}</span>)}</div>
          )}
          <p className="mt-3 text-xs text-muted">Sorteio feito com o gerador criptográfico do navegador em {new Date().toLocaleString("pt-BR")}.</p>
        </Section>
      )}
    </div>
  );
}

// ───────────── UUID ─────────────
export function UuidGenerator() {
  const [n, setN] = useState(5);
  const [upper, setUpper] = useState(false);
  const [hyph, setHyph] = useState(true);
  const [ver, setVer] = useState("4");
  const [seed, setSeed] = useState(0);
  const list = useMemo(() => Array.from({ length: n }, () => {
    let u: string;
    if (ver === "7") {
      const b = crypto.getRandomValues(new Uint8Array(16));
      const ts = BigInt(Date.now());
      for (let i = 0; i < 6; i++) b[i] = Number((ts >> BigInt(8 * (5 - i))) & 0xffn);
      b[6] = (b[6] & 0x0f) | 0x70; b[8] = (b[8] & 0x3f) | 0x80;
      const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
      u = `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
    } else u = crypto.randomUUID();
    if (!hyph) u = u.replace(/-/g, "");
    return upper ? u.toUpperCase() : u;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [n, upper, hyph, ver, seed]);
  return (
    <div className="space-y-5">
      <Section title="Opções">
        <div className="flex flex-wrap items-end gap-4">
          <Count value={n} onChange={setN} max={1000} />
          <Segmented value={ver} onChange={setVer} options={[{ value: "4", label: "Versão 4 (aleatório)" }, { value: "7", label: "Versão 7 (ordenável por data)" }]} />
          <Checkbox checked={upper} onChange={setUpper} label="Maiúsculas" /><Checkbox checked={hyph} onChange={setHyph} label="Com hífens" />
          <Button onClick={() => setSeed(seed + 1)}><RefreshCw size={16} /> Gerar</Button>
        </div>
      </Section>
      <OutputBox value={list.join("\n")} title="UUIDs" mono rows={Math.min(14, Math.max(3, n))} file="uuids.txt" />
    </div>
  );
}

// ───────────── Link do WhatsApp ─────────────
export function WhatsappLink() {
  const [ddi, setDdi] = useState("55"), [phone, setPhone] = useState(""), [msg, setMsg] = useState("");
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const num = (ddi + phone).replace(/\D/g, "");
  const link = phone.replace(/\D/g, "").length >= 8 ? `https://wa.me/${num}${msg ? `?text=${encodeURIComponent(msg)}` : ""}` : "";
  useEffect(() => { if (link && canvasRef.current) import("qrcode").then((Q) => Q.toCanvas(canvasRef.current!, link, { width: 240, margin: 1 })); }, [link]);
  const local = phone.replace(/\D/g, "");
  return (
    <div className="space-y-5">
      <Section title="Seu número">
        <div className="grid gap-4 sm:grid-cols-[6rem_1fr]">
          <Field label="DDI" htmlFor="wa-ddi" info="Código do país, sem o +. Brasil é 55."><TextInput id="wa-ddi" value={ddi} onChange={setDdi} filter="int" maxLength={4} /></Field>
          <Field label="Celular com DDD" htmlFor="wa-ph"><TextInput id="wa-ph" value={phone} onChange={setPhone} placeholder="11 91234-5678" inputMode="tel" filter={phoneChars} maxLength={20} /></Field>
        </div>
        <div className="mt-4"><Field label="Mensagem pronta (opcional)" htmlFor="wa-m"><TextArea id="wa-m" value={msg} onChange={setMsg} rows={3} placeholder="Olá! Vim pelo site e gostaria de…" /></Field></div>
        {ddi === "55" && local.length > 0 && local.length !== 10 && local.length !== 11 && <p className="mt-2 text-sm text-warning">Números do Brasil têm DDD + 8 ou 9 dígitos.</p>}
      </Section>
      {link && (
        <Section title="Seu link">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
            <div className="min-w-0 flex-1 space-y-3">
              <code className="block break-all rounded bg-surface-2 px-3 py-2" data-testid="output-value">{link}</code>
              <div className="flex flex-wrap gap-2"><CopyButton text={link} label="Copiar link" /><a href={link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center rounded-lg border border-border px-3 py-1.5 text-sm hover:border-brand">Testar</a>
                <Button variant="secondary" size="sm" onClick={async () => downloadBlob(await canvasBlob(canvasRef.current!), "whatsapp-qrcode.png")}><Download size={15} /> QR Code</Button></div>
            </div>
            <canvas ref={canvasRef} className="rounded-lg" />
          </div>
        </Section>
      )}
    </div>
  );
}

// ───────────── Cores ─────────────
type RGB = [number, number, number];
const toHex = (c: RGB) => "#" + c.map((x) => Math.round(x).toString(16).padStart(2, "0")).join("");
const fromHex = (h: string): RGB | null => { const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(h.trim()); if (!m) return null; let s = m[1]; if (s.length === 3) s = [...s].map((x) => x + x).join(""); return [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16)) as RGB; };
function rgbToHsl([r, g, b]: RGB): RGB { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b); let h = 0, s = 0; const l = (mx + mn) / 2; if (mx !== mn) { const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; } return [h, s * 100, l * 100]; }
function hslToRgb([h, s, l]: RGB): RGB { s /= 100; l /= 100; const k = (n: number) => (n + h / 30) % 12; const a = s * Math.min(l, 1 - l); const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)); return [f(0) * 255, f(8) * 255, f(4) * 255]; }
const lum = (c: RGB) => { const [r, g, b] = c.map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a: RGB, b: RGB) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
function Swatch({ c, label }: { c: RGB; label?: string }) {
  const h = toHex(c);
  return <button type="button" onClick={() => navigator.clipboard?.writeText(h)} title="Clique para copiar" className="group flex flex-col overflow-hidden rounded-lg border border-border text-left"><span className="h-14 w-full" style={{ background: h }} /><span className="px-2 py-1 font-mono text-xs">{h}{label && <span className="block text-[10px] text-muted">{label}</span>}</span></button>;
}
export function ColorTool() {
  const [hex, setHex] = useState("#2ee6a6");
  const rgb = fromHex(hex) ?? [0, 0, 0];
  const hsl = rgbToHsl(rgb);
  const k = 1 - Math.max(...rgb) / 255;
  const cmyk = k === 1 ? [0, 0, 0, 100] : [...rgb.map((x) => ((1 - x / 255 - k) / (1 - k)) * 100), k * 100];
  const rot = (d: number) => hslToRgb([(hsl[0] + d + 360) % 360, hsl[1], hsl[2]]);
  const formats = [["HEX", hex.toUpperCase()], ["RGB", `rgb(${rgb.join(", ")})`], ["HSL", `hsl(${Math.round(hsl[0])}, ${Math.round(hsl[1])}%, ${Math.round(hsl[2])}%)`], ["CMYK", `${cmyk.map((x) => Math.round(x)).join("%, ")}%`]];
  const cw = contrast(rgb, [255, 255, 255]), cb = contrast(rgb, [0, 0, 0]);
  return (
    <div className="space-y-5">
      <Section title="Cor">
        <div className="flex flex-wrap items-center gap-4">
          <input type="color" value={fromHex(hex) ? toHex(rgb) : "#000000"} onChange={(e) => setHex(e.target.value)} className="h-20 w-28 cursor-pointer rounded-lg border border-border bg-surface" aria-label="Escolher cor" />
          <Field label="HEX" htmlFor="ct-h"><TextInput id="ct-h" value={hex} onChange={setHex} mono filter={hexColor} maxLength={7} /></Field>
          <Button variant="secondary" onClick={() => setHex(toHex(hslToRgb([randInt(360), 50 + randInt(40), 35 + randInt(30)])))}><RefreshCw size={16} /> Cor aleatória</Button>
        </div>
        <ul className="mt-4 grid gap-2 sm:grid-cols-2">{formats.map(([k, v]) => <li key={k} className="flex items-center gap-2"><span className="w-12 text-sm text-muted">{k}</span><code className="flex-1 rounded bg-surface-2 px-2 py-1 text-sm">{v}</code><CopyButton text={v} /></li>)}</ul>
      </Section>
      <Section title="Contraste (acessibilidade)">
        <div className="grid gap-3 sm:grid-cols-2">
          {([["Texto branco", "#fff", cw], ["Texto preto", "#000", cb]] as const).map(([l, fgc, ratio]) => <div key={l} className="rounded-lg p-4" style={{ background: toHex(rgb), color: fgc }}><p className="font-semibold">{l}</p><p className="text-sm">{ratio.toFixed(2)}:1 · {ratio >= 7 ? "AAA" : ratio >= 4.5 ? "AA" : ratio >= 3 ? "AA só para texto grande" : "Insuficiente"}</p></div>)}
        </div>
      </Section>
      <Section title="Tons">
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6 lg:grid-cols-11">{Array.from({ length: 11 }, (_, i) => <Swatch key={i} c={hslToRgb([hsl[0], hsl[1], 95 - i * 9])} />)}</div>
      </Section>
      <Section title="Combinações">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          <Swatch c={rot(180)} label="Complementar" /><Swatch c={rot(-30)} label="Análoga" /><Swatch c={rot(30)} label="Análoga" /><Swatch c={rot(120)} label="Tríade" /><Swatch c={rot(240)} label="Tríade" /><Swatch c={rot(150)} label="Complementar dividida" />
        </div>
      </Section>
    </div>
  );
}

