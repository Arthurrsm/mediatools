"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ImagePlus, Trash2, Type, Download } from "lucide-react";
import { Section } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Field, NumberInput, Range, Segmented, Select, Checkbox } from "@/components/ui/Fields";
import { decodeImage } from "@/lib/image/codec";
import { downloadBlob, acceptAttr, validateFile } from "@/lib/files";
import { toUserMessage } from "@/lib/errors";

interface TextLayer { id: string; type: "text"; x: number; y: number; text: string; size: number; color: string; font: string; bold: boolean; italic: boolean; stroke: number; strokeColor: string; shadow: boolean; box: boolean; boxColor: string; align: CanvasTextAlign }
interface ImageLayer { id: string; type: "image"; x: number; y: number; scale: number; opacity: number; radius: number; img: ImageBitmap | HTMLImageElement; w: number; h: number; name: string }
type Layer = TextLayer | ImageLayer;
type BgMode = "color" | "gradient" | "image";

const sizes = [
  { value: "1280x720", label: "YouTube — 1280×720" },
  { value: "1920x1080", label: "Full HD — 1920×1080" },
  { value: "1080x1920", label: "Shorts/Reels/TikTok — 1080×1920" },
  { value: "1080x1080", label: "Instagram quadrado — 1080×1080" },
  { value: "1080x1350", label: "Instagram retrato — 1080×1350" },
  { value: "1600x900", label: "X/Twitter — 1600×900" },
  { value: "2560x1440", label: "Banner YouTube — 2560×1440" },
  { value: "custom", label: "Personalizado" },
];
const fonts = ["Inter, Segoe UI, Arial, sans-serif", "Impact, Haettenschweiler, 'Arial Narrow Bold', sans-serif", "Arial Black, Arial, sans-serif", "Georgia, 'Times New Roman', serif", "'Courier New', monospace", "'Comic Sans MS', 'Comic Sans', cursive", "Verdana, sans-serif", "Trebuchet MS, sans-serif"];
const fontLabel = (f: string) => f.split(",")[0].replace(/'/g, "");
const uid = () => Math.random().toString(36).slice(2, 9);

export default function ThumbnailCreator() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const boxes = useRef<Map<string, { x: number; y: number; w: number; h: number }>>(new Map());
  const drag = useRef<{ id: string; dx: number; dy: number } | null>(null);
  const [size, setSize] = useState("1280x720");
  const [cw, setCw] = useState(1280);
  const [ch, setCh] = useState(720);
  const [bgMode, setBgMode] = useState<BgMode>("gradient");
  const [bg1, setBg1] = useState("#0b0e14");
  const [bg2, setBg2] = useState("#2ee6a6");
  const [angle, setAngle] = useState(135);
  const [bgImg, setBgImg] = useState<{ img: ImageBitmap | HTMLImageElement; w: number; h: number } | null>(null);
  const [bgDarken, setBgDarken] = useState(20);
  const [layers, setLayers] = useState<Layer[]>([
    { id: uid(), type: "text", x: 640, y: 300, text: "SEU TÍTULO AQUI", size: 110, color: "#ffffff", font: fonts[1], bold: true, italic: false, stroke: 8, strokeColor: "#000000", shadow: true, box: false, boxColor: "#ff3b30", align: "center" },
    { id: uid(), type: "text", x: 640, y: 450, text: "subtítulo", size: 60, color: "#2ee6a6", font: fonts[0], bold: true, italic: false, stroke: 0, strokeColor: "#000000", shadow: true, box: false, boxColor: "#000000", align: "center" },
  ]);
  const [sel, setSel] = useState<string | null>(null);
  const [fmt, setFmt] = useState<"png" | "jpg">("png");
  const [quality, setQuality] = useState(92);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { if (size !== "custom") { const [a, b] = size.split("x").map(Number); setCw(a); setCh(b); } }, [size]);

  const render = useCallback((ctx: CanvasRenderingContext2D, showSel: boolean) => {
    const W = ctx.canvas.width, H = ctx.canvas.height;
    ctx.clearRect(0, 0, W, H);
    if (bgMode === "color") { ctx.fillStyle = bg1; ctx.fillRect(0, 0, W, H); }
    else if (bgMode === "gradient") {
      const a = (angle * Math.PI) / 180, r = Math.hypot(W, H) / 2;
      const g = ctx.createLinearGradient(W / 2 - Math.cos(a) * r, H / 2 - Math.sin(a) * r, W / 2 + Math.cos(a) * r, H / 2 + Math.sin(a) * r);
      g.addColorStop(0, bg1); g.addColorStop(1, bg2);
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    } else {
      ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H);
      if (bgImg) {
        const s = Math.max(W / bgImg.w, H / bgImg.h);
        ctx.drawImage(bgImg.img, (W - bgImg.w * s) / 2, (H - bgImg.h * s) / 2, bgImg.w * s, bgImg.h * s);
        if (bgDarken) { ctx.fillStyle = `rgba(0,0,0,${bgDarken / 100})`; ctx.fillRect(0, 0, W, H); }
      }
    }
    boxes.current.clear();
    for (const l of layers) {
      ctx.save();
      if (l.type === "image") {
        const w = l.w * l.scale, h = l.h * l.scale, x = l.x - w / 2, y = l.y - h / 2;
        ctx.globalAlpha = l.opacity / 100;
        if (l.radius) { ctx.beginPath(); ctx.roundRect(x, y, w, h, l.radius); ctx.clip(); }
        ctx.drawImage(l.img, x, y, w, h);
        boxes.current.set(l.id, { x, y, w, h });
      } else {
        ctx.font = `${l.italic ? "italic " : ""}${l.bold ? "800" : "400"} ${l.size}px ${l.font}`;
        ctx.textAlign = l.align;
        ctx.textBaseline = "middle";
        const lines = l.text.split("\n");
        const lh = l.size * 1.15;
        const widths = lines.map((t) => ctx.measureText(t).width);
        const maxW = Math.max(...widths, 10);
        const totalH = lh * lines.length;
        const left = l.align === "center" ? l.x - maxW / 2 : l.align === "right" || l.align === "end" ? l.x - maxW : l.x;
        const top = l.y - totalH / 2;
        if (l.box) { ctx.fillStyle = l.boxColor; const p = l.size * 0.25; ctx.beginPath(); ctx.roundRect(left - p, top - p * 0.5, maxW + 2 * p, totalH + p, p * 0.6); ctx.fill(); }
        lines.forEach((t, i) => {
          const y = top + lh * (i + 0.5);
          if (l.shadow) { ctx.shadowColor = "rgba(0,0,0,.6)"; ctx.shadowBlur = l.size * 0.15; ctx.shadowOffsetX = l.size * 0.04; ctx.shadowOffsetY = l.size * 0.06; }
          if (l.stroke > 0) { ctx.lineJoin = "round"; ctx.lineWidth = l.stroke * 2; ctx.strokeStyle = l.strokeColor; ctx.strokeText(t, l.x, y); ctx.shadowColor = "transparent"; }
          ctx.fillStyle = l.color; ctx.fillText(t, l.x, y);
        });
        boxes.current.set(l.id, { x: left, y: top, w: maxW, h: totalH });
      }
      ctx.restore();
      if (showSel && l.id === sel) {
        const b = boxes.current.get(l.id)!;
        ctx.save(); ctx.strokeStyle = "#2ee6a6"; ctx.setLineDash([12, 8]); ctx.lineWidth = Math.max(2, W / 400);
        ctx.strokeRect(b.x - 6, b.y - 6, b.w + 12, b.h + 12); ctx.restore();
      }
    }
  }, [bgMode, bg1, bg2, angle, bgImg, bgDarken, layers, sel]);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    c.width = cw; c.height = ch;
    render(c.getContext("2d")!, true);
  }, [render, cw, ch]);

  const pointerPos = (e: React.PointerEvent) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * cw, y: ((e.clientY - r.top) / r.height) * ch };
  };
  const onDown = (e: React.PointerEvent) => {
    const p = pointerPos(e);
    const hit = [...layers].reverse().find((l) => { const b = boxes.current.get(l.id); return b && p.x >= b.x - 10 && p.x <= b.x + b.w + 10 && p.y >= b.y - 10 && p.y <= b.y + b.h + 10; });
    setSel(hit?.id ?? null);
    if (hit) { drag.current = { id: hit.id, dx: p.x - hit.x, dy: p.y - hit.y }; (e.target as Element).setPointerCapture(e.pointerId); }
  };
  const onMove = (e: React.PointerEvent) => {
    const g = drag.current;
    if (!g) return;
    const p = pointerPos(e);
    setLayers((ls) => ls.map((l) => (l.id === g.id ? { ...l, x: Math.round(p.x - g.dx), y: Math.round(p.y - g.dy) } : l)));
  };

  const patch = (id: string, p: Partial<TextLayer> | Partial<ImageLayer>) => setLayers((ls) => ls.map((l) => (l.id === id ? ({ ...l, ...p } as Layer) : l)));
  const selected = layers.find((l) => l.id === sel);

  const pickImage = (cb: (f: File) => void) => {
    const inp = document.createElement("input");
    inp.type = "file"; inp.accept = acceptAttr("image") ?? "image/*";
    inp.onchange = () => { const f = inp.files?.[0]; if (f) { try { validateFile(f, "image"); cb(f); } catch (e) { setError(toUserMessage(e)); } } };
    inp.click();
  };
  const addImage = () => pickImage(async (f) => {
    try {
      const d = await decodeImage(f, f.name);
      const scale = Math.min(1, (cw * 0.4) / d.width, (ch * 0.6) / d.height);
      const l: ImageLayer = { id: uid(), type: "image", x: cw / 2, y: ch / 2, scale, opacity: 100, radius: 0, img: d.bitmap, w: d.width, h: d.height, name: f.name };
      setLayers((ls) => [...ls, l]); setSel(l.id);
    } catch (e) { setError(toUserMessage(e)); }
  });
  const addText = () => {
    const l: TextLayer = { id: uid(), type: "text", x: cw / 2, y: ch / 2, text: "Novo texto", size: Math.round(ch / 9), color: "#ffffff", font: fonts[0], bold: true, italic: false, stroke: 4, strokeColor: "#000000", shadow: true, box: false, boxColor: "#000000", align: "center" };
    setLayers((ls) => [...ls, l]); setSel(l.id);
  };
  const moveLayer = (id: string, dir: -1 | 1) => setLayers((ls) => { const i = ls.findIndex((l) => l.id === id); const j = i + dir; if (j < 0 || j >= ls.length) return ls; const n = [...ls]; [n[i], n[j]] = [n[j], n[i]]; return n; });

  const exportImage = async () => {
    const c = document.createElement("canvas");
    c.width = cw; c.height = ch;
    render(c.getContext("2d")!, false);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, fmt === "png" ? "image/png" : "image/jpeg", quality / 100));
    if (blob) downloadBlob(blob, `thumbnail_${cw}x${ch}.${fmt}`);
  };

  return (
    <>
      <Section title="Tela">
        <div className="grid gap-5 sm:grid-cols-3">
          <Field label="Tamanho" htmlFor="ts"><Select id="ts" value={size} onChange={setSize} options={sizes} /></Field>
          {size === "custom" && (<>
            <Field label="Largura" htmlFor="tw"><NumberInput id="tw" value={cw} onChange={(v) => v > 0 && setCw(Math.min(4096, Math.round(v)))} min={16} max={4096} suffix="px" /></Field>
            <Field label="Altura" htmlFor="th"><NumberInput id="th" value={ch} onChange={(v) => v > 0 && setCh(Math.min(4096, Math.round(v)))} min={16} max={4096} suffix="px" /></Field>
          </>)}
        </div>
      </Section>
      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <Section title="Editor (arraste os elementos)">
          <div className="checker overflow-hidden rounded-lg">
            <canvas ref={canvasRef} className="block h-auto w-full touch-none" style={{ aspectRatio: `${cw}/${ch}` }}
              onPointerDown={onDown} onPointerMove={onMove} onPointerUp={() => (drag.current = null)} aria-label="Área de edição da thumbnail" data-testid="thumb-canvas" />
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={addText}><Type size={15} /> Adicionar texto</Button>
            <Button variant="secondary" size="sm" onClick={addImage}><ImagePlus size={15} /> Adicionar imagem</Button>
          </div>
          {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
          <ul className="mt-4 space-y-1 text-sm">
            {[...layers].reverse().map((l) => (
              <li key={l.id} className={`flex items-center gap-2 rounded-md px-2 py-1.5 ${l.id === sel ? "bg-surface-2 ring-1 ring-brand" : "hover:bg-surface-2"}`}>
                <button type="button" className="min-w-0 flex-1 truncate text-left" onClick={() => setSel(l.id)}>{l.type === "text" ? `T · ${l.text.split("\n")[0]}` : `🖼 ${l.name}`}</button>
                <button type="button" aria-label="Trazer para frente" onClick={() => moveLayer(l.id, 1)} className="p-1 text-muted hover:text-text"><ArrowUp size={14} /></button>
                <button type="button" aria-label="Enviar para trás" onClick={() => moveLayer(l.id, -1)} className="p-1 text-muted hover:text-text"><ArrowDown size={14} /></button>
                <button type="button" aria-label="Excluir camada" onClick={() => { setLayers((ls) => ls.filter((x) => x.id !== l.id)); setSel(null); }} className="p-1 text-muted hover:text-danger"><Trash2 size={14} /></button>
              </li>
            ))}
          </ul>
        </Section>
        <div className="space-y-5">
          <Section title="Fundo">
            <div className="space-y-4">
              <Segmented value={bgMode} onChange={setBgMode} options={[{ value: "color", label: "Cor" }, { value: "gradient", label: "Gradiente" }, { value: "image", label: "Imagem" }]} />
              {bgMode !== "image" && (
                <div className="flex items-center gap-3 text-sm">
                  <input type="color" value={bg1} onChange={(e) => setBg1(e.target.value)} className="h-9 w-14 rounded border border-border" aria-label="Cor 1" />
                  {bgMode === "gradient" && <input type="color" value={bg2} onChange={(e) => setBg2(e.target.value)} className="h-9 w-14 rounded border border-border" aria-label="Cor 2" />}
                </div>
              )}
              {bgMode === "gradient" && <Field label="Ângulo" htmlFor="ga"><Range id="ga" value={angle} onChange={setAngle} min={0} max={360} format={(v) => `${v}°`} /></Field>}
              {bgMode === "image" && (<>
                <Button variant="secondary" size="sm" onClick={() => pickImage(async (f) => { try { const d = await decodeImage(f, f.name); setBgImg({ img: d.bitmap, w: d.width, h: d.height }); } catch (e) { setError(toUserMessage(e)); } })}>
                  <ImagePlus size={15} /> {bgImg ? "Trocar imagem" : "Escolher imagem de fundo"}
                </Button>
                <Field label="Escurecer" htmlFor="bd"><Range id="bd" value={bgDarken} onChange={setBgDarken} min={0} max={80} format={(v) => `${v}%`} /></Field>
              </>)}
            </div>
          </Section>
          {selected && (
            <Section title={selected.type === "text" ? "Texto selecionado" : "Imagem selecionada"}>
              {selected.type === "text" ? (
                <div className="space-y-4">
                  <textarea className="field" rows={2} value={selected.text} onChange={(e) => patch(selected.id, { text: e.target.value })} aria-label="Texto" />
                  <Field label="Fonte" htmlFor="tf"><Select id="tf" value={selected.font} onChange={(v) => patch(selected.id, { font: v })} options={fonts.map((f) => ({ value: f, label: fontLabel(f) }))} /></Field>
                  <Field label="Tamanho" htmlFor="tz"><Range id="tz" value={selected.size} onChange={(v) => patch(selected.id, { size: v })} min={10} max={400} format={(v) => `${v}px`} /></Field>
                  <div className="flex flex-wrap items-center gap-4 text-sm">
                    <label className="flex items-center gap-2">Cor <input type="color" value={selected.color} onChange={(e) => patch(selected.id, { color: e.target.value })} className="h-8 w-10 rounded border border-border" /></label>
                    <Checkbox checked={selected.bold} onChange={(v) => patch(selected.id, { bold: v })} label="Negrito" />
                    <Checkbox checked={selected.italic} onChange={(v) => patch(selected.id, { italic: v })} label="Itálico" />
                    <Checkbox checked={selected.shadow} onChange={(v) => patch(selected.id, { shadow: v })} label="Sombra" />
                  </div>
                  <Field label="Contorno" htmlFor="tst"><Range id="tst" value={selected.stroke} onChange={(v) => patch(selected.id, { stroke: v })} min={0} max={30} format={(v) => `${v}px`} /></Field>
                  <div className="flex flex-wrap items-center gap-4 text-sm">
                    <label className="flex items-center gap-2">Cor do contorno <input type="color" value={selected.strokeColor} onChange={(e) => patch(selected.id, { strokeColor: e.target.value })} className="h-8 w-10 rounded border border-border" /></label>
                    <Checkbox checked={selected.box} onChange={(v) => patch(selected.id, { box: v })} label="Caixa de fundo" />
                    {selected.box && <input type="color" value={selected.boxColor} onChange={(e) => patch(selected.id, { boxColor: e.target.value })} className="h-8 w-10 rounded border border-border" aria-label="Cor da caixa" />}
                  </div>
                  <Segmented value={selected.align as string} onChange={(v) => patch(selected.id, { align: v as CanvasTextAlign })} options={[{ value: "left", label: "Esq." }, { value: "center", label: "Centro" }, { value: "right", label: "Dir." }]} />
                </div>
              ) : (
                <div className="space-y-4">
                  <Field label="Escala" htmlFor="is"><Range id="is" value={Math.round(selected.scale * 100)} onChange={(v) => patch(selected.id, { scale: v / 100 })} min={2} max={300} format={(v) => `${v}%`} /></Field>
                  <Field label="Opacidade" htmlFor="io"><Range id="io" value={selected.opacity} onChange={(v) => patch(selected.id, { opacity: v })} min={5} max={100} format={(v) => `${v}%`} /></Field>
                  <Field label="Cantos arredondados" htmlFor="ir"><Range id="ir" value={selected.radius} onChange={(v) => patch(selected.id, { radius: v })} min={0} max={300} format={(v) => `${v}px`} /></Field>
                </div>
              )}
              <div className="mt-4 grid grid-cols-3 gap-2">
                <Button variant="secondary" size="sm" onClick={() => patch(selected.id, { x: Math.round(cw / 2) })}>Centro H</Button>
                <Button variant="secondary" size="sm" onClick={() => patch(selected.id, { y: Math.round(ch / 2) })}>Centro V</Button>
                <Button variant="danger" size="sm" onClick={() => { setLayers((ls) => ls.filter((x) => x.id !== selected.id)); setSel(null); }}>Excluir</Button>
              </div>
            </Section>
          )}
          <Section title="Exportar">
            <div className="space-y-4">
              <Segmented value={fmt} onChange={setFmt} options={[{ value: "png", label: "PNG" }, { value: "jpg", label: "JPG" }]} />
              {fmt === "jpg" && <Field label="Qualidade" htmlFor="eq"><Range id="eq" value={quality} onChange={setQuality} min={40} max={100} format={(v) => `${v}%`} /></Field>}
              <Button size="lg" className="w-full" onClick={exportImage} data-testid="export"><Download size={18} /> Baixar {fmt.toUpperCase()} ({cw}×{ch})</Button>
            </div>
          </Section>
        </div>
      </div>
    </>
  );
}
