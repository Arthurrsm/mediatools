"use client";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as RPE, type ReactNode } from "react";
import {
  ArrowDownToLine, ArrowLeftRight, ArrowUpToLine, Blend as BlendIcon, ChevronDown, ChevronRight, ChevronUp, Circle, ClipboardPaste, Copy, CornerDownRight,
  Crop, Download, Droplet, Eraser, Eye, EyeOff, FilePlus2, FlipHorizontal2, FlipVertical2, Folder, FolderOpen, Grid3x3, GripVertical, Group, Hand,
  ImagePlus, Lasso, Layers, Lock, LockOpen, Maximize, Minus, MousePointer2, MoveUpRight, PaintBucket, Paintbrush, Pipette, Redo2, RotateCcw,
  RotateCw, Ruler, Save, Scissors, Square, SquareDashed, Stamp, Star, Sun, Trash2, Triangle, Type, Undo2, Ungroup, Wand2, WandSparkles, ZoomIn, ZoomOut,
} from "lucide-react";
import { FileDropzone } from "@/components/tool/FileDropzone";
import { Section } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Checkbox, Field, NumberInput, Range, Segmented, Select } from "@/components/ui/Fields";
import { decodeImage, encodeImage, imageExt, type ImageFormat } from "@/lib/image/codec";
import { exportPDF, exportPSD, exportSVG } from "@/lib/image/editor/exporters";
import { takePendingImage } from "@/lib/image/handoff";
import { downloadBlob } from "@/lib/files";
import { baseName, formatBytes } from "@/lib/format";
import { toUserMessage } from "@/lib/errors";
import {
  KIND_LABEL, ancestors, bakeImageMask, bounds, center, cloneMask, cropDoc, descendants, fitText, fixGroups, flipDoc, hasFx, hitTest, invertMask,
  isLineKind, kidsOf, maskFromAlpha, maskSize, newBrush, newImage, newShape, newText, norm, paintMask, parseDoc, renderDoc, renderLayers,
  renderToCanvas, rotateDoc, rotatePt, scaleDoc, serializeDoc, type Doc, type ImageLayer, type Layer, type Pt, type ShapeKind, type TextLayer,
} from "@/lib/image/editor/model";
import {
  cloneLayers, flatten, flipGroup, groupLayers, insertAbove, mergeLayers, rasterize, removeLayers as opRemove, resizeGroup, rotateGroup,
  siblingBelow, topmost, translate, translateEach, ungroup, withDescendants,
} from "@/lib/image/editor/ops";
import {
  FILTERS, allSel, alphaToCanvas, canvas as newCanvas, combineSel, copyCanvas, dab, docToSrc, filterDefaults, floodRegion, invertSel, mixBySelection,
  runFilter, selBounds, selInLayer, selOutline, setLayerSpace, shapeSel, type FilterDef, type RetouchMode, type SelMode,
} from "@/lib/image/editor/pixels";
import { AlignButtons, FilterPanel, MenuBar, MenuItem, Props, RULER, RulerBar, type AlignHow, type MenuEntry } from "./editor/parts";

const HISTORY_MAX = 60;
const PAD = 32; // margem em volta da imagem dentro da área de trabalho
type Tool =
  | "select" | "hand" | "marquee" | "marqueeEllipse" | "lasso" | "wand" | "crop"
  | "brush" | "eraser" | "bucket" | "gradient" | "picker" | "clone" | "blurTool" | "dodgeTool"
  | ShapeKind | "text";
type OutFmt = ImageFormat | "svg" | "pdf" | "ai" | "psd";
const OUT_FORMATS: { value: OutFmt; label: string; note?: string }[] = [
  { value: "png", label: "PNG" },
  { value: "jpg", label: "JPG / JPEG" },
  { value: "webp", label: "WebP" },
  { value: "avif", label: "AVIF" },
  { value: "gif", label: "GIF (256 cores)" },
  { value: "bmp", label: "BMP" },
  { value: "tiff", label: "TIFF" },
  { value: "ico", label: "ICO (ícone do Windows)", note: "Gera um ícone com vários tamanhos, até 256 × 256." },
  { value: "svg", label: "SVG (vetorial)", note: "Formas, linhas, traços e textos saem como vetores editáveis; imagens e camadas com efeitos saem como imagem embutida." },
  { value: "pdf", label: "PDF", note: "Uma página do tamanho da imagem. Formas e traços saem como vetores; o resto sai como imagem em alta qualidade." },
  { value: "ai", label: "AI (Adobe Illustrator)", note: "PDF compatível com o Illustrator (o mesmo formato que o Illustrator usa em arquivos .ai): abre com vetores e imagens separados." },
  { value: "psd", label: "PSD (Photoshop, com camadas)", note: "Mantém camadas, grupos, nomes, opacidade, modos de mesclagem, máscaras de recorte e camadas ocultas. Textos e efeitos saem rasterizados." },
];
const LOSSY: OutFmt[] = ["jpg", "webp", "avif"];
const RASTER: OutFmt[] = ["png", "jpg", "webp", "avif", "gif", "bmp", "tiff", "ico"];
type RatioKey = "free" | "1" | "16:9" | "9:16" | "4:3";
const RATIOS: Record<RatioKey, number | null> = { free: null, "1": 1, "16:9": 16 / 9, "9:16": 9 / 16, "4:3": 4 / 3 };
interface Rect { x: number; y: number; w: number; h: number }
interface Guides { v: number[]; h: number[] }
type Handle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";
const HANDLES: Handle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
const HANDLE_POS: Record<Handle, [number, number]> = { nw: [0, 0], n: [0.5, 0], ne: [1, 0], e: [1, 0.5], se: [1, 1], s: [0.5, 1], sw: [0, 1], w: [0, 0.5] };
const CLIP_MARK = "mediatools-camadas:";

const TOOLS: { id: Tool; label: string; key?: string; icon: ReactNode; sep?: boolean }[] = [
  { id: "select", label: "Selecionar e mover", key: "V", icon: <MousePointer2 size={18} /> },
  { id: "hand", label: "Mão (mover a visualização)", key: "H", icon: <Hand size={18} /> },
  { id: "marquee", label: "Letreiro retangular", key: "M", icon: <SquareDashed size={18} />, sep: true },
  { id: "marqueeEllipse", label: "Letreiro elíptico", icon: <Circle size={18} strokeDasharray="3 3" /> },
  { id: "lasso", label: "Laço", key: "L", icon: <Lasso size={18} /> },
  { id: "wand", label: "Varinha mágica", key: "W", icon: <WandSparkles size={18} /> },
  { id: "crop", label: "Corte demarcado", key: "C", icon: <Crop size={18} /> },
  { id: "brush", label: "Pincel", key: "B", icon: <Paintbrush size={18} />, sep: true },
  { id: "eraser", label: "Borracha (máscara da camada)", key: "E", icon: <Eraser size={18} /> },
  { id: "bucket", label: "Balde de tinta", key: "K", icon: <PaintBucket size={18} /> },
  { id: "gradient", label: "Degradê", key: "G", icon: <BlendIcon size={18} /> },
  { id: "picker", label: "Conta-gotas", key: "I", icon: <Pipette size={18} /> },
  { id: "clone", label: "Carimbo", key: "S", icon: <Stamp size={18} />, sep: true },
  { id: "blurTool", label: "Desfoque, nitidez e borrar", icon: <Droplet size={18} /> },
  { id: "dodgeTool", label: "Subexposição, superexposição e esponja", key: "O", icon: <Sun size={18} /> },
  { id: "rect", label: "Retângulo", key: "R", icon: <Square size={18} />, sep: true },
  { id: "ellipse", label: "Elipse", icon: <Circle size={18} /> },
  { id: "triangle", label: "Triângulo", key: "Y", icon: <Triangle size={18} /> },
  { id: "star", label: "Estrela", icon: <Star size={18} /> },
  { id: "line", label: "Linha", key: "U", icon: <Minus size={18} className="-rotate-45" /> },
  { id: "arrow", label: "Seta", key: "A", icon: <MoveUpRight size={18} /> },
  { id: "text", label: "Texto", key: "T", icon: <Type size={18} />, sep: true },
];
const SHAPES: Tool[] = ["rect", "ellipse", "triangle", "star", "line", "arrow"];
const RETOUCH: Tool[] = ["clone", "blurTool", "dodgeTool"];

// Tamanhos de tela prontos (mesmos do ArtCraft, mais alguns comuns)
const PRESETS = [
  { value: "custom", label: "Personalizado" },
  { value: "512x512", label: "Quadrado 512 × 512" },
  { value: "1024x1024", label: "Quadrado 1024 × 1024" },
  { value: "1080x1080", label: "Post quadrado 1080 × 1080" },
  { value: "1080x1350", label: "Post retrato 1080 × 1350" },
  { value: "1280x720", label: "HD 1280 × 720" },
  { value: "1920x1080", label: "Full HD 1920 × 1080" },
  { value: "2560x1440", label: "QHD 2560 × 1440" },
  { value: "1080x1920", label: "Vertical / Stories 1080 × 1920" },
  { value: "1280x720t", label: "Thumbnail do YouTube 1280 × 720" },
  { value: "2480x3508", label: "A4 300 dpi 2480 × 3508" },
];

function canvasFrom(src: CanvasImageSource, w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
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
const clampInt = (v: number, a: number, b: number) => Math.round(Math.min(b, Math.max(a, v)));
const toHex = (r: number, g: number, b: number) => `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
const unionBounds = (ls: Layer[]) => {
  const bs = ls.map(bounds);
  return { x1: Math.min(...bs.map((b) => b.x1)), y1: Math.min(...bs.map((b) => b.y1)), x2: Math.max(...bs.map((b) => b.x2)), y2: Math.max(...bs.map((b) => b.y2)) };
};
/** Recorta uma tela do tamanho do documento na área com pixels. */
function trimCanvas(c: HTMLCanvasElement) {
  const b = selBounds(c);
  if (!b) return null;
  const o = newCanvas(b.w, b.h);
  o.getContext("2d")!.drawImage(c, -b.x, -b.y);
  return { canvas: o, ...b };
}

/**
 * Editor de imagens em camadas inspirado no Photoshop CS6 e no ArtCraft: grupos, estilos de camada, modos de mesclagem,
 * seleções (letreiro, laço, varinha), pincel, borracha com máscara, balde, degradê, retoque (carimbo, desfoque,
 * subexposição), filtros, remoção de fundo local, réguas/guias/grade, projetos e exportação.
 */
export default function ImageEditor() {
  const [doc, setDocState] = useState<Doc | null>(null);
  const docRef = useRef<Doc | null>(null);
  const undoRef = useRef<Doc[]>([]);
  const redoRef = useRef<Doc[]>([]);
  const lastKey = useRef<{ key: string; t: number } | null>(null);
  const [, setHist] = useState(0);
  const [selIds, setSelIds] = useState<string[]>([]);
  const [tool, setToolState] = useState<Tool>("select");
  const [zoomSel, setZoomSel] = useState<number | null>(null); // null = ajustar à tela
  const [fit, setFit] = useState(1);
  const [rulers, setRulers] = useState(true);
  const [grid, setGrid] = useState({ on: false, size: 50, snap: false });
  const [guides, setGuides] = useState<Guides>({ v: [], h: [] });
  const [cursor, setCursor] = useState<Pt | null>(null);
  const [crop, setCrop] = useState<Rect | null>(null);
  const [ratio, setRatio] = useState<RatioKey>("free");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [name, setName] = useState("imagem-editada");
  const [fmt, setFmt] = useState<OutFmt>("png");
  const [quality, setQuality] = useState(92);
  const [estimate, setEstimate] = useState<number | null>(null);
  const [blank, setBlank] = useState({ w: 1280, h: 720, color: "#ffffff", transparent: false, preset: "1280x720" });
  const [rw, setRw] = useState(0);
  const [rh, setRh] = useState(0);
  const [lockRatio, setLockRatio] = useState(true);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [autoSel, setAutoSel] = useState<"group" | "layer">("group");
  // Cores (principal e secundária), pincel, borracha
  const [color, setColor] = useState("#3b82f6");
  const [color2, setColor2] = useState("#ffffff");
  const [brushSize, setBrushSize] = useState(12);
  const [brushOpacity, setBrushOpacity] = useState(100);
  const [eraserSize, setEraserSize] = useState(40);
  const [eraserMode, setEraserMode] = useState<"erase" | "restore">("erase");
  const [eraserSoft, setEraserSoft] = useState(false);
  // Seleção de pixels
  const [selMask, setSelMask] = useState<HTMLCanvasElement | null>(null);
  const [selMode, setSelMode] = useState<SelMode>("new");
  const [feather, setFeather] = useState(0);
  const [tolerance, setTolerance] = useState(32);
  const [contiguous, setContiguous] = useState(true);
  const [sampleAll, setSampleAll] = useState(true);
  // Degradê e retoque
  const [gradType, setGradType] = useState<"linear" | "radial">("linear");
  const [gradFade, setGradFade] = useState(false);
  const [rtSize, setRtSize] = useState(40);
  const [rtStrength, setRtStrength] = useState(50);
  const [blurMode, setBlurMode] = useState<"blur" | "sharpen" | "smudge">("blur");
  const [dodgeMode, setDodgeMode] = useState<"dodge" | "burn" | "saturate" | "desaturate">("dodge");
  const [cloneSrc, setCloneSrc] = useState<Pt | null>(null);
  // Arrastes em andamento (sobreposições)
  const [marquee, setMarquee] = useState<Rect | null>(null);
  const [selShape, setSelShape] = useState<null | { kind: "rect" | "ellipse"; r: Rect } | { kind: "lasso"; pts: Pt[] }>(null);
  const [gradLine, setGradLine] = useState<null | { a: Pt; b: Pt }>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [bgJob, setBgJob] = useState<null | { stage: string; pct: number | null }>(null);
  const [spaceDown, setSpaceDown] = useState(false);
  const [filter, setFilter] = useState<null | { def: FilterDef; params: Record<string, number>; preview: boolean; layerId: string; base: Doc; original: Doc }>(null);

  const cvRef = useRef<HTMLCanvasElement>(null);
  const antsRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null); // área com rolagem
  const paperRef = useRef<HTMLDivElement>(null); // a imagem (na escala do zoom)
  const fileRef = useRef<HTMLInputElement>(null);
  const addImgRef = useRef<HTMLInputElement>(null);
  const projRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const exportRef = useRef<HTMLDivElement>(null);
  const clipRef = useRef<{ layers: Layer[]; tops: string[] }>({ layers: [], tops: [] });
  const workerRef = useRef<Worker | null>(null);

  const zoom = zoomSel ?? fit;
  const layers = useMemo(() => doc?.layers ?? [], [doc]);
  const selLayers = layers.filter((l) => selIds.includes(l.id));
  const sel = selIds.length === 1 ? selIds[0] : null;
  const selected = sel ? layers.find((l) => l.id === sel) ?? null : null;
  const setSel = (id: string | null) => setSelIds(id ? [id] : []);
  const setTool = (t: Tool) => {
    setMenu(null);
    if (t === "crop") { setToolState("select"); startCrop(true); return; }
    setToolState(t); setCrop(null);
  };
  const say = (msg: string) => { setNotice(msg); window.setTimeout(() => setNotice((n) => (n === msg ? null : n)), 3500); };

  // ── Estado com histórico ──
  const setDoc = (d: Doc) => { const f = { ...d, layers: fixGroups(d.layers) }; docRef.current = f; setDocState(f); };
  /** Grava uma alteração com desfazer. Alterações seguidas com a mesma chave (ex.: arrastar um controle) viram uma só. */
  const commit = (next: Doc, key?: string) => {
    const cur = docRef.current;
    if (!cur || next === cur) return;
    const now = Date.now();
    const merge = key && lastKey.current?.key === key && now - lastKey.current.t < 800;
    if (!merge) {
      undoRef.current.push(cur);
      if (undoRef.current.length > HISTORY_MAX) undoRef.current.shift();
      redoRef.current = [];
    }
    lastKey.current = key ? { key, t: now } : null;
    setDoc(next); setHist((h) => h + 1);
  };
  const keepSel = (d: Doc) => setSelIds((ids) => ids.filter((id) => d.layers.some((l) => l.id === id)));
  const undo = () => { cancelFilter(); const d = docRef.current; if (!d || !undoRef.current.length) return; redoRef.current.push(d); const n = undoRef.current.pop()!; setDoc(n); keepSel(n); lastKey.current = null; setCrop(null); setHist((h) => h + 1); };
  const redo = () => { cancelFilter(); const d = docRef.current; if (!d || !redoRef.current.length) return; undoRef.current.push(d); const n = redoRef.current.pop()!; setDoc(n); keepSel(n); lastKey.current = null; setCrop(null); setHist((h) => h + 1); };
  const mutate = (fn: (l: Layer) => Layer, key?: string, id = sel) => {
    const d = docRef.current; if (!d || !id) return;
    commit({ ...d, layers: d.layers.map((l) => (l.id === id ? fn(l) : l)) }, key ? `${key}:${id}` : undefined);
  };
  const mutateMany = (ids: string[], fn: (l: Layer) => Layer, key?: string) => {
    const d = docRef.current; if (!d || !ids.length) return;
    commit({ ...d, layers: d.layers.map((l) => (ids.includes(l.id) ? fn(l) : l)) }, key);
  };
  const patch = (p: Partial<Layer>, key?: string) => {
    const d = docRef.current, l = selected;
    if (!d || !l) return;
    if (l.kind === "group" && ("x" in p || "y" in p || "w" in p || "h" in p)) {
      if ("x" in p || "y" in p) commit({ ...d, layers: translate(d.layers, [l.id], (p.x ?? l.x) - l.x, (p.y ?? l.y) - l.y) }, key ? `${key}:${l.id}` : undefined);
      else commit({ ...d, layers: resizeGroup(d.layers, l, descendants(d.layers, l.id), { x: l.x, y: l.y, w: p.w ?? l.w, h: p.h ?? l.h }) }, key ? `${key}:${l.id}` : undefined);
      return;
    }
    mutate((x) => {
      const n = { ...x, ...p } as Layer;
      return n.kind === "text" && ("text" in p || "size" in p || "font" in p || "bold" in p || "italic" in p || "strokeW" in p || "strokeOn" in p) ? fitText(n) : n;
    }, key);
  };
  /** Camada "folha" para ferramentas de pixel: a selecionada (se não for grupo). */
  const leaf = selected && selected.kind !== "group" ? selected : null;

  // ── Abrir ──
  const startDoc = (d: Doc, fileName: string) => {
    undoRef.current = []; redoRef.current = []; lastKey.current = null;
    setDoc(d); setSelIds([]); setToolState("select"); setCrop(null); setZoomSel(null); setGuides({ v: [], h: [] }); setSelMask(null); setFilter(null);
    setName(`${baseName(fileName)}-editada`); setHist((h) => h + 1);
  };
  const open = async (blob: Blob, fileName: string) => {
    setError(null);
    try {
      const d = await decodeImage(blob, fileName);
      const src = canvasFrom(d.bitmap, d.width, d.height);
      if ("close" in d.bitmap) d.bitmap.close();
      const img = newImage(src, baseName(fileName) || "Imagem", 0, 0, d.width, d.height);
      startDoc({ w: d.width, h: d.height, bg: null, layers: [{ ...img, name: "Fundo", locked: true }] }, fileName);
    } catch (e) { setError(toUserMessage(e)); }
  };
  const openBlank = () => {
    const w = clampInt(blank.w, 1, 8192), h = clampInt(blank.h, 1, 8192);
    startDoc({ w, h, bg: blank.transparent ? null : blank.color, layers: [] }, "nova-imagem");
  };
  const choosePreset = (v: string) => {
    const m = v.match(/^(\d+)x(\d+)/);
    setBlank((b) => (m ? { ...b, preset: v, w: Number(m[1]), h: Number(m[2]) } : { ...b, preset: v }));
  };
  const addImage = async (blob: Blob, fileName: string) => {
    const d0 = docRef.current; if (!d0) return open(blob, fileName);
    try {
      const d = await decodeImage(blob, fileName);
      const src = canvasFrom(d.bitmap, d.width, d.height);
      if ("close" in d.bitmap) d.bitmap.close();
      const k = Math.min(1, (d0.w * 0.8) / d.width, (d0.h * 0.8) / d.height);
      const w = d.width * k, h = d.height * k;
      const l = newImage(src, baseName(fileName) || "Imagem", (d0.w - w) / 2, (d0.h - h) / 2, w, h);
      commit({ ...d0, layers: [...d0.layers, l] }); setSel(l.id); setToolState("select");
    } catch (e) { setError(toUserMessage(e)); }
  };
  const openProject = async (f: File) => {
    setError(null);
    try { const d = await parseDoc(await f.text()); startDoc(d, f.name.replace(/\.mtimg\.json$|\.json$/i, "")); }
    catch (e) { setError(toUserMessage(e)); }
  };
  const saveProject = () => {
    const d = docRef.current; if (!d) return;
    downloadBlob(new Blob([serializeDoc(d)], { type: "application/json" }), `${(name.trim() || "projeto").replace(/[\\/:*?"<>|]/g, "_")}.mtimg.json`);
  };

  useEffect(() => {
    const p = takePendingImage();
    if (p) void open(p.blob, p.name);
    return () => workerRef.current?.terminate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Zoom "ajustar à tela" ──
  const measureFit = useCallback(() => {
    const st = stageRef.current, d = docRef.current;
    if (!st || !d) return;
    const w = st.clientWidth - PAD * 2, h = st.clientHeight - PAD * 2;
    setFit(Math.max(0.02, Math.min(1, w / d.w, h / d.h)));
  }, []);
  useLayoutEffect(() => { measureFit(); }, [doc?.w, doc?.h, measureFit, rulers]);
  useEffect(() => {
    const ro = new ResizeObserver(measureFit);
    if (stageRef.current) ro.observe(stageRef.current);
    return () => ro.disconnect();
  }, [measureFit, !!doc]); // eslint-disable-line react-hooks/exhaustive-deps

  // Ctrl + roda do mouse: zoom em torno do cursor
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  useEffect(() => {
    const st = stageRef.current;
    if (!st) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const paper = paperRef.current; if (!paper) return;
      const z0 = zoomRef.current, z1 = Math.min(16, Math.max(0.05, z0 * Math.exp(-e.deltaY * 0.0015)));
      const r = paper.getBoundingClientRect();
      const dx = (e.clientX - r.left) / z0, dy = (e.clientY - r.top) / z0;
      setZoomSel(z1);
      requestAnimationFrame(() => {
        const r2 = paper.getBoundingClientRect();
        st.scrollLeft += r2.left + dx * z1 - e.clientX;
        st.scrollTop += r2.top + dy * z1 - e.clientY;
      });
    };
    st.addEventListener("wheel", onWheel, { passive: false });
    return () => st.removeEventListener("wheel", onWheel);
  }, [!!doc]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Desenho ──
  useEffect(() => {
    const c = cvRef.current;
    if (!c || !doc) return;
    if (c.width !== doc.w || c.height !== doc.h) { c.width = doc.w; c.height = doc.h; }
    renderDoc(c.getContext("2d")!, doc);
  }, [doc]);
  useEffect(() => { if (doc) { setRw(doc.w); setRh(doc.h); } }, [doc?.w, doc?.h]); // eslint-disable-line react-hooks/exhaustive-deps
  // Contorno da seleção ("formigas")
  useEffect(() => {
    const c = antsRef.current;
    if (!c) return;
    if (!selMask) { c.width = 1; c.height = 1; c.getContext("2d")!.clearRect(0, 0, 1, 1); return; }
    const s = Math.min(zoom, 1.5);
    const o = selOutline(selMask, s);
    c.width = o.width; c.height = o.height;
    c.getContext("2d")!.drawImage(o, 0, 0);
  }, [selMask, zoom]);

  const toDoc = (e: { clientX: number; clientY: number }): Pt => {
    const r = paperRef.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / zoom, y: (e.clientY - r.top) / zoom };
  };

  // ── Encaixe nas guias, bordas, centro e grade ──
  const snap = (ls: Layer[], dx: number, dy: number) => {
    const d = docRef.current!;
    const thr = 6 / zoom;
    const b = unionBounds(ls.map((l) => ({ ...l, x: l.x + dx, y: l.y + dy })));
    const gridT = (vals: number[]) => (grid.snap ? vals.map((v) => Math.round(v / grid.size) * grid.size) : []);
    const best = (vals: number[], targets: number[]) => {
      let m: number | null = null;
      for (const v of vals) for (const t of targets) if (Math.abs(t - v) < thr && (m === null || Math.abs(t - v) < Math.abs(m))) m = t - v;
      return m ?? 0;
    };
    const xs = [b.x1, (b.x1 + b.x2) / 2, b.x2], ys = [b.y1, (b.y1 + b.y2) / 2, b.y2];
    return {
      dx: dx + best(xs, [0, d.w / 2, d.w, ...guides.v, ...gridT(xs)]),
      dy: dy + best(ys, [0, d.h / 2, d.h, ...guides.h, ...gridT(ys)]),
    };
  };

  // ── Remoção de fundo (IA local) ──
  const removeBackground = async (id: string) => {
    const d0 = docRef.current;
    const l = d0?.layers.find((x) => x.id === id);
    if (!l || l.kind !== "image" || bgJob) return;
    setError(null);
    setBgJob({ stage: "Preparando…", pct: null });
    try {
      const blob = await new Promise<Blob>((res, rej) => l.src.toBlob((b) => (b ? res(b) : rej(new Error("Não foi possível ler a imagem."))), "image/png"));
      workerRef.current ??= new Worker(new URL("../../workers/bgremove.worker.ts", import.meta.url), { type: "module" });
      const w = workerRef.current;
      const out = await new Promise<{ alpha: Uint8Array; width: number; height: number }>((resolve, reject) => {
        w.onmessage = (ev: MessageEvent) => {
          const m = ev.data;
          if (m.type === "download") setBgJob({ stage: "Baixando o modelo (só na primeira vez)…", pct: m.total ? Math.round((m.loaded / m.total) * 100) : null });
          else if (m.type === "running") setBgJob({ stage: "Recortando o fundo…", pct: null });
          else if (m.type === "done") resolve(m);
          else if (m.type === "error") reject(new Error(m.message));
        };
        w.onerror = (ev) => reject(new Error(ev.message || "Falha ao carregar o modelo."));
        w.postMessage({ blob, model: "fast", origin: location.origin });
      });
      const mask = maskFromAlpha(out.alpha, out.width, out.height);
      const d = docRef.current!;
      commit({ ...d, layers: d.layers.map((x) => (x.id === id ? { ...x, mask } : x)) });
      say("Fundo removido. Use a borracha (E) em “Restaurar” ou “Apagar” para ajustar a máscara.");
    } catch (e) {
      workerRef.current?.terminate(); workerRef.current = null;
      setError(`Não foi possível remover o fundo: ${toUserMessage(e)}`);
    } finally { setBgJob(null); }
  };

  // ── Seleção de pixels ──
  const modeFrom = (e: { shiftKey: boolean; altKey: boolean }): SelMode => (e.shiftKey && e.altKey ? "inter" : e.shiftKey ? "add" : e.altKey ? "sub" : selMode);
  const applySel = (shape: HTMLCanvasElement | null, mode: SelMode, feath = feather) => {
    const d = docRef.current; if (!d) return;
    if (!shape) { if (mode === "new") setSelMask(null); return; }
    const next = combineSel(selMask, shape, mode, feath);
    setSelMask(next && selBounds(next) ? next : null);
  };
  const selectAll = () => { const d = docRef.current; if (d) setSelMask(allSel(d.w, d.h)); };
  const deselect = () => setSelMask(null);
  const invertSelection = () => { const d = docRef.current; if (d) setSelMask(invertSel(selMask, d.w, d.h)); };
  /** Seleciona os pixels da camada (como Ctrl+clique na miniatura do Photoshop). */
  const selectLayerPixels = (id = sel) => {
    const d = docRef.current; if (!d || !id) return;
    const set = withDescendants(d.layers, [id]);
    const sub = d.layers.filter((l) => set.has(l.id)).map((l) => (l.id === id ? { ...l, parent: null, opacity: 100 } : l));
    const c = renderLayers(d, sub);
    setSelMask(selBounds(c) ? c : null);
  };
  /** Composição usada para amostrar cores (varinha, balde). */
  const sampleCanvas = () => {
    const d = docRef.current!;
    if (sampleAll || !leaf) return renderToCanvas(d);
    return renderLayers(d, [{ ...leaf, parent: null }]);
  };
  const needLeaf = (what: string) => { say(`Selecione uma camada (não um grupo) para ${what}.`); };
  /** Apaga a área selecionada na camada (pela máscara da camada, sem destruir o original). */
  const eraseSelection = () => {
    const d = docRef.current; if (!d || !selMask) return;
    if (!leaf) return needLeaf("apagar a seleção");
    const m = cloneMask(leaf), x = m.getContext("2d")!;
    setLayerSpace(x, leaf, m.width, m.height);
    x.globalCompositeOperation = "destination-out"; x.drawImage(selMask, 0, 0);
    commit({ ...d, layers: d.layers.map((l) => (l.id === leaf.id ? { ...l, mask: m } : l)) });
  };
  const maskFromSelection = () => {
    const d = docRef.current; if (!d || !selMask) return;
    if (!leaf) return needLeaf("criar a máscara");
    const sz = leaf.mask ? { w: leaf.mask.width, h: leaf.mask.height } : maskSize(leaf);
    const m = selInLayer(selMask, leaf, sz.w, sz.h);
    commit({ ...d, layers: d.layers.map((l) => (l.id === leaf.id ? { ...l, mask: m } : l)) });
    say("A máscara da camada agora mostra só a área selecionada.");
  };
  /** Camada via cópia (Ctrl+J) ou via recorte (Ctrl+Shift+J). */
  const layerViaCopy = (cut: boolean) => {
    const d = docRef.current; if (!d || !selMask) return;
    if (!leaf) return needLeaf("copiar a seleção");
    const c = renderLayers(d, [{ ...leaf, parent: null, opacity: 100, blend: "source-over", fx: null, clip: false }]);
    const x = c.getContext("2d")!; x.globalCompositeOperation = "destination-in"; x.drawImage(selMask, 0, 0);
    const t = trimCanvas(c);
    if (!t) { say("A seleção não tem pixels desta camada."); return; }
    const img = { ...newImage(t.canvas, `${leaf.name} (${cut ? "recorte" : "cópia"})`, t.x, t.y, t.w, t.h), parent: leaf.parent ?? null };
    let ls = insertAbove(d.layers, [leaf.id], [img]);
    if (cut) {
      const m = cloneMask(leaf), mx = m.getContext("2d")!;
      setLayerSpace(mx, leaf, m.width, m.height); mx.globalCompositeOperation = "destination-out"; mx.drawImage(selMask, 0, 0);
      ls = ls.map((l) => (l.id === leaf.id ? { ...l, mask: m } : l));
    }
    commit({ ...d, layers: ls }); setSel(img.id); setSelMask(null);
  };
  /** Nova camada de imagem a partir de uma tela do tamanho do documento, acima da selecionada. */
  const addPixelLayer = (c: HTMLCanvasElement, layerName: string) => {
    const d = docRef.current!;
    const t = trimCanvas(c);
    if (!t) { say("Nada para preencher aqui."); return; }
    const img = { ...newImage(t.canvas, layerName, t.x, t.y, t.w, t.h), parent: selected?.kind === "group" ? selected.id : selected?.parent ?? null };
    const ls = selected ? insertAbove(d.layers, [selected.id], [img]) : [...d.layers, img];
    commit({ ...d, layers: ls }); setSel(img.id);
  };
  const fillSelection = (useColor = color) => {
    const d = docRef.current; if (!d) return;
    const c = newCanvas(d.w, d.h), x = c.getContext("2d")!;
    x.fillStyle = useColor; x.fillRect(0, 0, d.w, d.h);
    if (selMask) { x.globalCompositeOperation = "destination-in"; x.drawImage(selMask, 0, 0); }
    addPixelLayer(c, "Preenchimento");
  };
  const strokeSelection = (width: number) => {
    const d = docRef.current; if (!d || !selMask) return;
    const c = newCanvas(d.w, d.h), x = c.getContext("2d")!;
    const tinted = newCanvas(d.w, d.h), tx = tinted.getContext("2d")!;
    tx.drawImage(selMask, 0, 0); tx.globalCompositeOperation = "source-in"; tx.fillStyle = color; tx.fillRect(0, 0, d.w, d.h);
    // contorno pelo lado de fora: soma de discos pequenos até a largura pedida
    let done = 0, step = 1, cur = tinted;
    while (done < width) {
      const s = Math.min(step, width - done), n = newCanvas(d.w, d.h), nx = n.getContext("2d")!;
      nx.drawImage(cur, 0, 0);
      for (let i = 0; i < 16; i++) { const a = (i * Math.PI) / 8; nx.drawImage(cur, Math.cos(a) * s, Math.sin(a) * s); }
      cur = n; done += s; step = Math.min(step * 2, 32);
    }
    x.drawImage(cur, 0, 0);
    x.globalCompositeOperation = "destination-out"; x.drawImage(selMask, 0, 0);
    addPixelLayer(c, "Traçado");
  };
  const cropToSelection = () => {
    const d = docRef.current; if (!d || !selMask) return;
    const b = selBounds(selMask); if (!b) return;
    commit(cropDoc(d, b.x, b.y, b.w, b.h)); setSelMask(null);
  };

  // ── Filtros ──
  const filterTarget = (): { d: Doc; l: ImageLayer } | null => {
    const d = docRef.current; if (!d) return null;
    if (!selected) { say("Selecione uma camada para aplicar o filtro."); return null; }
    let base = d;
    if (selected.kind !== "image") { const r = rasterize(d, selected.id); if (!r) return null; base = r; }
    const l = base.layers.find((x) => x.id === selected.id);
    return l && l.kind === "image" ? { d: base, l } : null;
  };
  const filtered = (l: ImageLayer, def: FilterDef, params: Record<string, number>) => {
    const out = runFilter(l.src, def.id, params);
    return selMask ? mixBySelection(l.src, out, selInLayer(selMask, l, l.src.width, l.src.height)) : out;
  };
  const openFilter = (id: string) => {
    const def = FILTERS.find((f) => f.id === id)!;
    const t = filterTarget(); if (!t) return;
    if (!def.params.length) { // sem ajustes: aplica direto
      commit({ ...t.d, layers: t.d.layers.map((x) => (x.id === t.l.id ? { ...t.l, src: filtered(t.l, def, {}) } : x)) });
      say(`${def.label} aplicado.`);
      return;
    }
    setFilter({ def, params: filterDefaults(def), preview: true, layerId: t.l.id, base: t.d, original: docRef.current! });
  };
  const filterResult = (f: NonNullable<typeof filter>) => {
    const l = f.base.layers.find((x) => x.id === f.layerId) as ImageLayer;
    return { ...f.base, layers: f.base.layers.map((x) => (x.id === l.id ? { ...l, src: filtered(l, f.def, f.params) } : x)) };
  };
  useEffect(() => {
    if (!filter) return;
    const t = setTimeout(() => setDoc(filter.preview ? filterResult(filter) : filter.original), 120);
    return () => clearTimeout(t);
  }, [filter]); // eslint-disable-line react-hooks/exhaustive-deps
  const applyFilter = () => {
    if (!filter) return;
    const res = filterResult(filter);
    docRef.current = filter.original; // o desfazer volta ao estado antes do filtro
    setFilter(null);
    commit(res);
    say(`${filter.def.label} aplicado.`);
  };
  function cancelFilter() {
    setFilter((f) => { if (f) setDoc(f.original); return null; });
  }

  // ── Interação na imagem ──
  type Drag =
    | { kind: "move"; start: Pt; ids: string[]; l0s: Layer[]; before: Doc; moved: boolean }
    | { kind: "resize" | "rotate"; start: Pt; l0: Layer; kids0: Layer[]; before: Doc; handle?: Handle; a0?: number; moved: boolean }
    | { kind: "draw"; start: Pt; l0: Layer; before: Doc; moved: boolean }
    | { kind: "brush"; pts: number[]; id: string; before: Doc; moved: boolean }
    | { kind: "erase"; last: Pt; id: string; mask: HTMLCanvasElement; before: Doc; moved: boolean }
    | { kind: "marquee"; start: Pt; base: string[]; moved: boolean }
    | { kind: "selRect"; start: Pt; mode: SelMode; ellipse: boolean; moved: boolean }
    | { kind: "lasso"; pts: Pt[]; mode: SelMode; moved: boolean }
    | { kind: "gradient"; start: Pt; moved: boolean }
    | { kind: "retouch"; id: string; last: Pt; src: HTMLCanvasElement; from: HTMLCanvasElement; ox: number; oy: number; before: Doc; moved: boolean }
    | { kind: "pan"; cx: number; cy: number; sl: number; st: number; moved: boolean };
  const drag = useRef<Drag | null>(null);
  const pick = (p: Pt, secondary: boolean) => {
    const c = cvRef.current; if (!c) return;
    const x = clampInt(p.x, 0, c.width - 1), y = clampInt(p.y, 0, c.height - 1);
    const px = c.getContext("2d")!.getImageData(x, y, 1, 1).data;
    if (px[3] === 0) { say("Ponto transparente: nenhuma cor escolhida."); return; }
    const hex = toHex(px[0], px[1], px[2]);
    if (secondary) setColor2(hex); else setColor(hex);
    say(`Cor ${secondary ? "secundária" : "escolhida"}: ${hex}`);
  };
  /** Camada a selecionar a partir de um clique: o grupo mais externo, ou a própria camada. */
  const pickTarget = (hit: Layer) => {
    const d = docRef.current!;
    if (autoSel === "layer") return hit;
    const anc = ancestors(d.layers, hit); // do mais próximo ao mais externo
    // se algo dentro de um desses grupos já está selecionado, o clique fica dentro dele
    for (let i = 0; i < anc.length; i++) {
      const g = anc[i];
      if (selIds.some((id) => id !== g.id && descendants(d.layers, g.id).some((k) => k.id === id))) return i === 0 ? hit : anc[i - 1];
    }
    return anc.length ? anc[anc.length - 1] : hit;
  };
  const bucketFill = (p: Pt) => {
    const d = docRef.current!;
    const s = sampleCanvas();
    const reg = floodRegion(s.getContext("2d")!.getImageData(0, 0, d.w, d.h), p.x, p.y, tolerance, contiguous);
    const c = alphaToCanvas(reg, d.w, d.h), x = c.getContext("2d")!;
    x.globalCompositeOperation = "source-in"; x.fillStyle = color; x.fillRect(0, 0, d.w, d.h);
    if (selMask) { x.globalCompositeOperation = "destination-in"; x.drawImage(selMask, 0, 0); }
    addPixelLayer(c, "Preenchimento");
  };
  const wandSelect = (p: Pt, mode: SelMode) => {
    const d = docRef.current!;
    const s = sampleCanvas();
    const reg = floodRegion(s.getContext("2d")!.getImageData(0, 0, d.w, d.h), p.x, p.y, tolerance, contiguous);
    applySel(alphaToCanvas(reg, d.w, d.h), mode, 0);
  };
  const makeGradient = (a: Pt, b: Pt) => {
    const d = docRef.current!;
    const c = newCanvas(d.w, d.h), x = c.getContext("2d")!;
    const g = gradType === "radial" ? x.createRadialGradient(a.x, a.y, 0, a.x, a.y, Math.max(1, Math.hypot(b.x - a.x, b.y - a.y))) : x.createLinearGradient(a.x, a.y, b.x, b.y);
    g.addColorStop(0, color);
    g.addColorStop(1, gradFade ? `${color}00` : color2);
    x.fillStyle = g; x.fillRect(0, 0, d.w, d.h);
    if (selMask) { x.globalCompositeOperation = "destination-in"; x.drawImage(selMask, 0, 0); }
    addPixelLayer(c, "Degradê");
  };
  const retouchMode = (): RetouchMode => (tool === "clone" ? "clone" : tool === "blurTool" ? blurMode : dodgeMode);
  const retouchSegment = (a: Pt, b: Pt, first: boolean) => {
    const g = drag.current; if (!g || g.kind !== "retouch") return;
    const d = docRef.current!;
    const l = d.layers.find((x) => x.id === g.id) as ImageLayer;
    const A = docToSrc(l, a, g.src.width, g.src.height), B = docToSrc(l, b, g.src.width, g.src.height);
    const r = Math.max(1, (rtSize / 2) * (g.src.width / Math.max(1, l.w)));
    const steps = Math.max(1, Math.ceil(Math.hypot(B.x - A.x, B.y - A.y) / Math.max(1, r / 4)));
    const mode = retouchMode();
    let prev = A;
    for (let i = first ? 0 : 1; i <= steps; i++) {
      const c = { x: A.x + ((B.x - A.x) * i) / steps, y: A.y + ((B.y - A.y) * i) / steps };
      dab(g.src, mode, c, r, rtStrength / 100, { from: g.from, ox: g.ox, oy: g.oy, prev });
      prev = c;
      if (first) break;
    }
    setDoc({ ...d, layers: d.layers.map((x) => (x.id === g.id ? { ...l, src: g.src } : x)) });
  };
  const childParent = () => (selected?.kind === "group" ? selected.id : selected?.parent ?? null);

  const onPaperDown = (e: RPE<HTMLDivElement>) => {
    const d = docRef.current;
    setMenu(null);
    if (!d || crop) return;
    const el = e.currentTarget;
    if (e.button === 1 || tool === "hand" || spaceDown) {
      const st = stageRef.current!;
      e.preventDefault(); el.setPointerCapture(e.pointerId);
      drag.current = { kind: "pan", cx: e.clientX, cy: e.clientY, sl: st.scrollLeft, st: st.scrollTop, moved: false };
      return;
    }
    if (e.button !== 0) return;
    const p = toDoc(e);
    const handle = (e.target as HTMLElement).dataset.h as Handle | "rot" | undefined;
    if (tool === "picker") { pick(p, e.altKey); return; }
    if (tool === "bucket") { bucketFill(p); return; }
    if (tool === "wand") { wandSelect(p, modeFrom(e)); return; }
    if (tool === "text") {
      const t = newText("Seu texto", 0, 0, Math.max(16, Math.round(Math.min(d.w, d.h) / 10)));
      const placed = { ...t, x: p.x - t.w / 2, y: p.y - t.h / 2, parent: childParent() };
      commit({ ...d, layers: [...d.layers, placed] }); setSel(placed.id); setToolState("select");
      setTimeout(() => { textRef.current?.focus(); textRef.current?.select(); }, 50);
      return;
    }
    if (RETOUCH.includes(tool)) {
      if (tool === "clone" && e.altKey) { setCloneSrc(p); say("Origem do carimbo definida. Agora pinte onde quer copiar."); return; }
      const target = leaf ?? hitTest(d.layers, p, 0, true);
      if (!target || target.kind !== "image") { say("O retoque funciona em camadas de imagem. Use “Rasterizar” nas formas e textos."); return; }
      if (tool === "clone" && !cloneSrc) { say("Segure Alt e clique na imagem para escolher a origem do carimbo."); return; }
      e.preventDefault(); el.setPointerCapture(e.pointerId);
      const src = copyCanvas(target.src);
      let ox = 0, oy = 0;
      if (tool === "clone" && cloneSrc) {
        const a = docToSrc(target, p, src.width, src.height), b = docToSrc(target, cloneSrc, src.width, src.height);
        ox = b.x - a.x; oy = b.y - a.y;
      }
      setSel(target.id);
      drag.current = { kind: "retouch", id: target.id, last: p, src, from: target.src, ox, oy, before: d, moved: true };
      retouchSegment(p, p, true);
      return;
    }
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    if (tool === "marquee" || tool === "marqueeEllipse") { drag.current = { kind: "selRect", start: p, mode: modeFrom(e), ellipse: tool === "marqueeEllipse", moved: false }; return; }
    if (tool === "lasso") { drag.current = { kind: "lasso", pts: [p], mode: modeFrom(e), moved: false }; setSelShape({ kind: "lasso", pts: [p] }); return; }
    if (tool === "gradient") { drag.current = { kind: "gradient", start: p, moved: false }; setGradLine({ a: p, b: p }); return; }
    if (tool === "brush") {
      const b = { ...newBrush([p.x, p.y], color, brushSize, brushOpacity), parent: childParent() };
      setDoc({ ...d, layers: [...d.layers, b] });
      drag.current = { kind: "brush", pts: [p.x, p.y], id: b.id, before: d, moved: false };
      return;
    }
    if (tool === "eraser") {
      const target = leaf ?? hitTest(d.layers, p, 0, true);
      if (!target) { say("Clique sobre uma camada (ou selecione uma) para apagar partes dela."); drag.current = null; return; }
      const mask = cloneMask(target);
      paintMask(mask, target, p, p, eraserSize, eraserMode, eraserSoft ? 0.4 : 1);
      setSel(target.id);
      setDoc({ ...d, layers: d.layers.map((l) => (l.id === target.id ? { ...l, mask } : l)) });
      drag.current = { kind: "erase", last: p, id: target.id, mask, before: d, moved: true };
      return;
    }
    if (SHAPES.includes(tool)) {
      const shape = { ...newShape(tool as ShapeKind, p.x, p.y, 0, 0, isLineKind(tool as ShapeKind) ? { stroke: color } : { fill: color }), parent: childParent() };
      setDoc({ ...d, layers: [...d.layers, shape] }); setSel(shape.id);
      drag.current = { kind: "draw", start: p, l0: shape, before: d, moved: false };
      return;
    }
    // Selecionar e mover
    if (handle && selected) {
      const c = center(selected);
      drag.current = {
        kind: handle === "rot" ? "rotate" : "resize", start: p, l0: selected, kids0: selected.kind === "group" ? descendants(d.layers, selected.id) : [], before: d,
        handle: handle !== "rot" ? handle : undefined, a0: (Math.atan2(p.y - c.y, p.x - c.x) * 180) / Math.PI, moved: false,
      };
      return;
    }
    const hit = hitTest(d.layers, p, 4 / zoom);
    const additive = e.shiftKey || e.ctrlKey || e.metaKey;
    if (!hit) {
      if (!additive) setSelIds([]);
      drag.current = { kind: "marquee", start: p, base: additive ? selIds : [], moved: false };
      return;
    }
    const target = pickTarget(hit);
    let ids = selIds;
    if (additive) { ids = selIds.includes(target.id) ? selIds.filter((x) => x !== target.id) : [...selIds, target.id]; setSelIds(ids); }
    else if (!selIds.includes(target.id)) { ids = [target.id]; setSelIds(ids); }
    const movable = topmost(d.layers, ids).map((id) => d.layers.find((l) => l.id === id)!).filter((l) => l && !l.locked && !ancestors(d.layers, l).some((g) => g.locked));
    if (!movable.length) { drag.current = null; return; }
    drag.current = { kind: "move", start: p, ids: movable.map((l) => l.id), l0s: movable, before: d, moved: false };
  };
  const onPaperMove = (e: RPE<HTMLDivElement>) => {
    const p = toDoc(e);
    setCursor(p);
    const g = drag.current, d = docRef.current;
    if (!g || !d) return;
    g.moved = true;
    if (g.kind === "pan") {
      const st = stageRef.current!;
      st.scrollLeft = g.sl - (e.clientX - g.cx); st.scrollTop = g.st - (e.clientY - g.cy);
      return;
    }
    if (g.kind === "selRect") {
      let w = p.x - g.start.x, h = p.y - g.start.y;
      if (e.shiftKey && g.mode === "new") { const m = Math.max(Math.abs(w), Math.abs(h)); w = Math.sign(w || 1) * m; h = Math.sign(h || 1) * m; }
      setSelShape({ kind: g.ellipse ? "ellipse" : "rect", r: { x: Math.min(g.start.x, g.start.x + w), y: Math.min(g.start.y, g.start.y + h), w: Math.abs(w), h: Math.abs(h) } });
      return;
    }
    if (g.kind === "lasso") { g.pts.push(p); setSelShape({ kind: "lasso", pts: [...g.pts] }); return; }
    if (g.kind === "gradient") {
      let b = p;
      if (e.shiftKey) { const a = Math.round(Math.atan2(p.y - g.start.y, p.x - g.start.x) / (Math.PI / 4)) * (Math.PI / 4), len = Math.hypot(p.x - g.start.x, p.y - g.start.y); b = { x: g.start.x + Math.cos(a) * len, y: g.start.y + Math.sin(a) * len }; }
      setGradLine({ a: g.start, b });
      return;
    }
    if (g.kind === "retouch") { retouchSegment(g.last, p, false); g.last = p; return; }
    if (g.kind === "marquee") {
      const r = { x: Math.min(g.start.x, p.x), y: Math.min(g.start.y, p.y), w: Math.abs(p.x - g.start.x), h: Math.abs(p.y - g.start.y) };
      setMarquee(r);
      const inside = kidsOf(d.layers, null).filter((l) => {
        if (!l.visible || l.locked) return false;
        const b = bounds(l);
        return b.x1 < r.x + r.w && b.x2 > r.x && b.y1 < r.y + r.h && b.y2 > r.y;
      }).map((l) => l.id);
      setSelIds([...new Set([...g.base, ...inside])]);
      return;
    }
    if (g.kind === "brush") {
      const lx = g.pts[g.pts.length - 2], ly = g.pts[g.pts.length - 1];
      if (Math.hypot(p.x - lx, p.y - ly) < Math.max(0.75, 1.5 / zoom)) return;
      g.pts.push(p.x, p.y);
      const cur = d.layers.find((l) => l.id === g.id);
      const b = newBrush(g.pts, color, brushSize, brushOpacity);
      setDoc({ ...d, layers: d.layers.map((l) => (l.id === g.id ? { ...b, id: g.id, parent: cur?.parent ?? null } : l)) });
      return;
    }
    if (g.kind === "erase") {
      const l = d.layers.find((x) => x.id === g.id)!;
      paintMask(g.mask, l, g.last, p, eraserSize, eraserMode, eraserSoft ? 0.4 : 1);
      g.last = p;
      setDoc({ ...d, layers: [...d.layers] });
      return;
    }
    if (g.kind === "move") {
      let dx = p.x - g.start.x, dy = p.y - g.start.y;
      if (!e.altKey) ({ dx, dy } = snap(g.l0s, dx, dy));
      setDoc({ ...d, layers: translate(g.before.layers, g.ids, dx, dy) });
      return;
    }
    const l0 = g.l0;
    let n: Layer;
    if (g.kind === "draw") {
      let w = p.x - g.start.x, h = p.y - g.start.y;
      if (e.shiftKey) {
        if (l0.kind === "line" || l0.kind === "arrow") { // 0°, 45°, 90°…
          const a = Math.round(Math.atan2(h, w) / (Math.PI / 4)) * (Math.PI / 4), len = Math.hypot(w, h);
          w = Math.cos(a) * len; h = Math.sin(a) * len;
        } else { const m = Math.max(Math.abs(w), Math.abs(h)); w = Math.sign(w || 1) * m; h = Math.sign(h || 1) * m; }
      }
      const lineish = l0.kind === "line" || l0.kind === "arrow";
      n = { ...l0, x: Math.min(g.start.x, g.start.x + w), y: Math.min(g.start.y, g.start.y + h), w: Math.abs(w), h: Math.abs(h),
        flipX: lineish ? w < 0 : false, flipY: lineish ? h < 0 : (l0.kind === "triangle" || l0.kind === "star") && h < 0 };
    } else if (g.kind === "rotate") {
      const c = center(l0);
      const a = (Math.atan2(p.y - c.y, p.x - c.x) * 180) / Math.PI;
      if (l0.kind === "group") {
        let delta = a - (g.a0 ?? 0);
        if (e.shiftKey) delta = Math.round(delta / 15) * 15;
        setDoc({ ...d, layers: rotateGroup(g.before.layers, l0, g.kids0, delta) });
        return;
      }
      let r = a + 90;
      if (e.shiftKey) r = Math.round(r / 15) * 15;
      n = { ...l0, rotation: norm(r) };
    } else {
      const h = g.handle!;
      const sx = h.includes("e") ? 1 : h.includes("w") ? -1 : 0, sy = h.includes("s") ? 1 : h.includes("n") ? -1 : 0;
      const ld = rotatePt({ x: p.x - g.start.x, y: p.y - g.start.y }, -l0.rotation);
      let w = Math.max(2, l0.w + sx * ld.x), hh = Math.max(2, l0.h + sy * ld.y);
      const keep = l0.kind === "text" || (l0.kind === "image" || l0.kind === "group" ? !e.shiftKey && !!sx && !!sy : e.shiftKey);
      if (keep) {
        const k = sx && sy ? Math.max(w / l0.w, hh / l0.h) : sx ? w / l0.w : hh / l0.h;
        w = Math.max(2, l0.w * k); hh = Math.max(2, l0.h * k);
      }
      const shift = rotatePt({ x: (sx * (w - l0.w)) / 2, y: (sy * (hh - l0.h)) / 2 }, l0.rotation);
      const c = center(l0);
      n = { ...l0, w, h: hh, x: c.x + shift.x - w / 2, y: c.y + shift.y - hh / 2 };
      if (l0.kind === "group") { setDoc({ ...d, layers: resizeGroup(g.before.layers, l0, g.kids0, n) }); return; }
      if (n.kind === "text" && l0.kind === "text") {
        const t = fitText({ ...n, size: Math.max(4, Math.round(l0.size * (w / l0.w))) } as TextLayer, true);
        const cc = { x: c.x + shift.x, y: c.y + shift.y };
        n = { ...t, x: cc.x - t.w / 2, y: cc.y - t.h / 2 };
      }
    }
    setDoc({ ...d, layers: d.layers.map((l) => (l.id === l0.id ? n : l)) });
  };
  const onPaperUp = () => {
    const g = drag.current, d = docRef.current;
    drag.current = null;
    setMarquee(null);
    if (!g || !d || g.kind === "pan" || g.kind === "marquee") return;
    if (g.kind === "selRect") {
      const r = selShape && selShape.kind !== "lasso" ? selShape.r : null;
      setSelShape(null);
      if (!r || r.w < 2 || r.h < 2) { if (g.mode === "new") deselect(); return; }
      applySel(shapeSel(d.w, d.h, (x) => (g.ellipse ? x.ellipse(r.x + r.w / 2, r.y + r.h / 2, r.w / 2, r.h / 2, 0, 0, Math.PI * 2) : x.rect(r.x, r.y, r.w, r.h))), g.mode);
      return;
    }
    if (g.kind === "lasso") {
      setSelShape(null);
      if (g.pts.length < 3) { if (g.mode === "new") deselect(); return; }
      applySel(shapeSel(d.w, d.h, (x) => { x.moveTo(g.pts[0].x, g.pts[0].y); for (const q of g.pts.slice(1)) x.lineTo(q.x, q.y); x.closePath(); }), g.mode);
      return;
    }
    if (g.kind === "gradient") {
      const line = gradLine; setGradLine(null);
      if (line && Math.hypot(line.b.x - line.a.x, line.b.y - line.a.y) > 2) makeGradient(line.a, line.b);
      return;
    }
    if (g.kind === "draw") {
      const l = d.layers.find((x) => x.id === g.l0.id)!;
      const tiny = l.w < 3 && l.h < 3;
      // Clique sem arrastar: cria a forma num tamanho padrão
      const s = Math.round(Math.min(d.w, d.h) / 4);
      const fixed = tiny ? (l.kind === "line" || l.kind === "arrow" ? { ...l, w: s, h: 0.01, flipY: false, flipX: false } : { ...l, x: l.x - s / 2, y: l.y - s / 2, w: s, h: s }) : l;
      docRef.current = g.before;
      commit({ ...d, layers: d.layers.map((x) => (x.id === fixed.id ? fixed : x)) });
      setToolState("select");
      return;
    }
    if (g.kind === "brush") {
      // Com seleção ativa, o traço fica só dentro dela (máscara da camada)
      let out = d;
      if (selMask) {
        const b = d.layers.find((x) => x.id === g.id)!;
        const sz = maskSize(b);
        out = { ...d, layers: d.layers.map((x) => (x.id === g.id ? { ...x, mask: selInLayer(selMask, b, sz.w, sz.h) } : x)) };
      }
      docRef.current = g.before; commit(out); return;
    }
    if (g.moved && d !== g.before) { docRef.current = g.before; commit(d); }
  };

  // ── Camadas ──
  const removeLayers = (ids = selIds) => {
    const d = docRef.current; if (!d || !ids.length) return;
    commit({ ...d, layers: opRemove(d.layers, ids) });
    setSelIds((s) => s.filter((x) => !ids.includes(x)));
  };
  const duplicate = () => {
    const d = docRef.current; if (!d || !selLayers.length) return;
    const { copies, tops } = cloneLayers(d.layers, selIds, 12, true);
    commit({ ...d, layers: insertAbove(d.layers, selIds, copies) });
    setSelIds(tops);
  };
  const copy = () => {
    const d = docRef.current; if (!d || !selLayers.length) return;
    const set = withDescendants(d.layers, selIds);
    clipRef.current = { layers: d.layers.filter((l) => set.has(l.id)), tops: topmost(d.layers, selIds) };
    navigator.clipboard?.writeText(`${CLIP_MARK}${selLayers.length}`).catch(() => {});
    say(`${clipRef.current.tops.length} camada(s) copiada(s).`);
  };
  const paste = () => {
    const d = docRef.current; if (!d || !clipRef.current.tops.length) return;
    const { copies, tops } = cloneLayers(clipRef.current.layers, clipRef.current.tops, 16, false);
    commit({ ...d, layers: [...d.layers, ...copies] });
    setSelIds(tops);
    clipRef.current = { layers: copies, tops };
  };
  const doGroup = () => {
    const d = docRef.current; if (!d || !selIds.length) return;
    const r = groupLayers(d.layers, selIds);
    if (!r) return;
    commit({ ...d, layers: r.layers }); setSel(r.id);
  };
  const doUngroup = (id = sel) => {
    const d = docRef.current; if (!d || !id) return;
    const g = d.layers.find((l) => l.id === id);
    if (!g || g.kind !== "group") return;
    const r = ungroup(d.layers, id);
    commit({ ...d, layers: r.layers }); setSelIds(r.kids);
  };
  const doRasterize = (id = sel) => {
    const d = docRef.current; if (!d || !id) return;
    const r = rasterize(d, id); if (r) commit(r);
  };
  const mergeDown = () => {
    const d = docRef.current; if (!d) return;
    if (selIds.length > 1) { const r = mergeLayers(d, selIds); if (r) { commit(r.doc); setSel(r.id); } return; }
    if (!sel) return;
    const below = siblingBelow(d.layers, sel);
    if (!below) { say("Não há camada abaixo para mesclar."); return; }
    const r = mergeLayers(d, [below.id, sel], below.name);
    if (r) { commit(r.doc); setSel(r.id); }
  };
  const mergeVisible = () => {
    const d = docRef.current; if (!d) return;
    const r = mergeLayers(d, kidsOf(d.layers, null).filter((l) => l.visible).map((l) => l.id), "Visíveis");
    if (r) { commit(r.doc); setSel(r.id); }
  };
  const doFlatten = () => { const d = docRef.current; if (d) { commit(flatten(d)); setSelIds([]); } };
  /** Ordem entre irmãs: "front" e "back" vão ao extremo; "up" e "down" andam uma posição. */
  const reorder = (how: "front" | "back" | "up" | "down") => {
    const d = docRef.current; if (!d || !selIds.length) return;
    const ls = [...d.layers];
    for (const id of topmost(d.layers, selIds)) {
      const l = ls.find((x) => x.id === id)!;
      const sibs = kidsOf(ls, l.parent ?? null);
      const i = sibs.findIndex((x) => x.id === id);
      const j = how === "front" ? sibs.length - 1 : how === "back" ? 0 : how === "up" ? i + 1 : i - 1;
      if (j < 0 || j >= sibs.length || j === i) continue;
      const target = sibs[j];
      ls.splice(ls.indexOf(l), 1);
      const ti = ls.indexOf(target);
      ls.splice(how === "front" || how === "up" ? ti + 1 : ti, 0, l);
    }
    if (ls.every((l, i) => l === d.layers[i])) return;
    commit({ ...d, layers: ls });
  };
  /** Alinha as camadas selecionadas entre si (2 ou mais) ou ao documento (1). */
  const align = (how: AlignHow) => {
    const d = docRef.current; if (!d || !selLayers.length) return;
    const ref = selLayers.length > 1 ? unionBounds(selLayers) : { x1: 0, y1: 0, x2: d.w, y2: d.h };
    const moves = new Map<string, { dx: number; dy: number }>();
    for (const l of selLayers) {
      if (l.locked) continue;
      const b = bounds(l);
      const dx = how === "left" ? ref.x1 - b.x1 : how === "right" ? ref.x2 - b.x2 : how === "hcenter" ? (ref.x1 + ref.x2) / 2 - (b.x1 + b.x2) / 2 : 0;
      const dy = how === "top" ? ref.y1 - b.y1 : how === "bottom" ? ref.y2 - b.y2 : how === "vcenter" ? (ref.y1 + ref.y2) / 2 - (b.y1 + b.y2) / 2 : 0;
      moves.set(l.id, { dx, dy });
    }
    commit({ ...d, layers: translateEach(d.layers, moves) });
  };
  const toggleLock = () => {
    const allLocked = selLayers.every((l) => l.locked);
    mutateMany(selIds, (l) => ({ ...l, locked: !allLocked }));
  };
  const toggleClip = () => { if (selected) patch({ clip: !selected.clip }); };
  const flipLayer = (horizontal: boolean) => {
    const d = docRef.current; if (!d || !selected) return;
    if (selected.kind === "group") commit({ ...d, layers: flipGroup(d.layers, selected.id, horizontal) });
    else patch(horizontal ? { flipX: !selected.flipX } : { flipY: !selected.flipY });
  };
  const maskAction = (how: "invert" | "clear" | "bake") => {
    if (!selected) return;
    if (how === "invert") mutate((l) => ({ ...l, mask: invertMask(l) }));
    else if (how === "clear") mutate((l) => ({ ...l, mask: null }));
    else if (selected.kind === "image") mutate((l) => bakeImageMask(l as ImageLayer));
  };

  // Lista de camadas em árvore (de cima para baixo, como no painel do Photoshop)
  const rows = useMemo(() => {
    const out: { l: Layer; depth: number }[] = [];
    const walk = (p: string | null, depth: number) => {
      for (const l of [...kidsOf(layers, p)].reverse()) {
        out.push({ l, depth });
        if (l.kind === "group" && !collapsed.has(l.id)) walk(l.id, depth + 1);
      }
    };
    walk(null, 0);
    return out;
  }, [layers, collapsed]);
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  /** Solta a camada id na posição visual vi (antes da linha vi). */
  const dropAt = (id: string, vi: number) => {
    const d = docRef.current; if (!d) return;
    const rs = rowsRef.current;
    const sub = withDescendants(d.layers, [id]);
    const ref = rs[vi]?.l;
    if (ref && sub.has(ref.id)) return;
    const l = d.layers.find((x) => x.id === id)!;
    const ls = d.layers.filter((x) => x.id !== id);
    if (!ref) { ls.unshift({ ...l, parent: null }); commit({ ...d, layers: ls }); return; }
    const parent = ref.parent ?? null;
    if (parent && sub.has(parent)) return;
    const ri = ls.findIndex((x) => x.id === ref.id);
    ls.splice(ri + 1, 0, { ...l, parent });
    commit({ ...d, layers: ls });
  };

  // Arrastar camadas na lista (mouse, caneta ou toque)
  const listRef = useRef<HTMLDivElement>(null);
  const [rowDrag, setRowDragState] = useState<null | { id: string; over: number; y: number; active: boolean }>(null);
  const rowDragRef = useRef<typeof rowDrag>(null);
  const setRowDrag = (v: typeof rowDrag) => { rowDragRef.current = v; setRowDragState(v); };
  const onRowDown = (e: RPE<HTMLDivElement>, id: string) => {
    if ((e.target as HTMLElement).closest("button,input") || e.button !== 0) return;
    if (e.shiftKey || e.ctrlKey || e.metaKey) { setSelIds((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id])); return; }
    setSel(id);
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const y0 = e.clientY;
    const rowEls = () => Array.from(listRef.current?.querySelectorAll<HTMLElement>("[data-row]") ?? []);
    const move = (ev: PointerEvent) => {
      if (Math.abs(ev.clientY - y0) < 4 && !rowDragRef.current) return;
      const rs = rowEls();
      let vis = rs.length;
      for (let i = 0; i < rs.length; i++) { const r = rs[i].getBoundingClientRect(); if (ev.clientY < r.top + r.height / 2) { vis = i; break; } }
      setRowDrag({ id, over: vis, y: ev.clientY, active: true });
    };
    const up = () => {
      el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up);
      const rd = rowDragRef.current;
      setRowDrag(null);
      if (rd?.active) {
        const fromVis = rowsRef.current.findIndex((r) => r.l.id === id);
        if (rd.over !== fromVis && rd.over !== fromVis + 1) dropAt(id, rd.over);
      }
    };
    el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
  };

  // Menu do botão direito (na imagem ou na lista de camadas)
  const openMenu = (e: React.MouseEvent, id?: string) => {
    e.preventDefault();
    const d = docRef.current; if (!d) return;
    const hit = id ? null : hitTest(d.layers, toDoc(e), 4 / zoom, true);
    const target = id ?? (hit ? pickTarget(hit).id : undefined);
    if (target && !selIds.includes(target)) setSelIds([target]);
    if (!target && !clipRef.current.tops.length && !selMask) { setMenu(null); return; }
    if (!target) setSelIds([]);
    setMenu({ x: e.clientX, y: e.clientY });
  };

  // ── Documento ──
  const rotate = (dir: 1 | -1) => { const d = docRef.current; if (d) { setCrop(null); setSelMask(null); commit(rotateDoc(d, dir)); } };
  const flip = (h: boolean) => { const d = docRef.current; if (d) { setCrop(null); setSelMask(null); commit(flipDoc(d, h)); } };
  const changeW = (v: number) => { setRw(v); if (lockRatio && doc && v > 0) setRh(Math.max(1, Math.round((v * doc.h) / doc.w))); };
  const changeH = (v: number) => { setRh(v); if (lockRatio && doc && v > 0) setRw(Math.max(1, Math.round((v * doc.w) / doc.h))); };
  const resizeOk = rw >= 1 && rh >= 1 && rw <= 16384 && rh <= 16384;
  const resize = () => { const d = docRef.current; if (d && resizeOk && (rw !== d.w || rh !== d.h)) { setSelMask(null); commit(scaleDoc(d, Math.round(rw), Math.round(rh))); } };

  function startCrop(force = false) {
    const d = docRef.current; if (!d) return;
    if (crop && !force) { setCrop(null); return; }
    setSelIds([]); setToolState("select");
    const b = selMask ? selBounds(selMask) : null;
    setCrop(b ? b : fitRatio({ x: d.w * 0.1, y: d.h * 0.1, w: d.w * 0.8, h: d.h * 0.8 }, RATIOS[ratio], d.w, d.h));
  }
  const changeRatio = (r: RatioKey) => { setRatio(r); if (crop && doc) setCrop(fitRatio(crop, RATIOS[r], doc.w, doc.h)); };
  const onCropDown = (e: RPE<HTMLDivElement>) => {
    if (!crop || !doc) return;
    e.preventDefault(); e.stopPropagation();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const handle = (e.target as HTMLElement).dataset.c ?? null;
    const st = { px: e.clientX, py: e.clientY, ...crop };
    const bw = doc.w, bh = doc.h, r = RATIOS[ratio], MIN = 8 / zoom;
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - st.px) / zoom, dy = (ev.clientY - st.py) / zoom;
      let { x, y, w, h } = st;
      if (!handle) { x = Math.min(Math.max(0, x + dx), bw - w); y = Math.min(Math.max(0, y + dy), bh - h); }
      else {
        const left = handle.includes("w"), top = handle.includes("n");
        let nx = left ? Math.min(Math.max(0, x + dx), x + w - MIN) : x;
        let ny = top ? Math.min(Math.max(0, y + dy), y + h - MIN) : y;
        let nw = left ? x + w - nx : Math.min(Math.max(MIN, w + dx), bw - x);
        let nh = top ? y + h - ny : Math.min(Math.max(MIN, h + dy), bh - y);
        if (r) {
          nh = nw / r; if (top) ny = y + h - nh;
          if (ny < 0 || ny + nh > bh) { nh = top ? y + h : bh - y; nw = nh * r; if (left) nx = x + w - nw; if (top) ny = y + h - nh; }
        }
        x = nx; y = ny; w = nw; h = nh;
      }
      setCrop({ x, y, w, h });
    };
    const up = () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); };
    el.addEventListener("pointermove", move); el.addEventListener("pointerup", up);
  };
  const applyCrop = () => {
    const d = docRef.current; if (!d || !crop) return;
    const x = Math.round(crop.x), y = Math.round(crop.y), w = Math.max(1, Math.min(d.w - x, Math.round(crop.w))), h = Math.max(1, Math.min(d.h - y, Math.round(crop.h)));
    setCrop(null); setSelMask(null);
    commit(cropDoc(d, x, y, w, h));
  };

  // ── Guias (arrastadas a partir das réguas) ──
  const onRulerDown = (e: RPE<HTMLElement>, axis: "v" | "h", index?: number) => {
    if (!doc) return;
    e.preventDefault(); e.stopPropagation();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    let idx = index ?? -1;
    if (idx < 0) { idx = guides[axis].length; setGuides((g) => ({ ...g, [axis]: [...g[axis], -9999] })); }
    const stage = stageRef.current!.getBoundingClientRect();
    const move = (ev: PointerEvent) => {
      const p = toDoc(ev);
      const v = Math.round(axis === "v" ? p.x : p.y);
      setGuides((g) => ({ ...g, [axis]: g[axis].map((x, i) => (i === idx ? v : x)) }));
    };
    const up = (ev: PointerEvent) => {
      el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up);
      const outside = axis === "v" ? ev.clientX < stage.left || ev.clientX > stage.right : ev.clientY < stage.top || ev.clientY > stage.bottom;
      setGuides((g) => ({ ...g, [axis]: g[axis].filter((x, i) => !(i === idx && (outside || x === -9999))) }));
    };
    el.addEventListener("pointermove", move); el.addEventListener("pointerup", up);
  };

  // ── Atalhos ──
  const keys = useRef((_e: KeyboardEvent) => {});
  keys.current = (e) => {
    if (!docRef.current || /^(INPUT|SELECT|TEXTAREA)$/.test((document.activeElement as HTMLElement | null)?.tagName ?? "")) return;
    const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
    if (e.key === " " && !e.repeat) { e.preventDefault(); setSpaceDown(true); return; }
    if (filter) { if (e.key === "Escape") cancelFilter(); else if (e.key === "Enter") applyFilter(); return; }
    if (mod && k === "z" && !e.shiftKey && !e.altKey) { e.preventDefault(); undo(); }
    else if (mod && (k === "y" || (k === "z" && e.shiftKey))) { e.preventDefault(); redo(); }
    else if (mod && k === "g") { e.preventDefault(); if (e.shiftKey) doUngroup(); else if (e.altKey) toggleClip(); else doGroup(); }
    else if (mod && k === "j") { e.preventDefault(); if (selMask) layerViaCopy(e.shiftKey); else duplicate(); }
    else if (mod && k === "d") { e.preventDefault(); deselect(); }
    else if (mod && k === "e") { e.preventDefault(); if (e.shiftKey) mergeVisible(); else mergeDown(); }
    else if (mod && k === "i") { e.preventDefault(); if (e.shiftKey) invertSelection(); else openFilter("invert"); }
    else if (mod && k === "u") { e.preventDefault(); openFilter(e.shiftKey ? "desaturate" : "huesat"); }
    else if (mod && k === "l") { e.preventDefault(); openFilter("levels"); }
    else if (mod && k === "r") { e.preventDefault(); setRulers((r) => !r); }
    else if (mod && (e.key === "'" || e.key === "\"")) { e.preventDefault(); setGrid((g) => ({ ...g, on: !g.on })); }
    else if (mod && k === "0") { e.preventDefault(); setZoomSel(null); }
    else if (mod && k === "1") { e.preventDefault(); setZoomSel(1); }
    else if (mod && (k === "=" || k === "+")) { e.preventDefault(); setZoomSel(Math.min(16, zoom * 1.25)); }
    else if (mod && k === "-") { e.preventDefault(); setZoomSel(Math.max(0.05, zoom / 1.25)); }
    else if (mod && k === "c" && selLayers.length && !window.getSelection()?.toString()) { e.preventDefault(); copy(); }
    else if (mod && k === "x" && selLayers.length) { e.preventDefault(); copy(); removeLayers(); }
    else if (mod && k === "a") { e.preventDefault(); if (e.shiftKey) selectAll(); else setSelIds(kidsOf(docRef.current.layers, null).filter((l) => l.visible && !l.locked).map((l) => l.id)); }
    else if (mod && k === "]") { e.preventDefault(); reorder(e.shiftKey ? "front" : "up"); }
    else if (mod && k === "[") { e.preventDefault(); reorder(e.shiftKey ? "back" : "down"); }
    else if (e.key === "Backspace" && e.altKey && !mod) { e.preventDefault(); fillSelection(color); }
    else if (e.key === "Backspace" && mod) { e.preventDefault(); fillSelection(color2); }
    else if ((e.key === "Delete" || e.key === "Backspace") && selMask && leaf) { e.preventDefault(); eraseSelection(); }
    else if ((e.key === "Delete" || e.key === "Backspace") && selLayers.length) { e.preventDefault(); removeLayers(); }
    else if (e.key === "Escape") { setCrop(null); setSelIds([]); setToolState("select"); setMenu(null); }
    else if (e.key === "Enter" && crop) applyCrop();
    else if (!mod && (k === "]" || k === "[")) {
      const f = k === "]" ? 1.2 : 1 / 1.2, inc = k === "]" ? 1 : -1;
      if (tool === "eraser") setEraserSize((s) => clampInt(s * f + inc, 1, 500));
      else if (RETOUCH.includes(tool)) setRtSize((s) => clampInt(s * f + inc, 1, 500));
      else setBrushSize((s) => clampInt(s * f + inc, 1, 500));
    } else if (selLayers.length && e.key.startsWith("Arrow")) {
      e.preventDefault();
      const s = e.shiftKey ? 10 : 1;
      const dx = k === "arrowleft" ? -s : k === "arrowright" ? s : 0, dy = k === "arrowup" ? -s : k === "arrowdown" ? s : 0;
      const d = docRef.current;
      commit({ ...d, layers: translate(d.layers, topmost(d.layers, selIds).filter((id) => !d.layers.find((l) => l.id === id)?.locked), dx, dy) }, "nudge");
    } else if (!mod && !e.altKey && k === "x") { setColor(color2); setColor2(color); }
    else if (!mod && !e.altKey && k === "d") { setColor("#000000"); setColor2("#ffffff"); }
    else if (!mod && !e.altKey) {
      const t = TOOLS.find((x) => x.key?.toLowerCase() === k);
      if (t) setTool(t.id);
    }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keys.current(e);
    const onKeyUp = (e: KeyboardEvent) => { if (e.key === " ") setSpaceDown(false); };
    const onPaste = (e: ClipboardEvent) => {
      if (/^(INPUT|SELECT|TEXTAREA)$/.test((document.activeElement as HTMLElement | null)?.tagName ?? "")) return;
      const text = e.clipboardData?.getData("text/plain") ?? "";
      const f = Array.from(e.clipboardData?.items ?? []).find((i) => i.type.startsWith("image/"))?.getAsFile();
      if (docRef.current && clipRef.current.tops.length && (text.startsWith(CLIP_MARK) || !f)) { e.preventDefault(); paste(); return; }
      if (!f) return;
      e.preventDefault();
      if (docRef.current) void addImage(f, "colada.png"); else void open(f, "colada.png");
    };
    window.addEventListener("keydown", onKey); window.addEventListener("keyup", onKeyUp); window.addEventListener("paste", onPaste);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("keyup", onKeyUp); window.removeEventListener("paste", onPaste); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener("pointerdown", close); window.addEventListener("blur", close);
    return () => { window.removeEventListener("pointerdown", close); window.removeEventListener("blur", close); };
  }, [menu]);

  // ── Exportar ──
  const flat = () => renderToCanvas(docRef.current!, fmt === "jpg" || fmt === "bmp" ? "#ffffff" : undefined);
  const [exporting, setExporting] = useState(false);
  const encode = async (): Promise<Blob> => {
    const d = docRef.current!;
    const title = name.trim() || "imagem";
    if (fmt === "svg") return exportSVG(d);
    if (fmt === "pdf" || fmt === "ai") return exportPDF(d, { title, ai: fmt === "ai" });
    if (fmt === "psd") return exportPSD(d, renderToCanvas(d));
    return encodeImage(flat(), fmt, quality);
  };
  useEffect(() => {
    if (!doc) return;
    if (!RASTER.includes(fmt) || fmt === "gif" || fmt === "tiff") { setEstimate(null); return; }
    const t = setTimeout(() => { encodeImage(flat(), fmt as ImageFormat, quality).then((b) => setEstimate(b.size)).catch(() => setEstimate(null)); }, 500);
    return () => clearTimeout(t);
  }, [doc, fmt, quality]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async () => {
    setError(null);
    try {
      if (crop) applyCrop();
      setExporting(true);
      const blob = await encode();
      const ext = RASTER.includes(fmt) ? imageExt(fmt as ImageFormat) : fmt;
      downloadBlob(blob, `${(name.trim() || "imagem").replace(/[\\/:*?"<>|]/g, "_")}.${ext}`);
      say(`Exportado: ${formatBytes(blob.size)}`);
    } catch (e) { setError(toUserMessage(e)); }
    finally { setExporting(false); }
  };

  // ─────────────────────────────────────────────────────────────────────────
  const projInput = <input ref={projRef} type="file" accept=".json,application/json" hidden data-testid="editor-project-file" onChange={(e) => { const f = e.target.files?.[0]; if (f) void openProject(f); e.target.value = ""; }} />;
  if (!doc) {
    return (
      <>
        {projInput}
        <Section title="1. Imagem">
          <FileDropzone kind="image" files={[]} onFiles={(f) => f[0] && open(f[0], f[0].name)} label="Arraste uma imagem, clique para escolher ou cole com Ctrl+V" />
          <div className="mt-5 flex flex-wrap items-end gap-3 border-t border-border pt-5">
            <p className="w-full text-sm font-medium">Ou comece com uma tela em branco</p>
            <Field label="Tamanho" htmlFor="nb-p"><Select id="nb-p" value={blank.preset} onChange={choosePreset} options={PRESETS} /></Field>
            <Field label="Largura" htmlFor="nb-w"><NumberInput id="nb-w" value={blank.w} onChange={(w) => setBlank((b) => ({ ...b, w, preset: "custom" }))} min={1} max={8192} /></Field>
            <Field label="Altura" htmlFor="nb-h"><NumberInput id="nb-h" value={blank.h} onChange={(h) => setBlank((b) => ({ ...b, h, preset: "custom" }))} min={1} max={8192} /></Field>
            <Field label="Fundo" htmlFor="nb-c"><input id="nb-c" type="color" value={blank.color} disabled={blank.transparent} onChange={(e) => setBlank((b) => ({ ...b, color: e.target.value }))} className="h-9 w-14 rounded border border-border" /></Field>
            <div className="pb-2"><Checkbox checked={blank.transparent} onChange={(transparent) => setBlank((b) => ({ ...b, transparent }))} label="Transparente" /></div>
            <Button variant="secondary" onClick={openBlank} data-testid="editor-blank"><FilePlus2 size={16} /> Criar</Button>
          </div>
          <div className="mt-5 border-t border-border pt-5">
            <Button variant="ghost" onClick={() => projRef.current?.click()}><FolderOpen size={16} /> Abrir projeto salvo (.mtimg.json)</Button>
          </div>
        </Section>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      </>
    );
  }

  const z = zoom;
  const dragFromVis = rowDrag ? rows.findIndex((r) => r.l.id === rowDrag.id) : -1;
  const panning = tool === "hand" || spaceDown;
  const paperCursor = panning ? (drag.current?.kind === "pan" ? "grabbing" : "grab")
    : tool === "select" ? "default" : tool === "text" ? "text" : tool === "brush" || tool === "eraser" || RETOUCH.includes(tool) ? "none" : tool === "bucket" || tool === "picker" ? "cell" : "crosshair";
  const multiBox = selLayers.length > 1 ? unionBounds(selLayers) : null;
  const previewSize = tool === "brush" ? brushSize : tool === "eraser" ? eraserSize : RETOUCH.includes(tool) ? rtSize : 0;
  const brushPreview = previewSize && cursor && !panning ? previewSize * z : 0;
  const iconBtn = "rounded-lg p-2 text-muted hover:bg-surface-2 hover:text-text disabled:opacity-40";
  const canClipSel = !!selected && kidsOf(layers, selected.parent ?? null).findIndex((x) => x.id === selected.id) > 0;
  const HINTS: Partial<Record<Tool, string>> = {
    select: "Clique para selecionar (Shift = várias; duplo clique entra no grupo), arraste num espaço vazio para selecionar em área, arraste para mover (Alt = sem encaixe). Botão direito: mais opções.",
    hand: "Arraste para mover a visualização.",
    marquee: "Arraste para selecionar um retângulo (Shift = adicionar, Alt = subtrair). Clique sem arrastar para desmarcar.",
    marqueeEllipse: "Arraste para selecionar uma elipse (Shift = adicionar, Alt = subtrair).",
    lasso: "Desenhe à mão livre em volta da área (Shift = adicionar, Alt = subtrair).",
    wand: "Clique numa cor para selecionar a região parecida (Shift = adicionar, Alt = subtrair).",
    brush: "Desenhe à mão livre. Cada traço vira uma camada; com seleção ativa, o traço fica só dentro dela. [ e ] mudam o tamanho.",
    eraser: "Apaga (ou restaura) partes da camada selecionada, sem perder o original: é uma máscara. [ e ] mudam o tamanho.",
    bucket: "Clique para preencher a região de cor parecida com a cor principal (vira uma camada nova).",
    gradient: "Arraste para criar um degradê da cor principal até a secundária (Shift = ângulos de 45°).",
    picker: "Clique para pegar a cor principal; Alt + clique pega a secundária.",
    clone: "Alt + clique define a origem; depois pinte para copiar dessa área. Funciona em camadas de imagem.",
    blurTool: "Pinte para desfocar, dar nitidez ou borrar a imagem. [ e ] mudam o tamanho.",
    dodgeTool: "Pinte para clarear, escurecer, saturar ou dessaturar a imagem. [ e ] mudam o tamanho.",
    text: "Clique na imagem para colocar o texto.",
  };
  const hint = panning ? "Arraste para mover a visualização." : HINTS[tool] ?? "Arraste na imagem para desenhar (Shift = proporção fixa / ângulos de 45°).";

  const menus: { label: string; items: MenuEntry[] }[] = [
    { label: "Arquivo", items: [
      { label: "Abrir imagem…", onClick: () => fileRef.current?.click() },
      { label: "Adicionar imagem como camada…", onClick: () => addImgRef.current?.click() },
      "sep",
      { label: "Abrir projeto…", onClick: () => projRef.current?.click() },
      { label: "Salvar projeto (.mtimg.json)", onClick: saveProject },
      "sep",
      { label: "Exportar imagem…", onClick: () => exportRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }) },
    ] },
    { label: "Editar", items: [
      { label: "Desfazer", keys: "Ctrl+Z", onClick: undo, disabled: !undoRef.current.length },
      { label: "Refazer", keys: "Ctrl+Y", onClick: redo, disabled: !redoRef.current.length },
      "sep",
      { label: "Recortar camadas", keys: "Ctrl+X", onClick: () => { copy(); removeLayers(); }, disabled: !selLayers.length },
      { label: "Copiar camadas", keys: "Ctrl+C", onClick: copy, disabled: !selLayers.length },
      { label: "Colar camadas", keys: "Ctrl+V", onClick: paste, disabled: !clipRef.current.tops.length },
      "sep",
      { label: "Preencher com a cor principal", keys: "Alt+Backspace", onClick: () => fillSelection(color) },
      { label: "Preencher com a cor secundária", keys: "Ctrl+Backspace", onClick: () => fillSelection(color2) },
      { label: "Traçar a seleção (4 px)", onClick: () => strokeSelection(4), disabled: !selMask },
      "sep",
      { label: "Espelhar camada na horizontal", onClick: () => flipLayer(true), disabled: !selected },
      { label: "Espelhar camada na vertical", onClick: () => flipLayer(false), disabled: !selected },
    ] },
    { label: "Imagem", items: [
      ...["brightness", "levels", "huesat", "colorbal", "vibrance", "autotone", "desaturate", "invert", "sepia", "threshold", "posterize"].map((id) => {
        const f = FILTERS.find((x) => x.id === id)!;
        const keysFor: Record<string, string> = { levels: "Ctrl+L", huesat: "Ctrl+U", desaturate: "Ctrl+Shift+U", invert: "Ctrl+I" };
        return { label: `${f.label}${f.params.length ? "…" : ""}`, keys: keysFor[id], onClick: () => openFilter(id), disabled: !selected } as MenuEntry;
      }),
      "sep",
      { label: "Girar tela 90° à direita", onClick: () => rotate(1) },
      { label: "Girar tela 90° à esquerda", onClick: () => rotate(-1) },
      { label: "Espelhar tela na horizontal", onClick: () => flip(true) },
      { label: "Espelhar tela na vertical", onClick: () => flip(false) },
      { label: "Corte demarcado", keys: "C", onClick: () => startCrop(true) },
      { label: "Cortar na seleção", onClick: cropToSelection, disabled: !selMask },
    ] },
    { label: "Camada", items: [
      { label: "Agrupar camadas", keys: "Ctrl+G", onClick: doGroup, disabled: !selIds.length },
      { label: "Desagrupar", keys: "Ctrl+Shift+G", onClick: () => doUngroup(), disabled: selected?.kind !== "group" },
      { label: "Duplicar", keys: "Ctrl+J", onClick: duplicate, disabled: !selLayers.length },
      { label: "Camada via cópia", keys: "Ctrl+J", onClick: () => layerViaCopy(false), disabled: !selMask || !leaf },
      { label: "Camada via recorte", keys: "Ctrl+Shift+J", onClick: () => layerViaCopy(true), disabled: !selMask || !leaf },
      { label: "Excluir", keys: "Delete", onClick: () => removeLayers(), disabled: !selLayers.length },
      "sep",
      { label: "Máscara a partir da seleção", onClick: maskFromSelection, disabled: !selMask || !leaf },
      { label: "Inverter máscara", onClick: () => maskAction("invert"), disabled: !selected?.mask },
      { label: "Aplicar máscara", onClick: () => maskAction("bake"), disabled: !selected?.mask || selected.kind !== "image" },
      { label: "Remover máscara", onClick: () => maskAction("clear"), disabled: !selected?.mask },
      { label: selected?.clip ? "Liberar máscara de recorte" : "Criar máscara de recorte", keys: "Ctrl+Alt+G", onClick: toggleClip, disabled: !canClipSel },
      "sep",
      { label: "Trazer para a frente", keys: "Ctrl+Shift+]", onClick: () => reorder("front"), disabled: !selIds.length },
      { label: "Avançar", keys: "Ctrl+]", onClick: () => reorder("up"), disabled: !selIds.length },
      { label: "Recuar", keys: "Ctrl+[", onClick: () => reorder("down"), disabled: !selIds.length },
      { label: "Enviar para trás", keys: "Ctrl+Shift+[", onClick: () => reorder("back"), disabled: !selIds.length },
      "sep",
      { label: "Rasterizar camada", onClick: () => doRasterize(), disabled: !selected || selected.kind === "image" },
      { label: selIds.length > 1 ? "Mesclar camadas" : "Mesclar para baixo", keys: "Ctrl+E", onClick: mergeDown, disabled: !selIds.length },
      { label: "Mesclar visíveis", keys: "Ctrl+Shift+E", onClick: mergeVisible },
      { label: "Achatar imagem", onClick: doFlatten },
    ] },
    { label: "Seleção", items: [
      { label: "Tudo", keys: "Ctrl+Shift+A", onClick: selectAll },
      { label: "Desmarcar", keys: "Ctrl+D", onClick: deselect, disabled: !selMask },
      { label: "Inverter seleção", keys: "Ctrl+Shift+I", onClick: invertSelection },
      { label: "Pixels da camada", onClick: () => selectLayerPixels(), disabled: !selected },
      "sep",
      { label: "Apagar seleção na camada", keys: "Delete", onClick: eraseSelection, disabled: !selMask || !leaf },
      { label: "Todas as camadas", keys: "Ctrl+A", onClick: () => setSelIds(kidsOf(layers, null).filter((l) => l.visible && !l.locked).map((l) => l.id)) },
    ] },
    { label: "Filtro", items: ["gaussian", "motion", "sharpen", "noise", "median", "pixelate", "halftone", "emboss", "edges", "vignette"].map((id) => {
      const f = FILTERS.find((x) => x.id === id)!;
      return { label: `${f.label}${f.params.length ? "…" : ""}`, onClick: () => openFilter(id), disabled: !selected } as MenuEntry;
    }) },
    { label: "Visualizar", items: [
      { label: "Aumentar zoom", keys: "Ctrl++", onClick: () => setZoomSel(Math.min(16, z * 1.25)) },
      { label: "Diminuir zoom", keys: "Ctrl+-", onClick: () => setZoomSel(Math.max(0.05, z / 1.25)) },
      { label: "Ajustar à tela", keys: "Ctrl+0", onClick: () => setZoomSel(null) },
      { label: "Tamanho real (100%)", keys: "Ctrl+1", onClick: () => setZoomSel(1) },
      "sep",
      { label: rulers ? "Ocultar réguas" : "Mostrar réguas", keys: "Ctrl+R", onClick: () => setRulers((r) => !r) },
      { label: grid.on ? "Ocultar grade" : "Mostrar grade", keys: "Ctrl+'", onClick: () => setGrid((g) => ({ ...g, on: !g.on })) },
      { label: grid.snap ? "Não encaixar na grade" : "Encaixar na grade", onClick: () => setGrid((g) => ({ ...g, snap: !g.snap })) },
      { label: "Limpar guias", onClick: () => setGuides({ v: [], h: [] }), disabled: !guides.v.length && !guides.h.length },
    ] },
  ];

  const selModeSeg = (
    <Segmented value={selMode} onChange={setSelMode} ariaLabel="Modo da seleção"
      options={[{ value: "new", label: "Nova" }, { value: "add", label: "Adicionar" }, { value: "sub", label: "Subtrair" }, { value: "inter", label: "Interseção" }]} />
  );
  const selButtons = selMask && (
    <span className="flex gap-1">
      <Button variant="ghost" size="sm" onClick={deselect}>Desmarcar</Button>
      <Button variant="ghost" size="sm" onClick={invertSelection}>Inverter</Button>
    </span>
  );
  const range = (id: string, label: string, value: number, set: (v: number) => void, min: number, max: number, unit = "") => (
    <div className="flex w-56 items-center gap-2"><span className="whitespace-nowrap text-muted">{label}</span><Range id={id} value={value} min={min} max={max} onChange={set} format={(v) => `${v}${unit}`} /></div>
  );

  return (
    <>
      <input ref={fileRef} type="file" accept="image/*" hidden data-testid="editor-file" onChange={(e) => { const f = e.target.files?.[0]; if (f) void open(f, f.name); e.target.value = ""; }} />
      <input ref={addImgRef} type="file" accept="image/*" hidden data-testid="editor-add-image" onChange={(e) => { const f = e.target.files?.[0]; if (f) void addImage(f, f.name); e.target.value = ""; }} />
      {projInput}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}

      <MenuBar menus={menus} />

      {/* Barra de ferramentas */}
      <div className="flex flex-wrap items-center gap-1 rounded-card border border-border bg-surface p-2" role="toolbar" aria-label="Ferramentas">
        {TOOLS.map((t) => (
          <span key={t.id} className="contents">
            {t.sep && <span className="mx-1 h-6 w-px bg-border" />}
            <button type="button" title={`${t.label}${t.key ? ` (${t.key})` : ""}`} aria-label={t.label} aria-pressed={tool === t.id || (t.id === "crop" && !!crop)}
              onClick={() => setTool(t.id)}
              className={`rounded-lg p-2 ${tool === t.id || (t.id === "crop" && crop) ? "bg-brand text-brand-contrast" : "text-muted hover:bg-surface-2 hover:text-text"}`}>{t.icon}</button>
          </span>
        ))}
        <button type="button" title="Adicionar imagem como camada" aria-label="Adicionar imagem" onClick={() => addImgRef.current?.click()} className={iconBtn}><ImagePlus size={18} /></button>
        <span className="mx-1 h-6 w-px bg-border" />
        <span className="relative mr-1 h-9 w-11" title="Cor principal e secundária (X troca, D volta ao preto e branco)">
          <input type="color" value={color2} onChange={(e) => setColor2(e.target.value)} aria-label="Cor secundária" data-testid="editor-color2" className="absolute right-0 bottom-0 h-6 w-7 cursor-pointer rounded border border-border" />
          <input type="color" value={color} onChange={(e) => setColor(e.target.value)} aria-label="Cor atual" data-testid="editor-color" className="absolute top-0 left-0 h-6 w-7 cursor-pointer rounded border border-border" />
        </span>
        <button type="button" title="Trocar cores (X)" aria-label="Trocar cores" onClick={() => { setColor(color2); setColor2(color); }} className={iconBtn}><ArrowLeftRight size={16} /></button>
        <span className="mx-1 h-6 w-px bg-border" />
        <button type="button" title="Desfazer (Ctrl+Z)" aria-label="Desfazer" onClick={undo} disabled={!undoRef.current.length} className={iconBtn}><Undo2 size={18} /></button>
        <button type="button" title="Refazer (Ctrl+Y)" aria-label="Refazer" onClick={redo} disabled={!redoRef.current.length} className={iconBtn}><Redo2 size={18} /></button>
        <span className="mx-1 h-6 w-px bg-border" />
        <button type="button" title="Diminuir zoom" aria-label="Diminuir zoom" onClick={() => setZoomSel(Math.max(0.05, z / 1.25))} className={iconBtn}><ZoomOut size={18} /></button>
        <button type="button" title="Tamanho real (100%)" onClick={() => setZoomSel(1)} className="min-w-14 rounded-lg px-1 py-2 text-xs tabular-nums text-muted hover:bg-surface-2 hover:text-text" data-testid="editor-zoom">{Math.round(z * 100)}%</button>
        <button type="button" title="Aumentar zoom (ou Ctrl + roda do mouse)" aria-label="Aumentar zoom" onClick={() => setZoomSel(Math.min(16, z * 1.25))} className={iconBtn}><ZoomIn size={18} /></button>
        <button type="button" title="Ajustar à tela" aria-label="Ajustar à tela" onClick={() => setZoomSel(null)} className={iconBtn}><Maximize size={18} /></button>
        <button type="button" title="Réguas e guias (Ctrl+R)" aria-label="Réguas" aria-pressed={rulers} onClick={() => setRulers((r) => !r)} className={`rounded-lg p-2 ${rulers ? "text-brand" : "text-muted"} hover:bg-surface-2`}><Ruler size={18} /></button>
        <button type="button" title="Grade (Ctrl+')" aria-label="Grade" aria-pressed={grid.on} onClick={() => setGrid((g) => ({ ...g, on: !g.on }))} className={`rounded-lg p-2 ${grid.on ? "text-brand" : "text-muted"} hover:bg-surface-2`}><Grid3x3 size={18} /></button>
        <span className="ml-auto pr-2 text-xs tabular-nums text-muted" data-testid="editor-dims">
          {doc.w} × {doc.h} px{crop ? ` · recorte: ${Math.round(crop.w)} × ${Math.round(crop.h)} px` : ""}{cursor ? ` · ${Math.round(cursor.x)}, ${Math.round(cursor.y)}` : ""}
        </span>
      </div>

      {/* Opções da ferramenta */}
      <div className="flex min-h-12 flex-wrap items-center gap-x-5 gap-y-2 rounded-card border border-border bg-surface px-3 py-2 text-sm" data-testid="editor-tool-options">
        <span className="font-medium">{TOOLS.find((t) => t.id === tool)?.label}</span>
        {tool === "select" && (
          <>
            <span className="flex items-center gap-2 text-muted">Seleção automática
              <Segmented value={autoSel} onChange={setAutoSel} ariaLabel="Seleção automática" options={[{ value: "group", label: "Grupo" }, { value: "layer", label: "Camada" }]} /></span>
            {selLayers.length > 0 && <AlignButtons align={align} />}
          </>
        )}
        {tool === "brush" && (<>{range("br-size", "Tamanho", brushSize, setBrushSize, 1, 200, "px")}{range("br-op", "Opacidade", brushOpacity, setBrushOpacity, 5, 100, "%")}</>)}
        {tool === "eraser" && (
          <>
            <Segmented value={eraserMode} onChange={setEraserMode} ariaLabel="Modo da borracha" options={[{ value: "erase", label: "Apagar" }, { value: "restore", label: "Restaurar" }]} />
            {range("er-size", "Tamanho", eraserSize, setEraserSize, 1, 300, "px")}
            <Checkbox checked={eraserSoft} onChange={setEraserSoft} label="Borda suave" />
            <span className="text-xs text-muted">{leaf ? `Camada: ${leaf.name}` : "Clique sobre uma camada para apagar nela"}</span>
          </>
        )}
        {(tool === "marquee" || tool === "marqueeEllipse" || tool === "lasso") && (<>{selModeSeg}{range("sel-feather", "Suavizar", feather, setFeather, 0, 100, "px")}{selButtons}</>)}
        {(tool === "wand" || tool === "bucket") && (
          <>
            {tool === "wand" && selModeSeg}
            {range("sel-tol", "Tolerância", tolerance, setTolerance, 0, 255)}
            <Checkbox checked={contiguous} onChange={setContiguous} label="Contíguo" />
            <Checkbox checked={sampleAll} onChange={setSampleAll} label="Todas as camadas" />
            {tool === "wand" && selButtons}
          </>
        )}
        {tool === "gradient" && (
          <>
            <Segmented value={gradType} onChange={setGradType} ariaLabel="Tipo de degradê" options={[{ value: "linear", label: "Linear" }, { value: "radial", label: "Radial" }]} />
            <Checkbox checked={gradFade} onChange={setGradFade} label="Cor principal → transparente" />
          </>
        )}
        {RETOUCH.includes(tool) && (
          <>
            {tool === "blurTool" && <Segmented value={blurMode} onChange={setBlurMode} ariaLabel="Modo" options={[{ value: "blur", label: "Desfocar" }, { value: "sharpen", label: "Nitidez" }, { value: "smudge", label: "Borrar" }]} />}
            {tool === "dodgeTool" && <Segmented value={dodgeMode} onChange={setDodgeMode} ariaLabel="Modo" options={[{ value: "dodge", label: "Clarear" }, { value: "burn", label: "Escurecer" }, { value: "saturate", label: "Saturar" }, { value: "desaturate", label: "Dessaturar" }]} />}
            {range("rt-size", "Tamanho", rtSize, setRtSize, 2, 400, "px")}
            {range("rt-str", "Intensidade", rtStrength, setRtStrength, 1, 100, "%")}
            {tool === "clone" && <span className="text-xs text-muted">{cloneSrc ? `Origem: ${Math.round(cloneSrc.x)}, ${Math.round(cloneSrc.y)}` : "Alt + clique para definir a origem"}</span>}
          </>
        )}
        {SHAPES.includes(tool) && <span className="text-xs text-muted">Usa a cor principal. Depois de desenhar, ajuste preenchimento, borda e efeitos no painel.</span>}
        {grid.on && (
          <span className="ml-auto flex items-center gap-2 text-xs text-muted">Grade
            <span className="w-24"><NumberInput id="grid-size" value={grid.size} min={4} max={1000} suffix="px" onChange={(size) => size >= 4 && setGrid((g) => ({ ...g, size }))} /></span>
            <Checkbox checked={grid.snap} onChange={(snapOn) => setGrid((g) => ({ ...g, snap: snapOn }))} label="Encaixar" />
          </span>
        )}
      </div>
      {(notice || bgJob) && (
        <p className="pointer-events-none fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-full border border-border bg-surface px-4 py-2 text-sm shadow-xl" role="status" data-testid="editor-status">
          {bgJob ? `${bgJob.stage}${bgJob.pct !== null ? ` ${bgJob.pct}%` : ""}` : notice}
        </p>
      )}

      <div className="grid items-start gap-4 xl:grid-cols-[1fr_340px]">
        {/* Área de trabalho com réguas */}
        <div className="overflow-hidden rounded-card border border-border bg-surface-2/40">
          <div className="grid" style={{ gridTemplateColumns: rulers ? `${RULER}px 1fr` : "1fr", gridTemplateRows: rulers ? `${RULER}px 1fr` : "1fr" }}>
            {rulers && <div className="border-b border-r border-border bg-surface" />}
            {rulers && <RulerBar axis="h" zoom={z} paperRef={paperRef} stageRef={stageRef} cursor={cursor?.x ?? null} deps={[doc.w, doc.h, z]} onDown={(e) => onRulerDown(e, "v")} />}
            {rulers && <RulerBar axis="v" zoom={z} paperRef={paperRef} stageRef={stageRef} cursor={cursor?.y ?? null} deps={[doc.w, doc.h, z]} onDown={(e) => onRulerDown(e, "h")} />}
            <div ref={stageRef} className="relative h-[72vh] min-h-80 overflow-auto" onScroll={() => setCursor((c) => (c ? { ...c } : c))}>
              <div className="flex min-h-full min-w-full items-center justify-center" style={{ padding: PAD, width: "max-content" }}>
                <div ref={paperRef} className="checker relative shrink-0 shadow-lg" style={{ width: doc.w * z, height: doc.h * z, touchAction: "none", cursor: paperCursor }}
                  onPointerDown={onPaperDown} onPointerMove={onPaperMove} onPointerUp={onPaperUp} onPointerCancel={onPaperUp}
                  onPointerLeave={() => !drag.current && setCursor(null)} onContextMenu={(e) => openMenu(e)} onAuxClick={(e) => e.button === 1 && e.preventDefault()}
                  onDoubleClick={(e) => {
                    const d = docRef.current; if (!d || tool !== "select") return;
                    const hit = hitTest(d.layers, toDoc(e), 4 / zoom);
                    if (hit && hit.id !== sel) setSel(hit.id);
                    const t = hit ?? selected;
                    if (t?.kind === "text") setTimeout(() => { textRef.current?.focus(); textRef.current?.select(); }, 30);
                  }}>
                  <canvas ref={cvRef} data-testid="editor-canvas" className="pointer-events-none absolute inset-0 block h-full w-full" style={{ imageRendering: z >= 2 ? "pixelated" : "auto" }} />
                  {/* Grade */}
                  {grid.on && (
                    <div className="pointer-events-none absolute inset-0 z-10" style={{
                      backgroundImage: "linear-gradient(to right, rgba(128,128,128,.45) 1px, transparent 1px), linear-gradient(to bottom, rgba(128,128,128,.45) 1px, transparent 1px)",
                      backgroundSize: `${grid.size * z}px ${grid.size * z}px`,
                    }} />
                  )}
                  {/* Seleção de pixels */}
                  <canvas ref={antsRef} data-testid="editor-ants" className="pointer-events-none absolute inset-0 z-20 block h-full w-full" style={{ display: selMask ? "block" : "none", imageRendering: "pixelated" }} />
                  {(selShape || gradLine || (tool === "clone" && cloneSrc)) && (
                    <svg className="pointer-events-none absolute inset-0 z-30" width={doc.w * z} height={doc.h * z}>
                      {selShape?.kind === "rect" && <rect x={selShape.r.x * z} y={selShape.r.y * z} width={selShape.r.w * z} height={selShape.r.h * z} fill="rgba(46,230,166,.08)" stroke="#fff" strokeDasharray="4 4" style={{ mixBlendMode: "difference" }} />}
                      {selShape?.kind === "ellipse" && <ellipse cx={(selShape.r.x + selShape.r.w / 2) * z} cy={(selShape.r.y + selShape.r.h / 2) * z} rx={(selShape.r.w / 2) * z} ry={(selShape.r.h / 2) * z} fill="rgba(46,230,166,.08)" stroke="#fff" strokeDasharray="4 4" style={{ mixBlendMode: "difference" }} />}
                      {selShape?.kind === "lasso" && <polyline points={selShape.pts.map((q) => `${q.x * z},${q.y * z}`).join(" ")} fill="rgba(46,230,166,.08)" stroke="#fff" strokeDasharray="4 4" style={{ mixBlendMode: "difference" }} />}
                      {gradLine && (
                        <>
                          <line x1={gradLine.a.x * z} y1={gradLine.a.y * z} x2={gradLine.b.x * z} y2={gradLine.b.y * z} stroke="#fff" strokeWidth={2} style={{ mixBlendMode: "difference" }} />
                          <circle cx={gradLine.a.x * z} cy={gradLine.a.y * z} r={4} fill={color} stroke="#fff" />
                          <circle cx={gradLine.b.x * z} cy={gradLine.b.y * z} r={4} fill={gradFade ? "transparent" : color2} stroke="#fff" />
                        </>
                      )}
                      {tool === "clone" && cloneSrc && <g stroke="#fff" strokeWidth={1.5} style={{ mixBlendMode: "difference" }}><circle cx={cloneSrc.x * z} cy={cloneSrc.y * z} r={8} fill="none" /><line x1={cloneSrc.x * z - 12} y1={cloneSrc.y * z} x2={cloneSrc.x * z + 12} y2={cloneSrc.y * z} /><line x1={cloneSrc.x * z} y1={cloneSrc.y * z - 12} x2={cloneSrc.x * z} y2={cloneSrc.y * z + 12} /></g>}
                    </svg>
                  )}
                  {/* Guias */}
                  {rulers && guides.v.map((x, i) => x > -9999 && (
                    <div key={`v${i}`} className="absolute top-0 bottom-0 z-10 w-[7px] -translate-x-[3px] cursor-ew-resize" style={{ left: x * z }} onPointerDown={(e) => onRulerDown(e, "v", i)}>
                      <div className="mx-auto h-full w-px" style={{ background: "#22d3ee" }} />
                    </div>
                  ))}
                  {rulers && guides.h.map((y, i) => y > -9999 && (
                    <div key={`h${i}`} className="absolute right-0 left-0 z-10 h-[7px] -translate-y-[3px] cursor-ns-resize" style={{ top: y * z }} onPointerDown={(e) => onRulerDown(e, "h", i)}>
                      <div className="my-[3px] h-px w-full" style={{ background: "#22d3ee" }} />
                    </div>
                  ))}
                  {/* Seleção: uma camada (com alças) */}
                  {selected && !crop && selected.visible && tool === "select" && (
                    <div className="pointer-events-none absolute z-20" data-testid="editor-selection"
                      style={{ left: selected.x * z, top: selected.y * z, width: Math.max(1, selected.w * z), height: Math.max(1, selected.h * z), transform: `rotate(${selected.rotation}deg)` }}>
                      <div className={`absolute -inset-px border border-brand ${selected.kind === "group" ? "border-dashed" : ""}`} />
                      {!selected.locked && HANDLES.map((h) => (
                        <div key={h} data-h={h} className="pointer-events-auto absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-sm border border-brand bg-white"
                          style={{ left: `${HANDLE_POS[h][0] * 100}%`, top: `${HANDLE_POS[h][1] * 100}%`, cursor: `${h}-resize` }} />
                      ))}
                      {!selected.locked && (
                        <>
                          <div className="absolute left-1/2 h-5 w-px bg-brand" style={{ top: -20 }} />
                          <div data-h="rot" title="Girar (Shift = de 15 em 15°)" className="pointer-events-auto absolute left-1/2 h-3 w-3 -translate-x-1/2 cursor-grab rounded-full border border-brand bg-white" style={{ top: -26 }} />
                        </>
                      )}
                    </div>
                  )}
                  {/* Seleção: várias camadas */}
                  {multiBox && !crop && (
                    <>
                      {selLayers.map((l) => (
                        <div key={l.id} className="pointer-events-none absolute z-20 border border-brand/70"
                          style={{ left: l.x * z, top: l.y * z, width: Math.max(1, l.w * z), height: Math.max(1, l.h * z), transform: `rotate(${l.rotation}deg)` }} />
                      ))}
                      <div className="pointer-events-none absolute z-20 border border-dashed border-brand" data-testid="editor-multi"
                        style={{ left: multiBox.x1 * z - 3, top: multiBox.y1 * z - 3, width: (multiBox.x2 - multiBox.x1) * z + 6, height: (multiBox.y2 - multiBox.y1) * z + 6 }} />
                    </>
                  )}
                  {marquee && (
                    <div className="pointer-events-none absolute z-30 border border-brand bg-brand/10" style={{ left: marquee.x * z, top: marquee.y * z, width: marquee.w * z, height: marquee.h * z }} />
                  )}
                  {brushPreview > 0 && cursor && (
                    <div className="pointer-events-none absolute z-30 rounded-full border border-white mix-blend-difference"
                      style={{ left: cursor.x * z - brushPreview / 2, top: cursor.y * z - brushPreview / 2, width: brushPreview, height: brushPreview }} />
                  )}
                  {/* Recorte */}
                  {crop && (
                    <div onPointerDown={onCropDown} className="absolute z-30 cursor-move border-2 border-brand" data-testid="editor-crop"
                      style={{ left: crop.x * z, top: crop.y * z, width: crop.w * z, height: crop.h * z, boxShadow: "0 0 0 9999px rgba(0,0,0,.55)" }}>
                      {(["nw", "ne", "sw", "se"] as const).map((h) => (
                        <div key={h} data-c={h} className="absolute h-3.5 w-3.5 rounded-sm bg-brand"
                          style={{ [h.includes("n") ? "top" : "bottom"]: -7, [h.includes("w") ? "left" : "right"]: -7, cursor: h === "nw" || h === "se" ? "nwse-resize" : "nesw-resize" }} />
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
          <p className="border-t border-border px-3 py-2 text-xs text-muted">
            {hint}
            {rulers && tool === "select" && " Arraste a partir das réguas para criar guias; arraste a guia para fora para apagar."}
            {" "}Espaço + arrastar ou botão do meio: mover a visualização. Ctrl + roda: zoom.
          </p>
        </div>

        {/* Painéis */}
        <div className="space-y-4">
          {filter && (
            <FilterPanel def={filter.def} params={filter.params} preview={filter.preview} hasSel={!!selMask}
              target={layers.find((l) => l.id === filter.layerId)?.name ?? ""}
              setParam={(k, v) => setFilter((f) => (f ? { ...f, params: { ...f.params, [k]: v } } : f))}
              setPreview={(preview) => setFilter((f) => (f ? { ...f, preview } : f))}
              onApply={applyFilter} onCancel={cancelFilter} />
          )}

          <Section title="Camadas" actions={
            <span className="flex items-center gap-1">
              <button type="button" title="Agrupar (Ctrl+G)" aria-label="Agrupar camadas" onClick={doGroup} disabled={!selIds.length} className="rounded p-1 text-muted hover:text-text disabled:opacity-40"><Group size={15} /></button>
              <button type="button" title="Desagrupar (Ctrl+Shift+G)" aria-label="Desagrupar" onClick={() => doUngroup()} disabled={selected?.kind !== "group"} className="rounded p-1 text-muted hover:text-text disabled:opacity-40"><Ungroup size={15} /></button>
              <button type="button" title="Mesclar para baixo (Ctrl+E)" aria-label="Mesclar para baixo" onClick={mergeDown} disabled={!selIds.length} className="rounded p-1 text-muted hover:text-text disabled:opacity-40"><Layers size={15} /></button>
              <span className="pl-1 text-xs text-muted">{layers.filter((l) => l.kind !== "group").length}</span>
            </span>
          }>
            {layers.length === 0 ? <p className="text-sm text-muted">Nenhuma camada. Use as ferramentas acima para desenhar, escrever ou adicionar imagens.</p> : (
              <div ref={listRef} className="relative max-h-80 space-y-1 overflow-y-auto" data-testid="editor-layers">
                {rows.map(({ l, depth }, vi) => {
                  const showLine = rowDrag?.active && rowDrag.over === vi && vi !== dragFromVis && vi !== dragFromVis + 1;
                  const isGroup = l.kind === "group";
                  return (
                    <div key={l.id}>
                      {showLine && <div className="h-0.5 rounded bg-brand" style={{ marginLeft: depth * 14 }} />}
                      <div data-row data-testid="layer-row" onPointerDown={(e) => onRowDown(e, l.id)} onDoubleClick={() => setRenaming(l.id)} onContextMenu={(e) => openMenu(e, l.id)}
                        className={`flex touch-none items-center gap-1 rounded-lg border px-1.5 py-1 text-sm select-none ${selIds.includes(l.id) ? "border-brand bg-brand/10" : "border-transparent hover:bg-surface-2"} ${rowDrag?.active && rowDrag.id === l.id ? "opacity-50" : ""}`}
                        style={{ paddingLeft: 6 + depth * 14 + (l.clip ? 12 : 0), cursor: rowDrag?.active ? "grabbing" : "grab" }}>
                        <GripVertical size={14} className="shrink-0 text-muted" />
                        {isGroup && (
                          <button type="button" aria-label={collapsed.has(l.id) ? "Abrir grupo" : "Fechar grupo"} className="p-0.5 text-muted hover:text-text"
                            onClick={() => setCollapsed((s) => { const n = new Set(s); if (n.has(l.id)) n.delete(l.id); else n.add(l.id); return n; })}>
                            {collapsed.has(l.id) ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                          </button>
                        )}
                        {isGroup && <Folder size={14} className="shrink-0 text-brand" />}
                        {l.clip && <CornerDownRight size={13} className="shrink-0 text-brand" aria-label="Máscara de recorte" />}
                        <button type="button" aria-label={l.visible ? "Ocultar camada" : "Mostrar camada"} onClick={() => mutate((x) => ({ ...x, visible: !x.visible }), undefined, l.id)} className="p-1 text-muted hover:text-text">{l.visible ? <Eye size={14} /> : <EyeOff size={14} />}</button>
                        {renaming === l.id ? (
                          <input autoFocus className="field !h-7 min-w-0 flex-1 !px-2 !py-0 text-sm" defaultValue={l.name}
                            onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== l.name) mutate((x) => ({ ...x, name: v }), undefined, l.id); setRenaming(null); }}
                            onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") setRenaming(null); }} />
                        ) : <span className="min-w-0 flex-1 truncate" title="Duplo clique para renomear">{l.name}</span>}
                        {hasFx(l) && <span className="rounded bg-surface-2 px-1 text-[10px] italic text-muted" title="Tem estilo de camada">fx</span>}
                        {l.mask && <span className="rounded bg-surface-2 px-1 text-[10px] text-muted" title="Tem máscara (borracha, seleção ou remoção de fundo)">máscara</span>}
                        {l.name !== KIND_LABEL[l.kind] && !isGroup && <span className="text-[10px] text-muted">{KIND_LABEL[l.kind]}</span>}
                        <button type="button" aria-label={l.locked ? "Destravar camada" : "Travar camada"} onClick={() => mutate((x) => ({ ...x, locked: !x.locked }), undefined, l.id)} className={`p-1 ${l.locked ? "text-warning" : "text-muted"} hover:text-text`}>{l.locked ? <Lock size={14} /> : <LockOpen size={14} />}</button>
                        <button type="button" aria-label="Excluir camada" onClick={() => removeLayers([l.id])} className="p-1 text-muted hover:text-danger"><Trash2 size={14} /></button>
                      </div>
                    </div>
                  );
                })}
                {rowDrag?.active && rowDrag.over === rows.length && dragFromVis !== rows.length - 1 && <div className="h-0.5 rounded bg-brand" />}
              </div>
            )}
            <p className="mt-2 text-xs text-muted">Arraste para mudar a ordem ou para dentro de um grupo. Shift + clique seleciona várias; Ctrl+G agrupa.</p>
          </Section>

          {selLayers.length > 1 && (
            <Section title={`${selLayers.length} camadas selecionadas`}>
              <AlignButtons align={align} />
              <div className="mt-3 flex flex-wrap gap-2">
                <Button variant="secondary" size="sm" onClick={doGroup}><Group size={15} /> Agrupar</Button>
                <Button variant="secondary" size="sm" onClick={mergeDown}><Layers size={15} /> Mesclar</Button>
                <Button variant="secondary" size="sm" onClick={duplicate}><Copy size={15} /> Duplicar</Button>
                <Button variant="secondary" size="sm" onClick={toggleLock}><Lock size={15} /> Travar/destravar</Button>
                <Button variant="danger" size="sm" onClick={() => removeLayers()}><Trash2 size={15} /> Excluir</Button>
              </div>
            </Section>
          )}

          {selMask && (
            <Section title="Seleção">
              <div className="flex flex-wrap gap-2" data-testid="editor-selection-panel">
                <Button variant="secondary" size="sm" onClick={eraseSelection} disabled={!leaf} title="Delete">Apagar na camada</Button>
                <Button variant="secondary" size="sm" onClick={maskFromSelection} disabled={!leaf}>Máscara da seleção</Button>
                <Button variant="secondary" size="sm" onClick={() => layerViaCopy(false)} disabled={!leaf} title="Ctrl+J">Nova camada (cópia)</Button>
                <Button variant="secondary" size="sm" onClick={() => fillSelection(color)} title="Alt+Backspace">Preencher</Button>
                <Button variant="secondary" size="sm" onClick={() => strokeSelection(Math.max(1, Math.round(brushSize / 3)))}>Traçar</Button>
                <Button variant="secondary" size="sm" onClick={cropToSelection}><Crop size={15} /> Cortar</Button>
                <Button variant="ghost" size="sm" onClick={invertSelection}>Inverter</Button>
                <Button variant="ghost" size="sm" onClick={deselect}>Desmarcar</Button>
              </div>
            </Section>
          )}

          {selected && <Props key={selected.id} l={selected} patch={patch} textRef={textRef} canClip={canClipSel}
            act={{ duplicate, remove: () => removeLayers(), align, maskAction, bg: { busy: !!bgJob, run: () => removeBackground(selected.id) }, rasterize: () => doRasterize(), ungroup: () => doUngroup(), flip: flipLayer }} />}

          <Section title="Documento">
            <div className="grid grid-cols-4 gap-2">
              <Button variant="secondary" size="sm" onClick={() => rotate(-1)} title="Girar 90° à esquerda" aria-label="Girar 90° à esquerda"><RotateCcw size={16} /></Button>
              <Button variant="secondary" size="sm" onClick={() => rotate(1)} title="Girar 90° à direita" aria-label="Girar 90° à direita"><RotateCw size={16} /></Button>
              <Button variant="secondary" size="sm" onClick={() => flip(true)} title="Espelhar" aria-label="Espelhar tudo"><FlipHorizontal2 size={16} /></Button>
              <Button variant="secondary" size="sm" onClick={() => flip(false)} title="Inverter" aria-label="Inverter tudo"><FlipVertical2 size={16} /></Button>
            </div>
            <Button variant={crop ? "primary" : "secondary"} size="sm" className="mt-2 w-full" onClick={() => startCrop()}><Crop size={16} /> Recortar</Button>
            {crop && (
              <div className="mt-3 space-y-3">
                <Segmented value={ratio} onChange={changeRatio} ariaLabel="Proporção do recorte"
                  options={[{ value: "free", label: "Livre" }, { value: "1", label: "1:1" }, { value: "16:9", label: "16:9" }, { value: "9:16", label: "9:16" }, { value: "4:3", label: "4:3" }]} />
                <div className="flex gap-2">
                  <Button size="sm" onClick={applyCrop}>Aplicar recorte</Button>
                  <Button variant="secondary" size="sm" onClick={() => setCrop(null)}>Cancelar</Button>
                </div>
              </div>
            )}
            <div className="mt-4 grid grid-cols-2 gap-3">
              <Field label="Largura" htmlFor="ed-w"><NumberInput id="ed-w" value={rw} onChange={changeW} min={1} max={16384} /></Field>
              <Field label="Altura" htmlFor="ed-h"><NumberInput id="ed-h" value={rh} onChange={changeH} min={1} max={16384} /></Field>
            </div>
            <div className="mt-2"><Checkbox checked={lockRatio} onChange={setLockRatio} label="Manter proporção" /></div>
            <Button variant="secondary" size="sm" className="mt-2 w-full" onClick={resize} disabled={!resizeOk}>Redimensionar tudo</Button>
            <div className="mt-4 flex items-end gap-3">
              <Field label="Fundo" htmlFor="ed-bg"><input id="ed-bg" type="color" value={doc.bg ?? "#ffffff"} disabled={!doc.bg} onChange={(e) => commit({ ...doc, bg: e.target.value }, "bg")} className="h-9 w-14 rounded border border-border" /></Field>
              <div className="pb-2"><Checkbox checked={!doc.bg} onChange={(t) => commit({ ...doc, bg: t ? null : "#ffffff" })} label="Transparente" /></div>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Button variant="secondary" size="sm" onClick={saveProject} data-testid="editor-save-project" title="Salva camadas, grupos, máscaras, efeitos e textos para continuar depois"><Save size={16} /> Salvar projeto</Button>
              <Button variant="secondary" size="sm" onClick={() => projRef.current?.click()}><FolderOpen size={16} /> Abrir projeto</Button>
            </div>
            <Button variant="ghost" size="sm" className="mt-2 w-full" onClick={() => fileRef.current?.click()}><ImagePlus size={16} /> Abrir outra imagem</Button>
          </Section>

          <div ref={exportRef}>
            <Section title="Exportar">
              <div className="space-y-3">
                <input className="field" value={name} onChange={(e) => setName(e.target.value)} aria-label="Nome do arquivo" />
                <Field label="Formato" htmlFor="ed-fmt"><Select id="ed-fmt" value={fmt} onChange={(v) => setFmt(v as OutFmt)} options={OUT_FORMATS.map(({ value, label }) => ({ value, label }))} /></Field>
                {OUT_FORMATS.find((f) => f.value === fmt)?.note && <p className="text-xs text-muted">{OUT_FORMATS.find((f) => f.value === fmt)!.note}</p>}
                {LOSSY.includes(fmt) && <Field label="Qualidade" htmlFor="ed-q"><Range id="ed-q" value={quality} onChange={setQuality} min={40} max={100} format={(v) => `${v}%`} /></Field>}
                <Button className="w-full" onClick={save} disabled={exporting} data-testid="editor-save"><Download size={16} /> {exporting ? "Gerando…" : `Baixar ${fmt === "jpg" ? "JPG" : fmt.toUpperCase()}`}</Button>
                {estimate !== null && <p className="text-xs text-muted">Tamanho estimado: {formatBytes(estimate)}{(fmt === "jpg" || fmt === "bmp") && !doc.bg ? ` · ${fmt.toUpperCase()} não tem transparência: o fundo sai branco` : ""}</p>}
              </div>
            </Section>
          </div>
        </div>
      </div>

      {/* Menu do botão direito */}
      {menu && (
        <div role="menu" data-testid="editor-menu" onPointerDown={(e) => e.stopPropagation()}
          className="fixed z-50 min-w-56 rounded-xl border border-border bg-surface p-1 text-sm shadow-xl"
          style={{ left: Math.min(menu.x, window.innerWidth - 250), top: Math.max(8, Math.min(menu.y, window.innerHeight - 470)) }}>
          {selLayers.length > 0 && (
            <>
              <MenuItem icon={<ArrowUpToLine size={15} />} label="Trazer para a frente" keys="Ctrl+Shift+]" onClick={() => { reorder("front"); setMenu(null); }} />
              <MenuItem icon={<ChevronUp size={15} />} label="Avançar" keys="Ctrl+]" onClick={() => { reorder("up"); setMenu(null); }} />
              <MenuItem icon={<ChevronDown size={15} />} label="Recuar" keys="Ctrl+[" onClick={() => { reorder("down"); setMenu(null); }} />
              <MenuItem icon={<ArrowDownToLine size={15} />} label="Enviar para trás" keys="Ctrl+Shift+[" onClick={() => { reorder("back"); setMenu(null); }} />
              <div className="my-1 h-px bg-border" />
              <MenuItem icon={<Group size={15} />} label="Agrupar" keys="Ctrl+G" onClick={() => { doGroup(); setMenu(null); }} />
              {selected?.kind === "group" && <MenuItem icon={<Ungroup size={15} />} label="Desagrupar" keys="Ctrl+Shift+G" onClick={() => { doUngroup(); setMenu(null); }} />}
              <MenuItem icon={<Copy size={15} />} label="Duplicar" keys="Ctrl+J" onClick={() => { duplicate(); setMenu(null); }} />
              <MenuItem icon={<Copy size={15} />} label="Copiar" keys="Ctrl+C" onClick={() => { copy(); setMenu(null); }} />
              <MenuItem icon={<Scissors size={15} />} label="Recortar" keys="Ctrl+X" onClick={() => { copy(); removeLayers(); setMenu(null); }} />
            </>
          )}
          {clipRef.current.tops.length > 0 && <MenuItem icon={<ClipboardPaste size={15} />} label="Colar" keys="Ctrl+V" onClick={() => { paste(); setMenu(null); }} />}
          {selMask && (
            <>
              <div className="my-1 h-px bg-border" />
              <MenuItem label="Camada via cópia" keys="Ctrl+J" disabled={!leaf} onClick={() => { layerViaCopy(false); setMenu(null); }} />
              <MenuItem label="Preencher seleção" keys="Alt+Backspace" onClick={() => { fillSelection(color); setMenu(null); }} />
              <MenuItem label="Desmarcar" keys="Ctrl+D" onClick={() => { deselect(); setMenu(null); }} />
            </>
          )}
          {selLayers.length > 0 && (
            <>
              <div className="my-1 h-px bg-border" />
              <MenuItem icon={selLayers.every((l) => l.locked) ? <LockOpen size={15} /> : <Lock size={15} />} label={selLayers.every((l) => l.locked) ? "Destravar" : "Travar"} onClick={() => { toggleLock(); setMenu(null); }} />
              {selected && selected.kind !== "image" && <MenuItem icon={<Layers size={15} />} label={selected.kind === "group" ? "Mesclar grupo" : "Rasterizar"} onClick={() => { doRasterize(); setMenu(null); }} />}
              <MenuItem icon={<Layers size={15} />} label={selIds.length > 1 ? "Mesclar camadas" : "Mesclar para baixo"} keys="Ctrl+E" onClick={() => { mergeDown(); setMenu(null); }} />
              {selected?.kind === "image" && <MenuItem icon={<Wand2 size={15} />} label="Remover fundo" disabled={!!bgJob} onClick={() => { setMenu(null); void removeBackground(selected.id); }} />}
              <div className="my-1 h-px bg-border" />
              <MenuItem icon={<Trash2 size={15} />} label="Excluir" keys="Delete" danger onClick={() => { removeLayers(); setMenu(null); }} />
            </>
          )}
        </div>
      )}
    </>
  );
}
