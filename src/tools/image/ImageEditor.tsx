"use client";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Crop, Download, FlipHorizontal2, FlipVertical2, ImagePlus, Redo2, RotateCcw, RotateCw, Undo2 } from "lucide-react";
import { FileDropzone } from "@/components/tool/FileDropzone";
import { Section } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Checkbox, Field, NumberInput, Range, Segmented, Select } from "@/components/ui/Fields";
import { decodeImage, encodeImage, imageExt } from "@/lib/image/codec";
import { takePendingImage } from "@/lib/image/handoff";
import { downloadBlob } from "@/lib/files";
import { baseName, formatBytes } from "@/lib/format";
import { toUserMessage } from "@/lib/errors";

const HISTORY_MAX = 25;

const ADJ = [
  { key: "brightness", label: "Brilho", min: 0, max: 200, def: 100, unit: "%" },
  { key: "contrast", label: "Contraste", min: 0, max: 200, def: 100, unit: "%" },
  { key: "saturate", label: "Saturação", min: 0, max: 300, def: 100, unit: "%" },
  { key: "blur", label: "Desfoque", min: 0, max: 20, def: 0, unit: "px" },
  { key: "grayscale", label: "Preto e branco", min: 0, max: 100, def: 0, unit: "%" },
  { key: "sepia", label: "Sépia", min: 0, max: 100, def: 0, unit: "%" },
] as const;
type AdjKey = (typeof ADJ)[number]["key"];
type Adjust = Record<AdjKey, number>;
const DEFAULT_ADJ = Object.fromEntries(ADJ.map((a) => [a.key, a.def])) as Adjust;
const filterString = (a: Adjust) =>
  ADJ.filter((d) => a[d.key] !== d.def).map((d) => (d.key === "blur" ? `blur(${a.blur}px)` : `${d.key}(${a[d.key]}%)`)).join(" ");

type RatioKey = "free" | "1" | "16:9" | "9:16" | "4:3";
const RATIOS: Record<RatioKey, number | null> = { free: null, "1": 1, "16:9": 16 / 9, "9:16": 9 / 16, "4:3": 4 / 3 };
interface Rect { x: number; y: number; w: number; h: number }

const FONTS = [
  { value: "Impact, 'Arial Black', sans-serif", label: "Impact" },
  { value: "Arial, Helvetica, sans-serif", label: "Arial" },
  { value: "'Segoe UI', Roboto, sans-serif", label: "Sans" },
  { value: "Georgia, 'Times New Roman', serif", label: "Georgia" },
  { value: "'Courier New', monospace", label: "Courier" },
];

type OutFmt = "png" | "jpg" | "webp";

function newCanvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  return c;
}
function copyOf(src: HTMLCanvasElement) {
  const c = newCanvas(src.width, src.height);
  c.getContext("2d")!.drawImage(src, 0, 0);
  return c;
}
function fitRatio(c: Rect, r: number | null, bw: number, bh: number): Rect {
  if (!r) return c;
  let w = c.w, h = w / r;
  if (h > bh) { h = bh; w = h * r; }
  if (w > bw) { w = bw; h = w / r; }
  return { x: Math.min(Math.max(0, c.x + (c.w - w) / 2), bw - w), y: Math.min(Math.max(0, c.y + (c.h - h) / 2), bh - h), w, h };
}

/** Editor de imagens simples: recortar, girar, espelhar, redimensionar, ajustes, texto, desfazer e exportar. */
export default function ImageEditor() {
  const cvRef = useRef<HTMLCanvasElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const undoRef = useRef<HTMLCanvasElement[]>([]);
  const redoRef = useRef<HTMLCanvasElement[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [rev, setRev] = useState(0); // muda a cada edição do canvas
  const [dims, setDims] = useState({ w: 0, h: 0 });
  const [, setViewport] = useState(0); // re-renderiza ao redimensionar a janela
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<null | "crop" | "text">(null);
  const [ratio, setRatio] = useState<RatioKey>("free");
  const [crop, setCrop] = useState<Rect | null>(null);
  const [adj, setAdj] = useState<Adjust>(DEFAULT_ADJ);
  const [text, setText] = useState("");
  const [font, setFont] = useState(FONTS[0].value);
  const [size, setSize] = useState(64);
  const [color, setColor] = useState("#ffffff");
  const [stroke, setStroke] = useState("#000000");
  const [strokeW, setStrokeW] = useState(4);
  const [bold, setBold] = useState(true);
  const [textPos, setTextPos] = useState({ x: 0, y: 0 });
  const [rw, setRw] = useState(0);
  const [rh, setRh] = useState(0);
  const [lock, setLock] = useState(true);
  const [name, setName] = useState("imagem-editada");
  const [fmt, setFmt] = useState<OutFmt>("png");
  const [quality, setQuality] = useState(92);
  const [estimate, setEstimate] = useState<number | null>(null);

  const cv = () => cvRef.current!;
  const box = () => cv().getBoundingClientRect();
  /** Pixels da imagem por pixel exibido na tela */
  const scale = () => (cvRef.current && box().width ? cv().width / box().width : 1);

  const sync = () => {
    const c = cv();
    setDims({ w: c.width, h: c.height }); setRw(c.width); setRh(c.height);
    setRev((r) => r + 1);
  };
  const restore = (src: HTMLCanvasElement) => {
    const c = cv();
    c.width = src.width; c.height = src.height;
    c.getContext("2d")!.drawImage(src, 0, 0);
  };
  /** Edição destrutiva com histórico: fn recebe uma cópia da imagem atual e devolve a nova. */
  const commit = (fn: (src: HTMLCanvasElement) => HTMLCanvasElement) => {
    undoRef.current.push(copyOf(cv()));
    if (undoRef.current.length > HISTORY_MAX) undoRef.current.shift();
    redoRef.current = [];
    restore(fn(copyOf(cv())));
    sync();
  };
  const endMode = () => { setMode(null); setCrop(null); setText(""); };
  const undo = () => { if (!undoRef.current.length) return; endMode(); redoRef.current.push(copyOf(cv())); restore(undoRef.current.pop()!); sync(); };
  const redo = () => { if (!redoRef.current.length) return; endMode(); undoRef.current.push(copyOf(cv())); restore(redoRef.current.pop()!); sync(); };

  const open = async (blob: Blob, fileName: string) => {
    setError(null);
    try {
      const d = await decodeImage(blob, fileName);
      const c = cv();
      c.width = d.width; c.height = d.height;
      c.getContext("2d")!.drawImage(d.bitmap, 0, 0);
      if ("close" in d.bitmap) d.bitmap.close();
      undoRef.current = []; redoRef.current = [];
      setName(`${baseName(fileName)}-editada`);
      setAdj(DEFAULT_ADJ); endMode(); setLoaded(true); sync();
    } catch (e) {
      setError(toUserMessage(e));
    }
  };

  // Imagem vinda de outra ferramenta (ex.: "Editar" no extrator de frames)
  useEffect(() => {
    const p = takePendingImage();
    if (p) void open(p.blob, p.name);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Atalhos, colar com Ctrl+V e redimensionamento da janela (sempre com o estado atual)
  const handlers = useRef({ key: (_e: KeyboardEvent) => {}, paste: (_e: ClipboardEvent) => {} });
  handlers.current.key = (e) => {
    if (!loaded || /^(INPUT|SELECT|TEXTAREA)$/.test((document.activeElement as HTMLElement | null)?.tagName ?? "")) return;
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === "z" && !e.shiftKey) { e.preventDefault(); undo(); }
    else if ((e.ctrlKey || e.metaKey) && (k === "y" || (k === "z" && e.shiftKey))) { e.preventDefault(); redo(); }
    else if (e.key === "Escape") endMode();
    else if (e.key === "Enter" && mode === "crop") applyCrop();
  };
  handlers.current.paste = (e) => {
    const item = Array.from(e.clipboardData?.items ?? []).find((i) => i.type.startsWith("image/"));
    const f = item?.getAsFile();
    if (f) { e.preventDefault(); void open(f, "colada.png"); }
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => handlers.current.key(e);
    const paste = (e: ClipboardEvent) => handlers.current.paste(e);
    const resize = () => { setCrop(null); setMode((m) => (m === "crop" ? null : m)); setViewport((v) => v + 1); };
    window.addEventListener("keydown", key);
    window.addEventListener("paste", paste);
    window.addEventListener("resize", resize);
    return () => { window.removeEventListener("keydown", key); window.removeEventListener("paste", paste); window.removeEventListener("resize", resize); };
  }, []);

  // ── Girar / espelhar / redimensionar ──
  const rotate = (dir: 1 | -1) => {
    endMode();
    commit((src) => {
      const c = newCanvas(src.height, src.width), x = c.getContext("2d")!;
      x.translate(c.width / 2, c.height / 2); x.rotate((dir * Math.PI) / 2); x.drawImage(src, -src.width / 2, -src.height / 2);
      return c;
    });
  };
  const flip = (horizontal: boolean) => {
    endMode();
    commit((src) => {
      const c = newCanvas(src.width, src.height), x = c.getContext("2d")!;
      x.translate(horizontal ? c.width : 0, horizontal ? 0 : c.height); x.scale(horizontal ? -1 : 1, horizontal ? 1 : -1); x.drawImage(src, 0, 0);
      return c;
    });
  };
  const changeW = (v: number) => { setRw(v); if (lock && v > 0) setRh(Math.max(1, Math.round((v * dims.h) / dims.w))); };
  const changeH = (v: number) => { setRh(v); if (lock && v > 0) setRw(Math.max(1, Math.round((v * dims.w) / dims.h))); };
  const resizeOk = rw >= 1 && rh >= 1 && rw <= 16384 && rh <= 16384;
  const resize = () => {
    const w = Math.round(rw), h = Math.round(rh);
    if (!resizeOk || (w === dims.w && h === dims.h)) return;
    endMode();
    commit((src) => {
      let cur = src; // reduções em etapas mantêm a nitidez
      while (cur.width / 2 >= w && cur.height / 2 >= h) {
        const half = newCanvas(Math.round(cur.width / 2), Math.round(cur.height / 2)), x = half.getContext("2d")!;
        x.imageSmoothingQuality = "high"; x.drawImage(cur, 0, 0, half.width, half.height); cur = half;
      }
      const c = newCanvas(w, h), x = c.getContext("2d")!;
      x.imageSmoothingQuality = "high"; x.drawImage(cur, 0, 0, w, h);
      return c;
    });
  };

  // ── Ajustes ──
  const filter = filterString(adj);
  const applyAdjust = () => {
    if (!filter) return;
    commit((src) => { const c = newCanvas(src.width, src.height), x = c.getContext("2d")!; x.filter = filter; x.drawImage(src, 0, 0); return c; });
    setAdj(DEFAULT_ADJ);
  };

  // ── Recorte ──
  const startCrop = () => {
    if (mode === "crop") { endMode(); return; }
    endMode();
    const b = box();
    setCrop(fitRatio({ x: b.width * 0.1, y: b.height * 0.1, w: b.width * 0.8, h: b.height * 0.8 }, RATIOS[ratio], b.width, b.height));
    setMode("crop");
  };
  const changeRatio = (r: RatioKey) => {
    setRatio(r);
    if (crop) { const b = box(); setCrop(fitRatio(crop, RATIOS[r], b.width, b.height)); }
  };
  const onCropDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!crop) return;
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const handle = (e.target as HTMLElement).dataset.h ?? null;
    const start = { px: e.clientX, py: e.clientY, ...crop };
    const b = box(), r = RATIOS[ratio], MIN = 16;
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - start.px, dy = ev.clientY - start.py;
      let { x, y, w, h } = start;
      if (!handle) {
        x = Math.min(Math.max(0, x + dx), b.width - w); y = Math.min(Math.max(0, y + dy), b.height - h);
      } else {
        const left = handle.includes("w"), top = handle.includes("n");
        let nx = left ? Math.min(Math.max(0, x + dx), x + w - MIN) : x;
        let ny = top ? Math.min(Math.max(0, y + dy), y + h - MIN) : y;
        let nw = left ? x + w - nx : Math.min(Math.max(MIN, w + dx), b.width - x);
        let nh = top ? y + h - ny : Math.min(Math.max(MIN, h + dy), b.height - y);
        if (r) { // mantém a proporção pela largura, sem sair da imagem
          nh = nw / r;
          if (top) ny = y + h - nh;
          if (ny < 0 || ny + nh > b.height) { nh = top ? y + h : b.height - y; nw = nh * r; if (left) nx = x + w - nw; if (top) ny = y + h - nh; }
        }
        x = nx; y = ny; w = nw; h = nh;
      }
      setCrop({ x, y, w, h });
    };
    const up = () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
  };
  const applyCrop = () => {
    if (mode !== "crop" || !crop) return;
    const s = scale();
    const sx = Math.round(crop.x * s), sy = Math.round(crop.y * s);
    const sw = Math.min(cv().width - sx, Math.round(crop.w * s)), sh = Math.min(cv().height - sy, Math.round(crop.h * s));
    endMode();
    if (sw < 1 || sh < 1) return;
    commit((src) => { const c = newCanvas(sw, sh); c.getContext("2d")!.drawImage(src, sx, sy, sw, sh, 0, 0, sw, sh); return c; });
  };

  // ── Texto ──
  const changeText = (v: string) => {
    if (v && mode !== "text") {
      setCrop(null); setMode("text");
      const b = box();
      setTextPos({ x: b.width * 0.05, y: b.height * 0.05 });
    } else if (!v && mode === "text") setMode(null);
    setText(v);
  };
  const onTextDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const start = { px: e.clientX, py: e.clientY, ...textPos };
    const move = (ev: PointerEvent) => setTextPos({ x: start.x + ev.clientX - start.px, y: start.y + ev.clientY - start.py });
    const up = () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
  };
  const textSize = Math.max(8, size || 64), textStroke = Math.max(0, strokeW || 0);
  const applyText = () => {
    if (mode !== "text" || !text) return;
    const s = scale(), x0 = textPos.x * s, y0 = textPos.y * s, st = { text, font, size: textSize, color, stroke, strokeW: textStroke, bold };
    endMode();
    commit((src) => {
      const c = copyOf(src), x = c.getContext("2d")!;
      x.font = `${st.bold ? "700" : "400"} ${st.size}px ${st.font}`;
      x.textBaseline = "top"; x.lineJoin = "round";
      // Compensa a diferença entre o topo da caixa na tela (line-height 1.15) e o topo do texto no canvas
      const m = x.measureText(st.text);
      const ascent = m.fontBoundingBoxAscent ?? st.size * 0.8, descent = m.fontBoundingBoxDescent ?? st.size * 0.2;
      const y = y0 + (st.size * 1.15 - (ascent + descent)) / 2;
      if (st.strokeW) { x.strokeStyle = st.stroke; x.lineWidth = st.strokeW * 2; x.strokeText(st.text, x0, y); }
      x.fillStyle = st.color; x.fillText(st.text, x0, y);
      return c;
    });
  };

  // ── Exportar ──
  useEffect(() => {
    if (!loaded) return;
    const t = setTimeout(() => {
      encodeImage(cv(), fmt, quality).then((b) => setEstimate(b.size)).catch(() => setEstimate(null));
    }, 300);
    return () => clearTimeout(t);
  }, [loaded, rev, fmt, quality]);
  const save = async () => {
    setError(null);
    try {
      if (mode === "text") applyText();
      else if (mode === "crop") applyCrop();
      if (filter) applyAdjust();
      const blob = await encodeImage(cv(), fmt, quality);
      downloadBlob(blob, `${(name.trim() || "imagem").replace(/[\\/:*?"<>|]/g, "_")}.${imageExt(fmt)}`);
    } catch (e) {
      setError(toUserMessage(e));
    }
  };

  const s = loaded ? scale() : 1;
  const previewFilter = filter.replace(/blur\((\d+)px\)/, (_, v) => `blur(${(Number(v) / s).toFixed(2)}px)`);

  return (
    <>
      {!loaded && (
        <Section title="1. Imagem">
          <FileDropzone kind="image" files={[]} onFiles={(f) => f[0] && open(f[0], f[0].name)} label="Arraste uma imagem, clique para escolher ou cole com Ctrl+V" />
        </Section>
      )}
      <input ref={fileRef} type="file" accept="image/*" hidden data-testid="editor-file"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) void open(f, f.name); e.target.value = ""; }} />
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}

      <div className={loaded ? "grid items-start gap-5 lg:grid-cols-[300px_1fr]" : "hidden"}>
        <div className="space-y-4 lg:order-none order-2">
          <Section title="Imagem">
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" onClick={undo} disabled={!undoRef.current.length} title="Desfazer (Ctrl+Z)"><Undo2 size={16} /> Desfazer</Button>
              <Button variant="secondary" size="sm" onClick={redo} disabled={!redoRef.current.length} title="Refazer (Ctrl+Y)"><Redo2 size={16} /> Refazer</Button>
              <Button variant="secondary" size="sm" onClick={() => fileRef.current?.click()}><ImagePlus size={16} /> Abrir outra</Button>
            </div>
            <p className="mt-3 text-xs text-muted" data-testid="editor-dims">
              {dims.w} × {dims.h} px{mode === "crop" && crop ? ` · recorte: ${Math.round(crop.w * s)} × ${Math.round(crop.h * s)} px` : ""}
            </p>
          </Section>

          <Section title="Transformar">
            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" size="sm" onClick={() => rotate(-1)}><RotateCcw size={16} /> 90°</Button>
              <Button variant="secondary" size="sm" onClick={() => rotate(1)} aria-label="Girar 90° à direita"><RotateCw size={16} /> 90°</Button>
              <Button variant="secondary" size="sm" onClick={() => flip(true)}><FlipHorizontal2 size={16} /> Espelhar</Button>
              <Button variant="secondary" size="sm" onClick={() => flip(false)}><FlipVertical2 size={16} /> Inverter</Button>
            </div>
            <Button variant={mode === "crop" ? "primary" : "secondary"} size="sm" className="mt-2 w-full" onClick={startCrop}><Crop size={16} /> Recortar</Button>
            {mode === "crop" && (
              <div className="mt-3 space-y-3">
                <Segmented value={ratio} onChange={changeRatio} ariaLabel="Proporção do recorte"
                  options={[{ value: "free", label: "Livre" }, { value: "1", label: "1:1" }, { value: "16:9", label: "16:9" }, { value: "9:16", label: "9:16" }, { value: "4:3", label: "4:3" }]} />
                <div className="flex gap-2">
                  <Button size="sm" onClick={applyCrop}>Aplicar recorte</Button>
                  <Button variant="secondary" size="sm" onClick={endMode}>Cancelar</Button>
                </div>
              </div>
            )}
            <div className="mt-4 grid grid-cols-2 gap-3">
              <Field label="Largura" htmlFor="ed-w"><NumberInput id="ed-w" value={rw} onChange={changeW} min={1} max={16384} /></Field>
              <Field label="Altura" htmlFor="ed-h"><NumberInput id="ed-h" value={rh} onChange={changeH} min={1} max={16384} /></Field>
            </div>
            <div className="mt-2"><Checkbox checked={lock} onChange={setLock} label="Manter proporção" /></div>
            <Button variant="secondary" size="sm" className="mt-2 w-full" onClick={resize} disabled={!resizeOk}>Redimensionar</Button>
          </Section>

          <Section title="Ajustes">
            <div className="space-y-2">
              {ADJ.map((a) => (
                <Field key={a.key} label={a.label} htmlFor={`ed-${a.key}`}>
                  <Range id={`ed-${a.key}`} value={adj[a.key]} min={a.min} max={a.max} format={(v) => `${v}${a.unit}`}
                    onChange={(v) => setAdj((p) => ({ ...p, [a.key]: v }))} />
                </Field>
              ))}
            </div>
            <div className="mt-3 flex gap-2">
              <Button size="sm" onClick={applyAdjust} disabled={!filter}>Aplicar ajustes</Button>
              <Button variant="secondary" size="sm" onClick={() => setAdj(DEFAULT_ADJ)} disabled={!filter}>Zerar</Button>
            </div>
          </Section>

          <Section title="Texto">
            <div className="space-y-3">
              <input className="field" placeholder="Digite o texto…" value={text} onChange={(e) => changeText(e.target.value)} aria-label="Texto" data-testid="editor-text" />
              <div className="grid grid-cols-[1fr_90px] gap-3">
                <Field label="Fonte" htmlFor="ed-font"><Select id="ed-font" value={font} onChange={setFont} options={FONTS} /></Field>
                <Field label="Tamanho" htmlFor="ed-size"><NumberInput id="ed-size" value={size} onChange={setSize} min={8} max={2000} /></Field>
              </div>
              <div className="flex items-end gap-3">
                <Field label="Cor" htmlFor="ed-color"><input id="ed-color" type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-9 w-12 rounded border border-border" /></Field>
                <Field label="Contorno" htmlFor="ed-stroke"><input id="ed-stroke" type="color" value={stroke} onChange={(e) => setStroke(e.target.value)} className="h-9 w-12 rounded border border-border" /></Field>
                <div className="flex-1"><Field label="Espessura" htmlFor="ed-sw"><NumberInput id="ed-sw" value={strokeW} onChange={setStrokeW} min={0} max={100} /></Field></div>
              </div>
              <Checkbox checked={bold} onChange={setBold} label="Negrito" />
              <p className="text-xs text-muted">Arraste o texto sobre a imagem para posicionar.</p>
              <div className="flex gap-2">
                <Button size="sm" onClick={applyText} disabled={mode !== "text"}>Aplicar texto</Button>
                <Button variant="secondary" size="sm" onClick={() => changeText("")} disabled={mode !== "text"}>Remover</Button>
              </div>
            </div>
          </Section>

          <Section title="Exportar">
            <div className="space-y-3">
              <input className="field" value={name} onChange={(e) => setName(e.target.value)} aria-label="Nome do arquivo" />
              <Segmented value={fmt} onChange={setFmt} options={[{ value: "png", label: "PNG" }, { value: "jpg", label: "JPG" }, { value: "webp", label: "WebP" }]} />
              {fmt !== "png" && <Field label="Qualidade" htmlFor="ed-q"><Range id="ed-q" value={quality} onChange={setQuality} min={40} max={100} format={(v) => `${v}%`} /></Field>}
              <Button className="w-full" onClick={save} data-testid="editor-save"><Download size={16} /> Baixar imagem</Button>
              {estimate !== null && <p className="text-xs text-muted">Tamanho estimado: {formatBytes(estimate)}</p>}
            </div>
          </Section>
        </div>

        <div className="order-1 lg:sticky lg:top-20 lg:order-none">
          <div className="checker flex min-h-72 items-center justify-center overflow-hidden rounded-card border border-border p-3">
            <div className="relative inline-block touch-none">
              <canvas ref={cvRef} data-testid="editor-canvas" className="block max-h-[70vh] max-w-full" style={{ filter: previewFilter || undefined }} />
              {mode === "crop" && crop && (
                <div onPointerDown={onCropDown} className="absolute cursor-move border-2 border-brand"
                  style={{ left: crop.x, top: crop.y, width: crop.w, height: crop.h, boxShadow: "0 0 0 9999px rgba(0,0,0,.55)" }} data-testid="editor-crop">
                  {(["nw", "ne", "sw", "se"] as const).map((h) => (
                    <div key={h} data-h={h} className="absolute h-3.5 w-3.5 rounded-sm bg-brand"
                      style={{ [h.includes("n") ? "top" : "bottom"]: -7, [h.includes("w") ? "left" : "right"]: -7, cursor: h === "nw" || h === "se" ? "nwse-resize" : "nesw-resize" }} />
                  ))}
                </div>
              )}
              {mode === "text" && text && (
                <div onPointerDown={onTextDown} data-testid="editor-textbox"
                  className="absolute cursor-move select-none whitespace-pre outline-1 outline-dashed outline-brand"
                  style={{
                    left: textPos.x, top: textPos.y, fontFamily: font, fontWeight: bold ? 700 : 400, fontSize: textSize / s, lineHeight: 1.15, color,
                    WebkitTextStroke: textStroke ? `${((textStroke * 2) / s).toFixed(2)}px ${stroke}` : undefined, paintOrder: "stroke fill",
                  }}>
                  {text}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
