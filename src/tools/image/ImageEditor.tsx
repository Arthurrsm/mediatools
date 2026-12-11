"use client";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as RPE, type ReactNode } from "react";
import {
  Circle, Copy, CornerDownRight, Crop, Download, Eye, EyeOff, FilePlus2, FlipHorizontal2, FlipVertical2, GripVertical, ImagePlus, Lock, LockOpen,
  Maximize, Minus, MousePointer2, MoveUpRight, Redo2, RotateCcw, RotateCw, Ruler, Square, Trash2, Type, Undo2, ZoomIn, ZoomOut,
} from "lucide-react";
import { FileDropzone } from "@/components/tool/FileDropzone";
import { Section } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Checkbox, Field, NumberInput, Range, Segmented, Select } from "@/components/ui/Fields";
import { decodeImage, encodeImage, imageExt } from "@/lib/image/codec";
import { takePendingImage } from "@/lib/image/handoff";
import { downloadBlob } from "@/lib/files";
import { baseName, formatBytes } from "@/lib/format";
import { toUserMessage } from "@/lib/errors";
import {
  ADJ, DEFAULT_ADJ, FONTS, KIND_LABEL, bounds, center, cropDoc, fitText, flipDoc, hitTest, newImage, newShape, newText, norm, renderDoc, renderToCanvas,
  rotateDoc, rotatePt, scaleDoc, uid, type Doc, type Layer, type Pt, type ShapeKind, type TextLayer,
} from "@/lib/image/editor/model";

const HISTORY_MAX = 60;
const RULER = 22; // espessura das réguas (px de tela)
const PAD = 32; // margem em volta da imagem dentro da área de trabalho
type Tool = "select" | ShapeKind | "text";
type OutFmt = "png" | "jpg" | "webp";
type RatioKey = "free" | "1" | "16:9" | "9:16" | "4:3";
const RATIOS: Record<RatioKey, number | null> = { free: null, "1": 1, "16:9": 16 / 9, "9:16": 9 / 16, "4:3": 4 / 3 };
interface Rect { x: number; y: number; w: number; h: number }
interface Guides { v: number[]; h: number[] }
type Handle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";
const HANDLES: Handle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
const HANDLE_POS: Record<Handle, [number, number]> = { nw: [0, 0], n: [0.5, 0], ne: [1, 0], e: [1, 0.5], se: [1, 1], s: [0.5, 1], sw: [0, 1], w: [0, 0.5] };

const TOOLS: { id: Tool; label: string; key: string; icon: ReactNode }[] = [
  { id: "select", label: "Selecionar e mover", key: "V", icon: <MousePointer2 size={18} /> },
  { id: "rect", label: "Retângulo", key: "R", icon: <Square size={18} /> },
  { id: "ellipse", label: "Elipse", key: "E", icon: <Circle size={18} /> },
  { id: "line", label: "Linha", key: "L", icon: <Minus size={18} className="-rotate-45" /> },
  { id: "arrow", label: "Seta", key: "A", icon: <MoveUpRight size={18} /> },
  { id: "text", label: "Texto", key: "T", icon: <Type size={18} /> },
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

/** Editor de imagens em camadas: formas, textos, imagens, máscaras de recorte, réguas/guias, ajustes e exportação. */
export default function ImageEditor() {
  const [doc, setDocState] = useState<Doc | null>(null);
  const docRef = useRef<Doc | null>(null);
  const undoRef = useRef<Doc[]>([]);
  const redoRef = useRef<Doc[]>([]);
  const lastKey = useRef<{ key: string; t: number } | null>(null);
  const [, setHist] = useState(0);
  const [sel, setSel] = useState<string | null>(null);
  const [tool, setTool] = useState<Tool>("select");
  const [zoomSel, setZoomSel] = useState<number | null>(null); // null = ajustar à tela
  const [fit, setFit] = useState(1);
  const [rulers, setRulers] = useState(true);
  const [guides, setGuides] = useState<Guides>({ v: [], h: [] });
  const [cursor, setCursor] = useState<Pt | null>(null);
  const [crop, setCrop] = useState<Rect | null>(null);
  const [ratio, setRatio] = useState<RatioKey>("free");
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("imagem-editada");
  const [fmt, setFmt] = useState<OutFmt>("png");
  const [quality, setQuality] = useState(92);
  const [estimate, setEstimate] = useState<number | null>(null);
  const [blank, setBlank] = useState({ w: 1280, h: 720, color: "#ffffff", transparent: false });
  const [rw, setRw] = useState(0);
  const [rh, setRh] = useState(0);
  const [lockRatio, setLockRatio] = useState(true);
  const [renaming, setRenaming] = useState<string | null>(null);

  const cvRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null); // área com rolagem
  const paperRef = useRef<HTMLDivElement>(null); // a imagem (na escala do zoom)
  const fileRef = useRef<HTMLInputElement>(null);
  const addImgRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);

  const zoom = zoomSel ?? fit;
  const layers = doc?.layers ?? [];
  const selected = layers.find((l) => l.id === sel) ?? null;

  // ── Estado com histórico ──
  const setDoc = (d: Doc) => { docRef.current = d; setDocState(d); };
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
  const undo = () => { const d = docRef.current; if (!d || !undoRef.current.length) return; redoRef.current.push(d); setDoc(undoRef.current.pop()!); lastKey.current = null; setCrop(null); setHist((h) => h + 1); };
  const redo = () => { const d = docRef.current; if (!d || !redoRef.current.length) return; undoRef.current.push(d); setDoc(redoRef.current.pop()!); lastKey.current = null; setCrop(null); setHist((h) => h + 1); };
  const mutate = (fn: (l: Layer) => Layer, key?: string, id = sel) => {
    const d = docRef.current; if (!d || !id) return;
    commit({ ...d, layers: d.layers.map((l) => (l.id === id ? fn(l) : l)) }, key ? `${key}:${id}` : undefined);
  };
  const patch = (p: Partial<Layer>, key?: string) => mutate((l) => {
    const n = { ...l, ...p } as Layer;
    return n.kind === "text" && ("text" in p || "size" in p || "font" in p || "bold" in p || "italic" in p || "strokeW" in p || "strokeOn" in p) ? fitText(n) : n;
  }, key);

  // ── Abrir ──
  const startDoc = (d: Doc, fileName: string) => {
    undoRef.current = []; redoRef.current = []; lastKey.current = null;
    setDoc(d); setSel(null); setTool("select"); setCrop(null); setZoomSel(null); setGuides({ v: [], h: [] });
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
  const addImage = async (blob: Blob, fileName: string) => {
    const d0 = docRef.current; if (!d0) return open(blob, fileName);
    try {
      const d = await decodeImage(blob, fileName);
      const src = canvasFrom(d.bitmap, d.width, d.height);
      if ("close" in d.bitmap) d.bitmap.close();
      const k = Math.min(1, (d0.w * 0.8) / d.width, (d0.h * 0.8) / d.height);
      const w = d.width * k, h = d.height * k;
      const l = newImage(src, baseName(fileName) || "Imagem", (d0.w - w) / 2, (d0.h - h) / 2, w, h);
      commit({ ...d0, layers: [...d0.layers, l] }); setSel(l.id); setTool("select");
    } catch (e) { setError(toUserMessage(e)); }
  };

  useEffect(() => {
    const p = takePendingImage();
    if (p) void open(p.blob, p.name);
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

  // ── Desenho ──
  useEffect(() => {
    const c = cvRef.current;
    if (!c || !doc) return;
    if (c.width !== doc.w || c.height !== doc.h) { c.width = doc.w; c.height = doc.h; }
    renderDoc(c.getContext("2d")!, doc);
  }, [doc]);
  useEffect(() => { if (doc) { setRw(doc.w); setRh(doc.h); } }, [doc?.w, doc?.h]); // eslint-disable-line react-hooks/exhaustive-deps

  const toDoc = (e: { clientX: number; clientY: number }): Pt => {
    const r = paperRef.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / zoom, y: (e.clientY - r.top) / zoom };
  };

  // ── Encaixe nas guias, bordas e centro ──
  const snap = (l: Layer, dx: number, dy: number) => {
    const d = docRef.current!;
    const thr = 6 / zoom;
    const b = bounds({ ...l, x: l.x + dx, y: l.y + dy });
    const best = (vals: number[], targets: number[]) => {
      let m: number | null = null;
      for (const v of vals) for (const t of targets) if (Math.abs(t - v) < thr && (m === null || Math.abs(t - v) < Math.abs(m))) m = t - v;
      return m ?? 0;
    };
    return {
      dx: dx + best([b.x1, (b.x1 + b.x2) / 2, b.x2], [0, d.w / 2, d.w, ...guides.v]),
      dy: dy + best([b.y1, (b.y1 + b.y2) / 2, b.y2], [0, d.h / 2, d.h, ...guides.h]),
    };
  };

  // ── Interação na imagem ──
  const drag = useRef<null | { kind: "move" | "resize" | "rotate" | "draw"; start: Pt; l0: Layer; before: Doc; handle?: Handle; moved: boolean }>(null);
  const onPaperDown = (e: RPE<HTMLDivElement>) => {
    const d = docRef.current;
    if (!d || e.button !== 0 || crop) return;
    const p = toDoc(e);
    const el = e.currentTarget;
    const handle = (e.target as HTMLElement).dataset.h as Handle | "rot" | undefined;
    if (tool === "text") {
      const t = newText("Seu texto", 0, 0, Math.max(16, Math.round(Math.min(d.w, d.h) / 10)));
      const placed = { ...t, x: p.x - t.w / 2, y: p.y - t.h / 2 };
      commit({ ...d, layers: [...d.layers, placed] }); setSel(placed.id); setTool("select");
      setTimeout(() => { textRef.current?.focus(); textRef.current?.select(); }, 50);
      return;
    }
    let l0: Layer | null = null, kind: "move" | "resize" | "rotate" | "draw";
    if (tool !== "select") {
      const shape = newShape(tool, p.x, p.y, 0, 0);
      setDoc({ ...d, layers: [...d.layers, shape] }); setSel(shape.id);
      l0 = shape; kind = "draw";
    } else if (handle && selected) {
      l0 = selected; kind = handle === "rot" ? "rotate" : "resize";
    } else {
      const hit = hitTest(d.layers, p, 4 / zoom);
      setSel(hit?.id ?? null);
      if (!hit) return;
      l0 = hit; kind = "move";
    }
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    drag.current = { kind, start: p, l0, before: d, handle: handle && handle !== "rot" ? handle : undefined, moved: false };
  };
  const onPaperMove = (e: RPE<HTMLDivElement>) => {
    const p = toDoc(e);
    setCursor(p);
    const g = drag.current, d = docRef.current;
    if (!g || !d) return;
    g.moved = true;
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
      n = { ...l0, x: Math.min(g.start.x, g.start.x + w), y: Math.min(g.start.y, g.start.y + h), w: Math.abs(w), h: Math.abs(h), flipX: w < 0, flipY: h < 0 };
    } else if (g.kind === "move") {
      const s = e.altKey ? { dx: p.x - g.start.x, dy: p.y - g.start.y } : snap(l0, p.x - g.start.x, p.y - g.start.y);
      n = { ...l0, x: l0.x + s.dx, y: l0.y + s.dy };
    } else if (g.kind === "rotate") {
      const c = center(l0);
      let a = (Math.atan2(p.y - c.y, p.x - c.x) * 180) / Math.PI + 90;
      if (e.shiftKey) a = Math.round(a / 15) * 15;
      n = { ...l0, rotation: norm(a) };
    } else {
      const h = g.handle!;
      const sx = h.includes("e") ? 1 : h.includes("w") ? -1 : 0, sy = h.includes("s") ? 1 : h.includes("n") ? -1 : 0;
      const ld = rotatePt({ x: p.x - g.start.x, y: p.y - g.start.y }, -l0.rotation);
      let w = Math.max(2, l0.w + sx * ld.x), hh = Math.max(2, l0.h + sy * ld.y);
      const keep = l0.kind === "text" || (l0.kind === "image" ? !e.shiftKey && !!sx && !!sy : e.shiftKey);
      if (keep) {
        const k = sx && sy ? Math.max(w / l0.w, hh / l0.h) : sx ? w / l0.w : hh / l0.h;
        w = Math.max(2, l0.w * k); hh = Math.max(2, l0.h * k);
      }
      const shift = rotatePt({ x: (sx * (w - l0.w)) / 2, y: (sy * (hh - l0.h)) / 2 }, l0.rotation);
      const c = center(l0);
      n = { ...l0, w, h: hh, x: c.x + shift.x - w / 2, y: c.y + shift.y - hh / 2 };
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
    if (!g || !d) return;
    if (g.kind === "draw") {
      const l = d.layers.find((x) => x.id === g.l0.id)!;
      const tiny = l.w < 3 && l.h < 3;
      // Clique sem arrastar: cria a forma num tamanho padrão
      const s = Math.round(Math.min(d.w, d.h) / 4);
      const fixed = tiny ? (l.kind === "line" || l.kind === "arrow" ? { ...l, w: s, h: 0.01, flipY: false, flipX: false } : { ...l, x: l.x - s / 2, y: l.y - s / 2, w: s, h: s }) : l;
      setDocState(g.before); docRef.current = g.before;
      commit({ ...d, layers: d.layers.map((x) => (x.id === fixed.id ? fixed : x)) });
      setTool("select");
      return;
    }
    if (g.moved && d !== g.before) { docRef.current = g.before; commit(d); }
  };

  // ── Camadas ──
  const removeLayer = (id = sel) => { const d = docRef.current; if (!d || !id) return; commit({ ...d, layers: d.layers.filter((l) => l.id !== id) }); if (id === sel) setSel(null); };
  const duplicate = () => {
    const d = docRef.current; if (!d || !selected) return;
    const c = { ...selected, id: uid(), name: `${selected.name} (cópia)`, x: selected.x + 12, y: selected.y + 12 } as Layer;
    const i = d.layers.findIndex((l) => l.id === selected.id);
    commit({ ...d, layers: [...d.layers.slice(0, i + 1), c, ...d.layers.slice(i + 1)] }); setSel(c.id);
  };
  const moveTo = (id: string, toIndex: number) => {
    const d = docRef.current; if (!d) return;
    const from = d.layers.findIndex((l) => l.id === id);
    if (from < 0 || from === toIndex) return;
    const ls = [...d.layers];
    const [l] = ls.splice(from, 1);
    ls.splice(Math.max(0, Math.min(ls.length, toIndex)), 0, l);
    commit({ ...d, layers: ls });
  };

  // Arrastar camadas na lista (mouse, caneta ou toque)
  const listRef = useRef<HTMLDivElement>(null);
  const [rowDrag, setRowDragState] = useState<null | { id: string; over: number; y: number; active: boolean }>(null);
  const rowDragRef = useRef<typeof rowDrag>(null);
  const setRowDrag = (v: typeof rowDrag) => { rowDragRef.current = v; setRowDragState(v); };
  const onRowDown = (e: RPE<HTMLDivElement>, id: string) => {
    if ((e.target as HTMLElement).closest("button,input")) return;
    setSel(id);
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const y0 = e.clientY;
    const rows = () => Array.from(listRef.current?.querySelectorAll<HTMLElement>("[data-row]") ?? []);
    const move = (ev: PointerEvent) => {
      if (Math.abs(ev.clientY - y0) < 4 && !rowDragRef.current) return;
      // posição visual (lista de cima para baixo) → índice no documento (de baixo para cima)
      const rs = rows();
      let vis = rs.length;
      for (let i = 0; i < rs.length; i++) { const r = rs[i].getBoundingClientRect(); if (ev.clientY < r.top + r.height / 2) { vis = i; break; } }
      setRowDrag({ id, over: vis, y: ev.clientY, active: true });
    };
    const up = () => {
      el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up);
      const rd = rowDragRef.current;
      setRowDrag(null);
      const d = docRef.current;
      if (rd?.active && d) {
        const n = d.layers.length;
        const fromVis = n - 1 - d.layers.findIndex((l) => l.id === id);
        const toVis = Math.max(0, Math.min(n - 1, rd.over > fromVis ? rd.over - 1 : rd.over));
        moveTo(id, n - 1 - toVis);
      }
    };
    el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
  };

  // ── Documento ──
  const rotate = (dir: 1 | -1) => { const d = docRef.current; if (d) { setCrop(null); commit(rotateDoc(d, dir)); } };
  const flip = (h: boolean) => { const d = docRef.current; if (d) { setCrop(null); commit(flipDoc(d, h)); } };
  const changeW = (v: number) => { setRw(v); if (lockRatio && doc && v > 0) setRh(Math.max(1, Math.round((v * doc.h) / doc.w))); };
  const changeH = (v: number) => { setRh(v); if (lockRatio && doc && v > 0) setRw(Math.max(1, Math.round((v * doc.w) / doc.h))); };
  const resizeOk = rw >= 1 && rh >= 1 && rw <= 16384 && rh <= 16384;
  const resize = () => { const d = docRef.current; if (d && resizeOk && (rw !== d.w || rh !== d.h)) commit(scaleDoc(d, Math.round(rw), Math.round(rh))); };

  const startCrop = () => {
    const d = docRef.current; if (!d) return;
    if (crop) { setCrop(null); return; }
    setSel(null); setTool("select");
    setCrop(fitRatio({ x: d.w * 0.1, y: d.h * 0.1, w: d.w * 0.8, h: d.h * 0.8 }, RATIOS[ratio], d.w, d.h));
  };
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
    setCrop(null);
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
    if (mod && k === "z" && !e.shiftKey) { e.preventDefault(); undo(); }
    else if (mod && (k === "y" || (k === "z" && e.shiftKey))) { e.preventDefault(); redo(); }
    else if (mod && k === "d") { e.preventDefault(); duplicate(); }
    else if ((e.key === "Delete" || e.key === "Backspace") && selected) { e.preventDefault(); removeLayer(); }
    else if (e.key === "Escape") { setCrop(null); setSel(null); setTool("select"); }
    else if (e.key === "Enter" && crop) applyCrop();
    else if (selected && e.key.startsWith("Arrow")) {
      e.preventDefault();
      const s = e.shiftKey ? 10 : 1;
      patch({ x: selected.x + (k === "arrowleft" ? -s : k === "arrowright" ? s : 0), y: selected.y + (k === "arrowup" ? -s : k === "arrowdown" ? s : 0) }, "nudge");
    } else if (!mod) {
      const t = TOOLS.find((x) => x.key.toLowerCase() === k);
      if (t) { setTool(t.id); setCrop(null); }
    }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keys.current(e);
    const onPaste = (e: ClipboardEvent) => {
      const f = Array.from(e.clipboardData?.items ?? []).find((i) => i.type.startsWith("image/"))?.getAsFile();
      if (!f) return;
      e.preventDefault();
      if (docRef.current) void addImage(f, "colada.png"); else void open(f, "colada.png");
    };
    window.addEventListener("keydown", onKey); window.addEventListener("paste", onPaste);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("paste", onPaste); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Exportar ──
  const flat = () => renderToCanvas(docRef.current!, fmt === "jpg" ? "#ffffff" : undefined);
  useEffect(() => {
    if (!doc) return;
    const t = setTimeout(() => { encodeImage(flat(), fmt, quality).then((b) => setEstimate(b.size)).catch(() => setEstimate(null)); }, 500);
    return () => clearTimeout(t);
  }, [doc, fmt, quality]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async () => {
    setError(null);
    try {
      if (crop) applyCrop();
      const blob = await encodeImage(flat(), fmt, quality);
      downloadBlob(blob, `${(name.trim() || "imagem").replace(/[\\/:*?"<>|]/g, "_")}.${imageExt(fmt)}`);
    } catch (e) { setError(toUserMessage(e)); }
  };

  // ─────────────────────────────────────────────────────────────────────────
  if (!doc) {
    return (
      <>
        <Section title="1. Imagem">
          <FileDropzone kind="image" files={[]} onFiles={(f) => f[0] && open(f[0], f[0].name)} label="Arraste uma imagem, clique para escolher ou cole com Ctrl+V" />
          <div className="mt-5 flex flex-wrap items-end gap-3 border-t border-border pt-5">
            <p className="w-full text-sm font-medium">Ou comece com uma tela em branco</p>
            <Field label="Largura" htmlFor="nb-w"><NumberInput id="nb-w" value={blank.w} onChange={(w) => setBlank((b) => ({ ...b, w }))} min={1} max={8192} /></Field>
            <Field label="Altura" htmlFor="nb-h"><NumberInput id="nb-h" value={blank.h} onChange={(h) => setBlank((b) => ({ ...b, h }))} min={1} max={8192} /></Field>
            <Field label="Fundo" htmlFor="nb-c"><input id="nb-c" type="color" value={blank.color} disabled={blank.transparent} onChange={(e) => setBlank((b) => ({ ...b, color: e.target.value }))} className="h-9 w-14 rounded border border-border" /></Field>
            <div className="pb-2"><Checkbox checked={blank.transparent} onChange={(transparent) => setBlank((b) => ({ ...b, transparent }))} label="Transparente" /></div>
            <Button variant="secondary" onClick={openBlank} data-testid="editor-blank"><FilePlus2 size={16} /> Criar</Button>
          </div>
        </Section>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      </>
    );
  }

  const z = zoom;
  const visualLayers = [...layers].reverse();
  const dragFromVis = rowDrag ? visualLayers.findIndex((l) => l.id === rowDrag.id) : -1;

  return (
    <>
      <input ref={fileRef} type="file" accept="image/*" hidden data-testid="editor-file" onChange={(e) => { const f = e.target.files?.[0]; if (f) void open(f, f.name); e.target.value = ""; }} />
      <input ref={addImgRef} type="file" accept="image/*" hidden data-testid="editor-add-image" onChange={(e) => { const f = e.target.files?.[0]; if (f) void addImage(f, f.name); e.target.value = ""; }} />
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}

      {/* Barra de ferramentas */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-card border border-border bg-surface p-2" role="toolbar" aria-label="Ferramentas">
        {TOOLS.map((t) => (
          <button key={t.id} type="button" title={`${t.label} (${t.key})`} aria-label={t.label} aria-pressed={tool === t.id}
            onClick={() => { setTool(t.id); setCrop(null); }}
            className={`rounded-lg p-2 ${tool === t.id ? "bg-brand text-brand-contrast" : "text-muted hover:bg-surface-2 hover:text-text"}`}>{t.icon}</button>
        ))}
        <button type="button" title="Adicionar imagem como camada" aria-label="Adicionar imagem" onClick={() => addImgRef.current?.click()} className="rounded-lg p-2 text-muted hover:bg-surface-2 hover:text-text"><ImagePlus size={18} /></button>
        <span className="mx-1 h-6 w-px bg-border" />
        <button type="button" title="Desfazer (Ctrl+Z)" aria-label="Desfazer" onClick={undo} disabled={!undoRef.current.length} className="rounded-lg p-2 text-muted hover:bg-surface-2 hover:text-text disabled:opacity-40"><Undo2 size={18} /></button>
        <button type="button" title="Refazer (Ctrl+Y)" aria-label="Refazer" onClick={redo} disabled={!redoRef.current.length} className="rounded-lg p-2 text-muted hover:bg-surface-2 hover:text-text disabled:opacity-40"><Redo2 size={18} /></button>
        <span className="mx-1 h-6 w-px bg-border" />
        <button type="button" title="Diminuir zoom" aria-label="Diminuir zoom" onClick={() => setZoomSel(Math.max(0.05, z / 1.25))} className="rounded-lg p-2 text-muted hover:bg-surface-2 hover:text-text"><ZoomOut size={18} /></button>
        <button type="button" title="Tamanho real (100%)" onClick={() => setZoomSel(1)} className="min-w-14 rounded-lg px-1 py-2 text-xs tabular-nums text-muted hover:bg-surface-2 hover:text-text" data-testid="editor-zoom">{Math.round(z * 100)}%</button>
        <button type="button" title="Aumentar zoom" aria-label="Aumentar zoom" onClick={() => setZoomSel(Math.min(16, z * 1.25))} className="rounded-lg p-2 text-muted hover:bg-surface-2 hover:text-text"><ZoomIn size={18} /></button>
        <button type="button" title="Ajustar à tela" aria-label="Ajustar à tela" onClick={() => setZoomSel(null)} className="rounded-lg p-2 text-muted hover:bg-surface-2 hover:text-text"><Maximize size={18} /></button>
        <button type="button" title="Réguas e guias" aria-label="Réguas" aria-pressed={rulers} onClick={() => setRulers((r) => !r)} className={`rounded-lg p-2 ${rulers ? "text-brand" : "text-muted"} hover:bg-surface-2`}><Ruler size={18} /></button>
        <span className="ml-auto pr-2 text-xs tabular-nums text-muted" data-testid="editor-dims">
          {doc.w} × {doc.h} px{crop ? ` · recorte: ${Math.round(crop.w)} × ${Math.round(crop.h)} px` : ""}{cursor ? ` · ${Math.round(cursor.x)}, ${Math.round(cursor.y)}` : ""}
        </span>
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-[1fr_340px]">
        {/* Área de trabalho com réguas */}
        <div className="overflow-hidden rounded-card border border-border bg-surface-2/40">
          <div className="grid" style={{ gridTemplateColumns: rulers ? `${RULER}px 1fr` : "1fr", gridTemplateRows: rulers ? `${RULER}px 1fr` : "1fr" }}>
            {rulers && <div className="border-b border-r border-border bg-surface" />}
            {rulers && <RulerBar axis="h" zoom={z} paperRef={paperRef} stageRef={stageRef} cursor={cursor?.x ?? null} deps={[doc.w, doc.h, z]} onDown={(e) => onRulerDown(e, "v")} />}
            {rulers && <RulerBar axis="v" zoom={z} paperRef={paperRef} stageRef={stageRef} cursor={cursor?.y ?? null} deps={[doc.w, doc.h, z]} onDown={(e) => onRulerDown(e, "h")} />}
            <div ref={stageRef} className="relative h-[72vh] min-h-80 overflow-auto" onScroll={() => setCursor((c) => (c ? { ...c } : c))}>
              <div className="flex min-h-full min-w-full items-center justify-center" style={{ padding: PAD, width: "max-content" }}>
                <div ref={paperRef} className="checker relative shrink-0 shadow-lg" style={{ width: doc.w * z, height: doc.h * z, touchAction: "none",
                  cursor: tool === "select" ? "default" : tool === "text" ? "text" : "crosshair" }}
                  onPointerDown={onPaperDown} onPointerMove={onPaperMove} onPointerUp={onPaperUp} onPointerLeave={() => !drag.current && setCursor(null)}
                  onDoubleClick={() => { if (selected?.kind === "text") { textRef.current?.focus(); textRef.current?.select(); } }}>
                  <canvas ref={cvRef} data-testid="editor-canvas" className="pointer-events-none absolute inset-0 block h-full w-full" style={{ imageRendering: z >= 2 ? "pixelated" : "auto" }} />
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
                  {/* Seleção */}
                  {selected && !crop && selected.visible && (
                    <div className="pointer-events-none absolute z-20" data-testid="editor-selection"
                      style={{ left: selected.x * z, top: selected.y * z, width: Math.max(1, selected.w * z), height: Math.max(1, selected.h * z), transform: `rotate(${selected.rotation}deg)` }}>
                      <div className="absolute -inset-px border border-brand" />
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
            {tool === "select" ? "Clique para selecionar, arraste para mover (Alt = sem encaixe), use as alças para redimensionar e a bolinha de cima para girar." :
              tool === "text" ? "Clique na imagem para colocar o texto." : "Arraste na imagem para desenhar (Shift = proporção fixa / ângulos de 45°)."}
            {rulers && " Arraste a partir das réguas para criar guias; arraste a guia para fora para apagar."}
          </p>
        </div>

        {/* Painéis */}
        <div className="space-y-4">
          <Section title="Camadas" actions={<span className="text-xs text-muted">{layers.length}</span>}>
            {layers.length === 0 ? <p className="text-sm text-muted">Nenhuma camada. Use as ferramentas acima para desenhar formas, textos ou adicionar imagens.</p> : (
              <div ref={listRef} className="relative max-h-72 space-y-1 overflow-y-auto" data-testid="editor-layers">
                {visualLayers.map((l, vi) => {
                  const showLine = rowDrag?.active && rowDrag.over === vi && vi !== dragFromVis && vi !== dragFromVis + 1;
                  return (
                    <div key={l.id}>
                      {showLine && <div className="h-0.5 rounded bg-brand" />}
                      <div data-row data-testid="layer-row" onPointerDown={(e) => onRowDown(e, l.id)} onDoubleClick={() => setRenaming(l.id)}
                        className={`flex touch-none items-center gap-1 rounded-lg border px-1.5 py-1 text-sm select-none ${l.id === sel ? "border-brand bg-brand/10" : "border-transparent hover:bg-surface-2"} ${rowDrag?.active && rowDrag.id === l.id ? "opacity-50" : ""}`}
                        style={{ paddingLeft: l.clip ? 18 : undefined, cursor: rowDrag?.active ? "grabbing" : "grab" }}>
                        <GripVertical size={14} className="shrink-0 text-muted" />
                        {l.clip && <CornerDownRight size={13} className="shrink-0 text-brand" aria-label="Máscara de recorte" />}
                        <button type="button" aria-label={l.visible ? "Ocultar camada" : "Mostrar camada"} onClick={() => mutate((x) => ({ ...x, visible: !x.visible }), undefined, l.id)} className="p-1 text-muted hover:text-text">{l.visible ? <Eye size={14} /> : <EyeOff size={14} />}</button>
                        {renaming === l.id ? (
                          <input autoFocus className="field !h-7 min-w-0 flex-1 !px-2 !py-0 text-sm" defaultValue={l.name}
                            onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== l.name) mutate((x) => ({ ...x, name: v }), undefined, l.id); setRenaming(null); }}
                            onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") setRenaming(null); }} />
                        ) : <span className="min-w-0 flex-1 truncate" title="Duplo clique para renomear">{l.name}</span>}
                        {l.name !== KIND_LABEL[l.kind] && <span className="text-[10px] text-muted">{KIND_LABEL[l.kind]}</span>}
                        <button type="button" aria-label={l.locked ? "Destravar camada" : "Travar camada"} onClick={() => mutate((x) => ({ ...x, locked: !x.locked }), undefined, l.id)} className={`p-1 ${l.locked ? "text-warning" : "text-muted"} hover:text-text`}>{l.locked ? <Lock size={14} /> : <LockOpen size={14} />}</button>
                        <button type="button" aria-label="Excluir camada" onClick={() => removeLayer(l.id)} className="p-1 text-muted hover:text-danger"><Trash2 size={14} /></button>
                      </div>
                    </div>
                  );
                })}
                {rowDrag?.active && rowDrag.over === visualLayers.length && dragFromVis !== visualLayers.length - 1 && <div className="h-0.5 rounded bg-brand" />}
              </div>
            )}
            <p className="mt-2 text-xs text-muted">Arraste as camadas para mudar a ordem. A de cima aparece na frente.</p>
          </Section>

          {selected && <Props key={selected.id} l={selected} patch={patch} textRef={textRef} duplicate={duplicate} remove={() => removeLayer()} canClip={layers.findIndex((x) => x.id === selected.id) > 0} />}

          <Section title="Documento">
            <div className="grid grid-cols-4 gap-2">
              <Button variant="secondary" size="sm" onClick={() => rotate(-1)} title="Girar 90° à esquerda" aria-label="Girar 90° à esquerda"><RotateCcw size={16} /></Button>
              <Button variant="secondary" size="sm" onClick={() => rotate(1)} title="Girar 90° à direita" aria-label="Girar 90° à direita"><RotateCw size={16} /></Button>
              <Button variant="secondary" size="sm" onClick={() => flip(true)} title="Espelhar" aria-label="Espelhar tudo"><FlipHorizontal2 size={16} /></Button>
              <Button variant="secondary" size="sm" onClick={() => flip(false)} title="Inverter" aria-label="Inverter tudo"><FlipVertical2 size={16} /></Button>
            </div>
            <Button variant={crop ? "primary" : "secondary"} size="sm" className="mt-2 w-full" onClick={startCrop}><Crop size={16} /> Recortar</Button>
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
            <Button variant="ghost" size="sm" className="mt-3 w-full" onClick={() => fileRef.current?.click()}><ImagePlus size={16} /> Abrir outra imagem</Button>
          </Section>

          <Section title="Exportar">
            <div className="space-y-3">
              <input className="field" value={name} onChange={(e) => setName(e.target.value)} aria-label="Nome do arquivo" />
              <Segmented value={fmt} onChange={setFmt} options={[{ value: "png", label: "PNG" }, { value: "jpg", label: "JPG" }, { value: "webp", label: "WebP" }]} />
              {fmt !== "png" && <Field label="Qualidade" htmlFor="ed-q"><Range id="ed-q" value={quality} onChange={setQuality} min={40} max={100} format={(v) => `${v}%`} /></Field>}
              <Button className="w-full" onClick={save} data-testid="editor-save"><Download size={16} /> Baixar imagem</Button>
              {estimate !== null && <p className="text-xs text-muted">Tamanho estimado: {formatBytes(estimate)}{fmt === "jpg" && !doc.bg ? " · JPG não tem transparência: o fundo sai branco" : ""}</p>}
            </div>
          </Section>
        </div>
      </div>
    </>
  );
}

// ── Painel de propriedades da camada selecionada ─────────────────────────────
function ColorRow({ label, on, color, onToggle, onColor, id, children }: { label: string; on: boolean; color: string; onToggle: (v: boolean) => void; onColor: (c: string) => void; id: string; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="w-32"><Checkbox checked={on} onChange={onToggle} label={label} /></div>
      <input id={id} aria-label={`Cor ${label.toLowerCase()}`} type="color" value={color} onChange={(e) => onColor(e.target.value)} className={`h-8 w-12 rounded border border-border ${on ? "" : "opacity-40"}`} />
      {children}
    </div>
  );
}

function Props({ l, patch, textRef, duplicate, remove, canClip }: {
  l: Layer; patch: (p: Partial<Layer>, key?: string) => void; textRef: React.RefObject<HTMLTextAreaElement | null>; duplicate: () => void; remove: () => void; canClip: boolean;
}) {
  const num = (v: number) => Math.round(v * 10) / 10;
  const isLine = l.kind === "line" || l.kind === "arrow";
  return (
    <Section title={`Propriedades · ${KIND_LABEL[l.kind]}`}>
      <div className="space-y-4">
        {l.kind === "text" && (
          <div className="space-y-3">
            <textarea ref={textRef} rows={2} className="field resize-y" value={l.text} aria-label="Texto" data-testid="editor-text" onChange={(e) => patch({ text: e.target.value } as Partial<Layer>, "text")} />
            <div className="grid grid-cols-[1fr_90px] gap-3">
              <Field label="Fonte" htmlFor="ed-font"><Select id="ed-font" value={l.font} onChange={(font) => patch({ font } as Partial<Layer>)} options={FONTS} /></Field>
              <Field label="Tamanho" htmlFor="ed-size"><NumberInput id="ed-size" value={l.size} onChange={(size) => size >= 4 && patch({ size } as Partial<Layer>, "size")} min={4} max={2000} /></Field>
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <Checkbox checked={l.bold} onChange={(bold) => patch({ bold } as Partial<Layer>)} label="Negrito" />
              <Checkbox checked={l.italic} onChange={(italic) => patch({ italic } as Partial<Layer>)} label="Itálico" />
              <Segmented value={l.align} onChange={(align) => patch({ align } as Partial<Layer>)} ariaLabel="Alinhamento"
                options={[{ value: "left", label: "Esq." }, { value: "center", label: "Centro" }, { value: "right", label: "Dir." }]} />
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <Field label="X" htmlFor="pp-x"><NumberInput id="pp-x" value={num(l.x)} onChange={(x) => patch({ x }, "x")} /></Field>
          <Field label="Y" htmlFor="pp-y"><NumberInput id="pp-y" value={num(l.y)} onChange={(y) => patch({ y }, "y")} /></Field>
          {l.kind !== "text" && <Field label="Largura" htmlFor="pp-w"><NumberInput id="pp-w" value={num(l.w)} min={1} onChange={(w) => w >= 1 && patch({ w }, "w")} /></Field>}
          {l.kind !== "text" && <Field label="Altura" htmlFor="pp-h"><NumberInput id="pp-h" value={num(l.h)} min={isLine ? 0 : 1} onChange={(h) => h >= (isLine ? 0 : 1) && patch({ h }, "h")} /></Field>}
          <Field label="Rotação (°)" htmlFor="pp-r"><NumberInput id="pp-r" value={l.rotation} min={-180} max={180} onChange={(rotation) => patch({ rotation: norm(rotation) }, "rot")} /></Field>
          <Field label="Opacidade" htmlFor="pp-o"><Range id="pp-o" value={l.opacity} min={0} max={100} format={(v) => `${v}%`} onChange={(opacity) => patch({ opacity }, "op")} /></Field>
        </div>

        <div className="space-y-2.5 border-t border-border pt-4">
          {!isLine && l.kind !== "image" && (
            <ColorRow id="pp-fill" label="Preenchimento" on={l.fillOn} color={l.fill} onToggle={(fillOn) => patch({ fillOn })} onColor={(fill) => patch({ fill, fillOn: true }, "fill")} />
          )}
          <ColorRow id="pp-stroke" label={isLine ? "Cor da linha" : l.kind === "text" ? "Contorno" : "Borda"} on={isLine ? true : l.strokeOn} color={l.stroke}
            onToggle={(strokeOn) => !isLine && patch({ strokeOn })} onColor={(stroke) => patch(isLine ? { stroke } : { stroke, strokeOn: true }, "stroke")}>
            <div className="w-24"><NumberInput id="pp-sw" value={l.strokeW} min={0} max={500} suffix="px" onChange={(strokeW) => strokeW >= 0 && patch({ strokeW }, "sw")} /></div>
          </ColorRow>
          {l.kind === "rect" && <Field label="Cantos arredondados" htmlFor="pp-rad"><Range id="pp-rad" value={l.radius} min={0} max={Math.round(Math.min(l.w, l.h) / 2)} format={(v) => `${v}px`} onChange={(radius) => patch({ radius } as Partial<Layer>, "rad")} /></Field>}
        </div>

        {l.kind === "image" && (
          <div className="space-y-2 border-t border-border pt-4">
            {ADJ.map((a) => (
              <Field key={a.key} label={a.label} htmlFor={`ed-${a.key}`}>
                <Range id={`ed-${a.key}`} value={l.adj[a.key]} min={a.min} max={a.max} format={(v) => `${v}${a.unit}`}
                  onChange={(v) => patch({ adj: { ...l.adj, [a.key]: v } } as Partial<Layer>, `adj-${a.key}`)} />
              </Field>
            ))}
            <Button variant="ghost" size="sm" onClick={() => patch({ adj: { ...DEFAULT_ADJ } } as Partial<Layer>)}>Zerar ajustes</Button>
          </div>
        )}

        <div className="space-y-2 border-t border-border pt-4">
          <Checkbox checked={l.clip} onChange={(clip) => patch({ clip })} disabled={!canClip}
            label={<span>Máscara de recorte <span className="text-muted">(aparece só dentro da camada de baixo)</span></span>} />
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={() => patch({ flipX: !l.flipX })} title="Espelhar camada" aria-label="Espelhar camada"><FlipHorizontal2 size={15} /></Button>
            <Button variant="secondary" size="sm" onClick={() => patch({ flipY: !l.flipY })} title="Inverter camada" aria-label="Inverter camada"><FlipVertical2 size={15} /></Button>
            <Button variant="secondary" size="sm" onClick={duplicate} title="Duplicar (Ctrl+D)"><Copy size={15} /> Duplicar</Button>
            <Button variant="danger" size="sm" onClick={remove} title="Excluir (Delete)"><Trash2 size={15} /> Excluir</Button>
          </div>
        </div>
      </div>
    </Section>
  );
}

// ── Réguas ───────────────────────────────────────────────────────────────────
function RulerBar({ axis, zoom, paperRef, stageRef, cursor, deps, onDown }: {
  axis: "h" | "v"; zoom: number; paperRef: React.RefObject<HTMLDivElement | null>; stageRef: React.RefObject<HTMLDivElement | null>;
  cursor: number | null; deps: unknown[]; onDown: (e: RPE<HTMLCanvasElement>) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const draw = useCallback(() => {
    const c = ref.current, paper = paperRef.current;
    if (!c || !paper) return;
    const dpr = window.devicePixelRatio || 1;
    const r = c.getBoundingClientRect();
    const len = axis === "h" ? r.width : r.height;
    if (c.width !== Math.round(r.width * dpr) || c.height !== Math.round(r.height * dpr)) { c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr); }
    const x = c.getContext("2d")!;
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    const css = getComputedStyle(c);
    x.fillStyle = css.getPropertyValue("--surface").trim() || "#111"; x.fillRect(0, 0, r.width, r.height);
    const pr = paper.getBoundingClientRect();
    const origin = axis === "h" ? pr.left - r.left : pr.top - r.top;
    const steps = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000];
    const step = steps.find((s) => s * zoom >= 60) ?? 10000;
    const minor = step / (String(step).startsWith("25") ? 5 : String(step).startsWith("2") ? 4 : 5);
    x.strokeStyle = css.getPropertyValue("--muted").trim() || "#888"; x.fillStyle = x.strokeStyle;
    x.font = "10px system-ui, sans-serif"; x.lineWidth = 1;
    const first = Math.floor(-origin / zoom / minor) * minor, last = (len - origin) / zoom;
    x.beginPath();
    for (let v = first; v <= last; v += minor) {
      const pos = Math.round(origin + v * zoom) + 0.5;
      const major = Math.abs(v / step - Math.round(v / step)) < 1e-6;
      const t = major ? RULER : RULER * 0.3;
      if (axis === "h") { x.moveTo(pos, RULER); x.lineTo(pos, RULER - t); } else { x.moveTo(RULER, pos); x.lineTo(RULER - t, pos); }
      if (major) {
        const label = String(Math.round(v));
        if (axis === "h") x.fillText(label, pos + 3, 10);
        else { x.save(); x.translate(10, pos + 3); x.rotate(-Math.PI / 2); x.fillText(label, -x.measureText(label).width, 0); x.restore(); }
      }
    }
    x.stroke();
    if (cursor !== null) {
      const pos = Math.round(origin + cursor * zoom) + 0.5;
      x.strokeStyle = css.getPropertyValue("--brand").trim() || "#2ee6a6"; x.beginPath();
      if (axis === "h") { x.moveTo(pos, 0); x.lineTo(pos, RULER); } else { x.moveTo(0, pos); x.lineTo(RULER, pos); }
      x.stroke();
    }
  }, [axis, zoom, paperRef, cursor]);
  useLayoutEffect(() => { draw(); }); // a cada renderização (zoom, cursor, guias)
  useEffect(() => {
    const st = stageRef.current;
    const ro = new ResizeObserver(draw);
    if (ref.current) ro.observe(ref.current);
    st?.addEventListener("scroll", draw);
    return () => { ro.disconnect(); st?.removeEventListener("scroll", draw); };
  }, [draw, stageRef, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <canvas ref={ref} onPointerDown={onDown} title="Arraste para criar uma guia" aria-label={axis === "h" ? "Régua horizontal" : "Régua vertical"}
      className={`block h-full w-full ${axis === "h" ? "cursor-s-resize border-b" : "cursor-e-resize border-r"} border-border`} />
  );
}
