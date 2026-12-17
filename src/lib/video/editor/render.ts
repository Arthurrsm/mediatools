/**
 * Compositor: desenha um quadro da sequência no instante t. É síncrono; as
 * fontes de vídeo vêm de um provedor (elementos <video> na prévia, quadros
 * decodificados pelo WebCodecs na exportação).
 */
import { clipEnd, prop, sourceTime, transPair, type Clip, type Mask, type MediaItem, type Sequence, type ShapeStyle, type TextStyle } from "./model";
import { animAt, applyEffects, chromaKey, ctx2d, drawTransition, motionOf, NO_ANIM, type AnyCanvas, type Canvas2D, CanvasPool, makeCanvas, type AnimState } from "./effects";

export type FrameFn = (clip: Clip, srcTime: number) => CanvasImageSource | null;
export interface RenderCtx {
  seq: Sequence;
  media: Map<string, MediaItem>;
  images: Map<string, CanvasImageSource & { width: number; height: number }>;
  frame: FrameFn;
  pool: CanvasPool;
  /** Esconde um clipe (ex.: o que está sendo editado no texto) */
  skip?: Set<string>;
}

// px de efeito que devem acompanhar a resolução de saída
const PX_PARAMS = new Set(["blur.v", "motionblur.v", "pixelate.v", "halftone.v", "glow.r", "tiltshift.v", "rgbsplit.v", "wave.amp", "eightbit.v", "scanlines.gap"]);

// ── Texto ────────────────────────────────────────────────────────────────────
const textCache = new Map<string, AnyCanvas>();
function cachePut(m: Map<string, AnyCanvas>, k: string, v: AnyCanvas) { if (m.size > 80) m.delete(m.keys().next().value as string); m.set(k, v); }

export function fontCss(s: TextStyle, px: number) {
  const fam = /\s/.test(s.font) ? `"${s.font}"` : s.font;
  return `${s.italic ? "italic " : ""}${s.weight} ${px}px ${fam}, "Segoe UI", Arial, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
}
function wrapLines(ctx: Canvas2D, text: string, maxW: number, letter: number): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    const words = para.split(/(\s+)/); let line = "";
    for (const w of words) {
      const test = line + w;
      if (line && measure(ctx, test.trimEnd(), letter) > maxW) { out.push(line.trimEnd()); line = w.trimStart(); } else line = test;
    }
    out.push(line);
  }
  return out;
}
function measure(ctx: Canvas2D, s: string, letter: number) { return ctx.measureText(s).width + Math.max(0, s.length - 1) * letter; }

export function renderText(s: TextStyle, W: number, H: number, typeFrac = 1): AnyCanvas {
  const key = `${JSON.stringify(s)}|${W}|${H}|${typeFrac >= 1 ? 1 : typeFrac.toFixed(3)}`;
  const hit = textCache.get(key); if (hit) return hit;
  const px = Math.max(4, s.size * H);
  const m = ctx2d(makeCanvas(4, 4)); m.font = fontCss(s, px);
  const letter = s.letter * px / 100;
  const full = wrapLines(m, s.text || " ", s.maxWidth * W, letter);
  let lines = full;
  if (typeFrac < 1) {
    let n = Math.floor(s.text.length * typeFrac); lines = [];
    for (const l of full) { if (n <= 0) { lines.push(""); continue; } lines.push(l.slice(0, n)); n -= l.length + 1; }
  }
  const lh = px * s.lineHeight;
  const widths = full.map((l) => measure(m, l, letter));
  const bw = Math.max(1, ...widths);
  const stroke = s.stroke * px;
  const pad = s.plate ? s.platePad * px : 0;
  const shadowExtra = s.shadow ? (s.shadowBlur + Math.max(Math.abs(s.shadowX), Math.abs(s.shadowY))) * px : 0;
  const margin = Math.ceil(stroke + pad + shadowExtra + px * 0.15);
  const cw = bw + margin * 2, ch = lh * full.length + margin * 2;
  const c = makeCanvas(cw, ch); const x = ctx2d(c);
  x.font = fontCss(s, px); x.textBaseline = "middle"; x.lineJoin = "round";
  if (s.plate) {
    x.save(); x.globalAlpha = s.plateOpacity; x.fillStyle = s.plateColor;
    const r = s.plateRadius * px; rr(x, margin - pad, margin - pad, bw + pad * 2, lh * full.length + pad * 2, r); x.fill(); x.restore();
  }
  let fill: string | CanvasGradient = s.color;
  if (s.gradient) { const g = x.createLinearGradient(0, margin, 0, ch - margin); g.addColorStop(0, s.color); g.addColorStop(1, s.color2); fill = g; }
  lines.forEach((l, i) => {
    const lw = widths[i];
    const lx = s.align === "left" ? margin : s.align === "right" ? margin + bw - lw : margin + (bw - lw) / 2;
    const ly = margin + lh * i + lh / 2;
    const drawStr = (fn: (str: string, xx: number) => void) => {
      if (!letter) { fn(l, lx); return; }
      let xx = lx; for (const ch2 of Array.from(l)) { fn(ch2, xx); xx += m.measureText(ch2).width + letter; }
    };
    if (s.shadow) {
      x.save(); x.shadowColor = s.shadowColor; x.shadowBlur = s.shadowBlur * px; x.shadowOffsetX = s.shadowX * px; x.shadowOffsetY = s.shadowY * px;
      x.fillStyle = s.shadowColor; drawStr((str, xx) => x.fillText(str, xx, ly)); x.restore();
    }
    if (stroke > 0) { x.strokeStyle = s.strokeColor; x.lineWidth = stroke * 2; drawStr((str, xx) => x.strokeText(str, xx, ly)); }
    x.fillStyle = fill; drawStr((str, xx) => x.fillText(str, xx, ly));
    if (s.underline && l) { x.fillRect(lx, ly + px * 0.45, measure(m, l, letter), Math.max(1, px * 0.06)); }
  });
  cachePut(textCache, key, c);
  return c;
}
function rr(x: Canvas2D | Path2D, X: number, Y: number, w: number, h: number, r: number) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  if (!(x instanceof Path2D)) x.beginPath();
  x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + h, r); x.arcTo(X + w, Y + h, X, Y + h, r); x.arcTo(X, Y + h, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath();
}

// ── Formas ──────────────────────────────────────────────────────────────────
const shapeCache = new Map<string, AnyCanvas>();
export function shapePath(type: ShapeStyle["type"], w: number, h: number, s: Pick<ShapeStyle, "radius" | "points" | "inner">): Path2D {
  const p = new Path2D();
  switch (type) {
    case "rect": rr(p, 0, 0, w, h, s.radius * Math.min(w, h)); break;
    case "ellipse": p.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2); break;
    case "triangle": p.moveTo(w / 2, 0); p.lineTo(w, h); p.lineTo(0, h); p.closePath(); break;
    case "star": case "polygon": {
      const n = Math.max(3, Math.round(s.points)), star = type === "star";
      for (let i = 0; i < n * (star ? 2 : 1); i++) {
        const r = star && i % 2 ? s.inner : 1; const a = -Math.PI / 2 + (i * Math.PI * 2) / (n * (star ? 2 : 1));
        const X = w / 2 + Math.cos(a) * r * w / 2, Y = h / 2 + Math.sin(a) * r * h / 2; if (i) p.lineTo(X, Y); else p.moveTo(X, Y);
      }
      p.closePath(); break;
    }
    case "arrow": { const t = h * 0.32; p.moveTo(0, h / 2 - t / 2); p.lineTo(w * 0.62, h / 2 - t / 2); p.lineTo(w * 0.62, 0); p.lineTo(w, h / 2); p.lineTo(w * 0.62, h); p.lineTo(w * 0.62, h / 2 + t / 2); p.lineTo(0, h / 2 + t / 2); p.closePath(); break; }
    case "line": p.rect(0, h / 2 - Math.max(1, h * 0.04), w, Math.max(2, h * 0.08)); break;
    case "heart": {
      p.moveTo(w / 2, h * 0.3);
      p.bezierCurveTo(w / 2, h * 0.05, 0, h * 0.0, 0, h * 0.35); p.bezierCurveTo(0, h * 0.65, w * 0.4, h * 0.8, w / 2, h);
      p.bezierCurveTo(w * 0.6, h * 0.8, w, h * 0.65, w, h * 0.35); p.bezierCurveTo(w, h * 0.0, w / 2, h * 0.05, w / 2, h * 0.3); p.closePath(); break;
    }
    case "bubble": { const r = Math.min(w, h) * 0.2, bh = h * 0.8; rr(p, 0, 0, w, bh, r); p.moveTo(w * 0.2, bh - 1); p.lineTo(w * 0.15, h); p.lineTo(w * 0.38, bh - 1); p.closePath(); break; }
  }
  return p;
}
export function renderShape(s: ShapeStyle, H: number): AnyCanvas {
  const key = `${JSON.stringify(s)}|${H}`;
  const hit = shapeCache.get(key); if (hit) return hit;
  const w = Math.max(2, s.w * H), h = Math.max(2, s.h * H);
  const st = s.stroke * H * 0.01;
  const sh = s.shadow ? (s.shadowBlur + Math.max(Math.abs(s.shadowX), Math.abs(s.shadowY))) * H * 0.5 : 0;
  const m = Math.ceil(st + sh + 2);
  const c = makeCanvas(w + m * 2, h + m * 2); const x = ctx2d(c);
  x.translate(m, m);
  const path = shapePath(s.type, w, h, s);
  let fill: string | CanvasGradient = s.color;
  if (s.gradient === "linear") {
    const a = s.gradAngle * Math.PI / 180, r = Math.hypot(w, h) / 2;
    const g = x.createLinearGradient(w / 2 - Math.cos(a) * r, h / 2 - Math.sin(a) * r, w / 2 + Math.cos(a) * r, h / 2 + Math.sin(a) * r);
    g.addColorStop(0, s.color); g.addColorStop(1, s.color2); fill = g;
  } else if (s.gradient === "radial") {
    const g = x.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.max(w, h) / 2); g.addColorStop(0, s.color); g.addColorStop(1, s.color2); fill = g;
  }
  if (s.shadow) { x.shadowColor = s.shadowColor; x.shadowBlur = s.shadowBlur * H * 0.5; x.shadowOffsetX = s.shadowX * H * 0.5; x.shadowOffsetY = s.shadowY * H * 0.5; }
  if (s.fill) { x.fillStyle = fill; x.fill(path); x.shadowColor = "transparent"; }
  if (st > 0) { x.strokeStyle = s.strokeColor; x.lineWidth = st; x.lineJoin = "round"; x.stroke(path); }
  cachePut(shapeCache, key, c);
  return c;
}

// ── Máscaras ────────────────────────────────────────────────────────────────
function maskCanvas(masks: Mask[], w: number, h: number, pool: CanvasPool): AnyCanvas | null {
  const on = masks.filter((m) => m.on); if (!on.length) return null;
  const out = pool.get(w, h); const ox = ctx2d(out);
  if (on[0].mode === "subtract") { ox.fillStyle = "#fff"; ox.fillRect(0, 0, w, h); }
  for (const m of on) {
    const t = pool.get(w, h); const tx = ctx2d(t);
    const fe = m.feather * Math.min(w, h) * 0.25;
    if (fe > 0.5) tx.filter = `blur(${fe}px)`;
    tx.fillStyle = "#fff";
    tx.save(); tx.translate(m.x * w, m.y * h); tx.rotate(m.rot * Math.PI / 180);
    const mw = m.w * w, mh = m.h * h, big = Math.hypot(w, h) * 2;
    tx.translate(-mw / 2, -mh / 2);
    if (m.shape === "rect") tx.fill(shapePath("rect", mw, mh, { radius: m.radius, points: 4, inner: 0 }));
    else if (m.shape === "ellipse") tx.fill(shapePath("ellipse", mw, mh, { radius: 0, points: 4, inner: 0 }));
    else if (m.shape === "star") tx.fill(shapePath("star", mw, mh, { radius: 0, points: 5, inner: 0.45 }));
    else if (m.shape === "heart") tx.fill(shapePath("heart", mw, mh, { radius: 0, points: 0, inner: 0 }));
    else if (m.shape === "linear") { tx.translate(mw / 2, mh / 2); tx.fillRect(-big, 0, big * 2, big); }
    else if (m.shape === "band") { tx.translate(mw / 2, mh / 2); tx.fillRect(-big, -mh / 2, big * 2, mh); }
    tx.restore(); tx.filter = "none";
    if (m.invert) { const inv = pool.get(w, h); const ix = ctx2d(inv); ix.fillStyle = "#fff"; ix.fillRect(0, 0, w, h); ix.globalCompositeOperation = "destination-out"; ix.drawImage(t, 0, 0); tx.clearRect(0, 0, w, h); tx.drawImage(inv, 0, 0); pool.put(inv); }
    ox.globalCompositeOperation = m.mode === "subtract" ? "destination-out" : m.mode === "intersect" ? "destination-in" : "source-over";
    ox.drawImage(t, 0, 0); ox.globalCompositeOperation = "source-over";
    pool.put(t);
  }
  return out;
}

// ── Geometria de um clipe ───────────────────────────────────────────────────
export interface Geom { cx: number; cy: number; w: number; h: number; rot: number; opacity: number; anim: AnimState }

function sourceSize(c: Clip, rc: RenderCtx, W: number, H: number): { iw: number; ih: number; img: CanvasImageSource | null; gen: boolean } {
  const m = c.media ? rc.media.get(c.media) : undefined;
  if (c.kind === "text" && c.text) { const cv = renderText(c.text, W, H); return { iw: cv.width, ih: cv.height, img: cv, gen: true }; }
  if (c.kind === "shape" && c.shape) { const cv = renderShape(c.shape, H); return { iw: cv.width, ih: cv.height, img: cv, gen: true }; }
  if (c.kind === "color") return { iw: W, ih: H, img: null, gen: true };
  if (c.kind === "image") { const im = rc.images.get(c.bgRemoved ?? c.media ?? ""); return { iw: im?.width || m?.width || W, ih: im?.height || m?.height || H, img: im ?? null, gen: false }; }
  return { iw: m?.width || W, ih: m?.height || H, img: null, gen: false };
}

export function clipGeom(c: Clip, local: number, rc: RenderCtx, W: number, H: number): Geom {
  const { iw, ih, gen } = sourceSize(c, rc, W, H);
  let bw = iw, bh = ih;
  if (!gen) {
    const fitS = c.fit === "cover" ? Math.max(W / iw, H / ih) : Math.min(W / iw, H / ih);
    bw = c.fit === "fill" ? W : iw * fitS; bh = c.fit === "fill" ? H : ih * fitS;
  }
  bw *= 1 - c.crop.l - c.crop.r; bh *= 1 - c.crop.t - c.crop.b;
  const an = animAt(c.anim, local, c.dur);
  const mo = motionOf(c.fx, local);
  const sc = prop(c, "scale", local) * an.scale * mo.scale;
  const w = bw * sc * prop(c, "sx", local) * an.sx, h = bh * sc * prop(c, "sy", local);
  return {
    cx: (prop(c, "x", local) + an.dx + mo.dx) * W, cy: (prop(c, "y", local) + an.dy + mo.dy) * H,
    w, h, rot: prop(c, "rot", local) + an.rot + mo.rot, opacity: Math.max(0, Math.min(1, prop(c, "opacity", local) * an.opacity)), anim: an,
  };
}

/** Desenha um clipe visual no contexto de destino. */
export function drawClip(target: Canvas2D, c: Clip, local: number, t: number, rc: RenderCtx, W: number, H: number) {
  const { pool } = rc;
  const k = W / rc.seq.w;
  if (c.kind === "adjust") {
    const op = prop(c, "opacity", local);
    const cv = target.canvas as AnyCanvas;
    const tmp = pool.get(cv.width, cv.height); ctx2d(tmp).drawImage(cv, 0, 0);
    applyEffects(tmp, c.fx, t, pool, (i, key, v) => fxParam(c, i, key, v, local, k));
    target.save(); target.setTransform(1, 0, 0, 1, 0, 0); target.globalAlpha = op; target.drawImage(tmp, 0, 0); target.restore();
    pool.put(tmp); return;
  }
  const g = clipGeom(c, local, rc, W, H);
  if (g.opacity <= 0.001 || g.w < 0.5 || g.h < 0.5) return;
  let src: CanvasImageSource | null = null; let iw = 0, ih = 0;
  if (c.kind === "video") {
    const m = rc.media.get(c.media ?? "");
    src = rc.frame(c, sourceTime(c, local, m?.duration ?? 0)); iw = m?.width ?? 0; ih = m?.height ?? 0;
  } else if (c.kind === "text" && c.text) {
    const cv = renderText(c.text, W, H, g.anim.type < 1 ? g.anim.type : c.text.typewriter ? Math.min(1, local / Math.max(0.3, c.dur * 0.6)) : 1);
    const full = renderText(c.text, W, H); src = cv; iw = full.width; ih = full.height;
  } else {
    const s = sourceSize(c, rc, W, H); src = s.img; iw = s.iw; ih = s.ih;
  }
  if (c.kind !== "color" && (!src || !iw || !ih)) return;
  const sx = c.crop.l * iw, sy = c.crop.t * ih, sw = iw * (1 - c.crop.l - c.crop.r), sh = ih * (1 - c.crop.t - c.crop.b);
  const fxOn = c.fx.some((e) => e.on && e.type !== "shake" && e.type !== "handheld" && e.type !== "earthquake" && e.type !== "kenburns" && e.type !== "impact");
  const needLayer = fxOn || c.masks.some((m) => m.on) || c.chroma.on || g.anim.reveal < 1;
  const blend = c.blend || "source-over";

  target.save();
  target.globalAlpha = g.opacity; target.globalCompositeOperation = blend as GlobalCompositeOperation;
  if (g.anim.blur > 0.3) target.filter = `blur(${g.anim.blur * k}px)`;
  target.translate(g.cx, g.cy); target.rotate(g.rot * Math.PI / 180); target.scale(c.flipH ? -1 : 1, c.flipV ? -1 : 1);
  if (!needLayer) {
    if (c.kind === "color") { target.fillStyle = c.color ?? "#000"; target.fillRect(-g.w / 2, -g.h / 2, g.w, g.h); }
    else target.drawImage(src!, sx, sy, sw, sh, -g.w / 2, -g.h / 2, g.w, g.h);
  } else {
    const cap = Math.max(W, H) * 2;
    const lw = Math.min(cap, Math.abs(g.w)), lh = Math.min(cap, Math.abs(g.h));
    const L = pool.get(lw, lh); const lx = ctx2d(L);
    if (c.kind === "color") { lx.fillStyle = c.color ?? "#000"; lx.fillRect(0, 0, L.width, L.height); } else lx.drawImage(src!, sx, sy, sw, sh, 0, 0, L.width, L.height);
    if (c.chroma.on) { const d = lx.getImageData(0, 0, L.width, L.height); chromaKey(d, c.chroma.color, c.chroma.sim, c.chroma.smooth, c.chroma.spill); lx.putImageData(d, 0, 0); }
    if (fxOn) applyEffects(L, c.fx, t, pool, (i, key, v) => fxParam(c, i, key, v, local, k));
    const mk = maskCanvas(c.masks, L.width, L.height, pool);
    if (mk) { lx.globalCompositeOperation = "destination-in"; lx.drawImage(mk, 0, 0); lx.globalCompositeOperation = "source-over"; pool.put(mk); }
    if (g.anim.reveal < 1) lx.clearRect(L.width * g.anim.reveal, 0, L.width, L.height);
    target.drawImage(L, -g.w / 2, -g.h / 2, g.w, g.h);
    pool.put(L);
  }
  target.restore();
}

function fxParam(c: Clip, i: number, key: string, v: number, local: number, k: number) {
  const e = c.fx[i];
  const kfs = c.kf[`fx.${e.id}.p.${key}`];
  let val = v;
  if (kfs?.length) val = prop(c, `fx.${e.id}.p.${key}`, local);
  return PX_PARAMS.has(`${e.type}.${key}`) ? val * k : val;
}

export function activeTransition(seq: Sequence, track: string, t: number) {
  for (const tr of seq.transitions) {
    if (tr.track !== track) continue;
    const p = transPair(seq, tr);
    if (p && Math.abs(t - p.at) < tr.dur / 2) return { ...p, tr };
  }
  return null;
}

export function clipAt(seq: Sequence, track: string, t: number): Clip | undefined {
  return seq.clips.find((c) => c.track === track && t >= c.start - 1e-6 && t < clipEnd(c) - 1e-6);
}

/** Desenha o quadro inteiro. */
export function renderFrame(ctx: Canvas2D, W: number, H: number, t: number, rc: RenderCtx) {
  const { seq, pool } = rc;
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over"; ctx.filter = "none";
  if (seq.transparent) ctx.clearRect(0, 0, W, H);
  else { ctx.fillStyle = seq.bg; ctx.fillRect(0, 0, W, H); }
  const visual = seq.tracks.filter((tr) => tr.kind === "visual");
  for (let ti = visual.length - 1; ti >= 0; ti--) {
    const tr = visual[ti]; if (tr.hidden) continue;
    const tp = activeTransition(seq, tr.id, t);
    if (tp) {
      const { a: A, b: B, tr: trans, at } = tp;
      if (!rc.skip?.has(A.id) && !rc.skip?.has(B.id)) {
        const ca = pool.get(W, H), cb = pool.get(W, H);
        drawClip(ctx2d(ca), A, t - A.start, t, rc, W, H);
        drawClip(ctx2d(cb), B, t - B.start, t, rc, W, H);
        const p = (t - (at - trans.dur / 2)) / trans.dur;
        ctx.save(); drawTransition(ctx, trans.type, ca, cb, Math.max(0, Math.min(1, p)), W, H, pool); ctx.restore();
        pool.put(ca, cb);
        continue;
      }
    }
    const c = clipAt(seq, tr.id, t);
    if (c && !rc.skip?.has(c.id)) drawClip(ctx, c, t - c.start, t, rc, W, H);
  }
  ctx.restore();
}

/** Instantes de mídia que cada clipe de vídeo precisa num quadro (usado pela exportação). */
export function videoNeeds(seq: Sequence, t: number, media: Map<string, MediaItem>): { clip: Clip; src: number }[] {
  const out: { clip: Clip; src: number }[] = [];
  for (const tr of seq.tracks) {
    if (tr.kind !== "visual" || tr.hidden) continue;
    const tp = activeTransition(seq, tr.id, t);
    const list: Clip[] = tp ? [tp.a, tp.b] : [];
    if (!list.length) { const c = clipAt(seq, tr.id, t); if (c) list.push(c); }
    for (const c of list) if (c.kind === "video") out.push({ clip: c, src: sourceTime(c, t - c.start, media.get(c.media ?? "")?.duration ?? 0) });
  }
  return out;
}

export { NO_ANIM };
