/**
 * Operações sobre a lista de camadas que levam os grupos em conta:
 * agrupar/desagrupar, mover, clonar, excluir, transformar grupos, rasterizar e mesclar.
 */
import {
  ancestors, bounds, center, descendants, fitText, fixGroups, kidsOf, newGroup, newImage, norm, renderLayers, rotatePt,
  type Doc, type ImageLayer, type Layer, type TextLayer, uid,
} from "./model";

const byId = (layers: Layer[]) => new Map(layers.map((l) => [l.id, l]));

/** Tira da lista os ids cujo grupo-pai (ou avô) também está na lista. */
export function topmost(layers: Layer[], ids: string[]): string[] {
  const set = new Set(ids), m = byId(layers);
  return ids.filter((id) => { const l = m.get(id); return l && !ancestors(layers, l).some((g) => set.has(g.id)); });
}
/** Ids e todos os seus descendentes. */
export function withDescendants(layers: Layer[], ids: string[]): Set<string> {
  const out = new Set(ids);
  for (const id of ids) for (const d of descendants(layers, id)) out.add(d.id);
  return out;
}

/** Agrupa as camadas: o grupo fica onde estava a mais alta delas. Devolve as camadas e o id do grupo. */
export function groupLayers(layers: Layer[], ids: string[], name = "Grupo"): { layers: Layer[]; id: string } | null {
  const tops = topmost(layers, ids);
  if (!tops.length) return null;
  const m = byId(layers);
  const parents = new Set(tops.map((id) => m.get(id)!.parent ?? null));
  const parent = parents.size === 1 ? [...parents][0] : null;
  const g = { ...newGroup(name), parent };
  const topIdx = Math.max(...tops.map((id) => layers.findIndex((l) => l.id === id)));
  const set = new Set(tops);
  const ls = layers.map((l) => (set.has(l.id) ? { ...l, parent: g.id } : l));
  ls.splice(topIdx + 1, 0, g);
  return { layers: fixGroups(ls), id: g.id };
}
/** Desfaz o grupo: os filhos sobem um nível e herdam a opacidade do grupo. */
export function ungroup(layers: Layer[], gid: string): { layers: Layer[]; kids: string[] } {
  const g = layers.find((l) => l.id === gid);
  if (!g || g.kind !== "group") return { layers, kids: [] };
  const kids: string[] = [];
  const ls = layers.filter((l) => l.id !== gid).map((l) => {
    if (l.parent !== gid) return l;
    kids.push(l.id);
    return { ...l, parent: g.parent ?? null, opacity: Math.round((l.opacity * g.opacity) / 100) };
  });
  // os filhos assumem a posição do grupo na pilha (ficam juntos, na mesma ordem)
  const gi = layers.findIndex((l) => l.id === gid);
  const kidObjs = ls.filter((l) => kids.includes(l.id));
  const rest = ls.filter((l) => !kids.includes(l.id));
  const before = layers.slice(0, gi).filter((l) => !kids.includes(l.id)).length;
  rest.splice(before, 0, ...kidObjs);
  return { layers: fixGroups(rest), kids };
}

/** Move as camadas (e o conteúdo dos grupos) por (dx, dy). */
export function translate(layers: Layer[], ids: string[], dx: number, dy: number): Layer[] {
  const set = withDescendants(layers, ids);
  return fixGroups(layers.map((l) => (set.has(l.id) && (l.kind !== "group" || true) ? { ...l, x: l.x + dx, y: l.y + dy } : l)));
}
/** Desloca cada camada por um valor próprio (usado ao alinhar). */
export function translateEach(layers: Layer[], moves: Map<string, { dx: number; dy: number }>): Layer[] {
  const per = new Map<string, { dx: number; dy: number }>();
  for (const [id, d] of moves) { per.set(id, d); for (const k of descendants(layers, id)) per.set(k.id, d); }
  return fixGroups(layers.map((l) => { const d = per.get(l.id); return d ? { ...l, x: l.x + d.dx, y: l.y + d.dy } : l; }));
}

/** Exclui as camadas (grupos levam junto o conteúdo). */
export function removeLayers(layers: Layer[], ids: string[]): Layer[] {
  const set = withDescendants(layers, ids);
  return fixGroups(layers.filter((l) => !set.has(l.id)));
}

/**
 * Copia as camadas (com o conteúdo dos grupos), com ids novos e deslocadas por offset.
 * Devolve as cópias na ordem da pilha e os ids das cópias "de cima" (para selecionar).
 */
export function cloneLayers(layers: Layer[], ids: string[], offset: number, rename: boolean): { copies: Layer[]; tops: string[] } {
  const tops = topmost(layers, ids);
  const set = withDescendants(layers, tops);
  const map = new Map<string, string>();
  for (const id of set) map.set(id, uid());
  const copies = layers.filter((l) => set.has(l.id)).map((l) => ({
    ...l, id: map.get(l.id)!, parent: l.parent && map.has(l.parent) ? map.get(l.parent)! : l.parent ?? null,
    name: rename && tops.includes(l.id) ? `${l.name} (cópia)` : l.name, x: l.x + offset, y: l.y + offset,
  }) as Layer);
  return { copies, tops: tops.map((id) => map.get(id)!) };
}
/** Insere cópias logo acima da camada mais alta entre as originais. */
export function insertAbove(layers: Layer[], refIds: string[], items: Layer[]): Layer[] {
  const idx = Math.max(-1, ...refIds.map((id) => layers.findIndex((l) => l.id === id)), ...withDescendantsIdx(layers, refIds));
  const ls = [...layers];
  ls.splice(idx + 1, 0, ...items);
  return fixGroups(ls);
}
function withDescendantsIdx(layers: Layer[], ids: string[]) {
  const set = withDescendants(layers, ids);
  return layers.map((l, i) => (set.has(l.id) ? i : -1)).filter((i) => i >= 0);
}

/** Muda a caixa de um grupo: escala e reposiciona todos os descendentes. g0 e kids0 são o estado no início do arraste. */
export function resizeGroup(layers: Layer[], g0: Layer, kids0: Layer[], box: { x: number; y: number; w: number; h: number }): Layer[] {
  const sx = box.w / Math.max(1e-6, g0.w), sy = box.h / Math.max(1e-6, g0.h), s = Math.sqrt(Math.abs(sx * sy));
  const k0 = new Map(kids0.map((k) => [k.id, k]));
  return fixGroups(layers.map((l) => {
    const o = k0.get(l.id);
    if (!o || o.kind === "group") return l;
    const c = center(o);
    const nc = { x: box.x + (c.x - g0.x) * sx, y: box.y + (c.y - g0.y) * sy };
    // caixa no referencial da camada: escala aproximada quando a camada está girada
    const a = (o.rotation * Math.PI) / 180, ca = Math.abs(Math.cos(a)), sa = Math.abs(Math.sin(a));
    const kw = ca * sx + sa * sy, kh = sa * sx + ca * sy;
    let n: Layer = { ...o, w: o.w * kw, h: o.h * kh, x: nc.x - (o.w * kw) / 2, y: nc.y - (o.h * kh) / 2 };
    if (n.kind === "text") {
      const t = fitText({ ...(n as TextLayer), size: Math.max(4, Math.round((o as TextLayer).size * s)) }, true);
      n = { ...t, x: nc.x - t.w / 2, y: nc.y - t.h / 2 };
    } else if (n.kind === "rect") n = { ...n, radius: n.radius * s };
    return n;
  }));
}
/** Gira o grupo em torno do centro: deg é o giro total desde o início do arraste. */
export function rotateGroup(layers: Layer[], g0: Layer, kids0: Layer[], deg: number): Layer[] {
  const gc = center(g0);
  const k0 = new Map(kids0.map((k) => [k.id, k]));
  return fixGroups(layers.map((l) => {
    const o = k0.get(l.id);
    if (!o || o.kind === "group") return l;
    const c = center(o);
    const r = rotatePt({ x: c.x - gc.x, y: c.y - gc.y }, deg);
    return { ...o, x: gc.x + r.x - o.w / 2, y: gc.y + r.y - o.h / 2, rotation: norm(o.rotation + deg) };
  }));
}
/** Espelha o conteúdo do grupo dentro da caixa dele. */
export function flipGroup(layers: Layer[], gid: string, horizontal: boolean): Layer[] {
  const g = layers.find((l) => l.id === gid);
  if (!g) return layers;
  const set = withDescendants(layers, [gid]);
  return fixGroups(layers.map((l) => {
    if (!set.has(l.id) || l.kind === "group") return l;
    const c = center(l);
    return horizontal
      ? { ...l, x: g.x + g.x + g.w - c.x - l.w / 2, flipX: !l.flipX, rotation: norm(-l.rotation) }
      : { ...l, y: g.y + g.y + g.h - c.y - l.h / 2, flipY: !l.flipY, rotation: norm(-l.rotation) };
  }));
}

/** Corta uma tela do tamanho do documento na área com pixels. */
function trim(c: HTMLCanvasElement): { canvas: HTMLCanvasElement; x: number; y: number } | null {
  const x = c.getContext("2d")!, d = x.getImageData(0, 0, c.width, c.height).data;
  let x1 = c.width, y1 = c.height, x2 = -1, y2 = -1;
  for (let y = 0; y < c.height; y++) for (let i = y * c.width * 4 + 3, xx = 0; xx < c.width; xx++, i += 4) {
    if (d[i]) { if (xx < x1) x1 = xx; if (xx > x2) x2 = xx; if (y < y1) y1 = y; if (y > y2) y2 = y; }
  }
  if (x2 < 0) return null;
  const o = document.createElement("canvas");
  o.width = x2 - x1 + 1; o.height = y2 - y1 + 1;
  o.getContext("2d")!.drawImage(c, -x1, -y1);
  return { canvas: o, x: x1, y: y1 };
}

/** Converte a camada (forma, texto, pincel ou grupo) em imagem, com máscara e efeitos aplicados. */
export function rasterize(doc: Doc, id: string): Doc | null {
  const l = doc.layers.find((x) => x.id === id);
  if (!l) return null;
  const set = withDescendants(doc.layers, [id]);
  const sub = doc.layers.filter((x) => set.has(x.id)).map((x) => (x.id === id ? { ...x, parent: null, opacity: 100, blend: "source-over" as const, visible: true, clip: false } : x));
  const t = trim(renderLayers(doc, sub));
  const keep = { opacity: l.opacity, blend: l.blend, clip: l.clip, parent: l.parent ?? null, locked: l.locked, visible: l.visible };
  const img: ImageLayer = t
    ? { ...newImage(t.canvas, l.name, t.x, t.y, t.canvas.width, t.canvas.height), ...keep }
    : { ...newImage(emptyCanvas(), l.name, 0, 0, 1, 1), ...keep };
  const idx = doc.layers.findIndex((x) => x.id === id);
  const ls = doc.layers.filter((x) => !set.has(x.id) || x.id === id).map((x) => (x.id === id ? { ...img, id } : x));
  void idx;
  return { ...doc, layers: fixGroups(ls) };
}
const emptyCanvas = () => { const c = document.createElement("canvas"); c.width = 1; c.height = 1; return c; };

/** Mescla camadas numa imagem só (com grupos, modos e efeitos). A nova camada fica no lugar da mais alta. */
export function mergeLayers(doc: Doc, ids: string[], name = "Mesclada"): { doc: Doc; id: string } | null {
  const tops = topmost(doc.layers, ids).filter((id) => doc.layers.find((l) => l.id === id)?.visible);
  if (!tops.length) return null;
  const set = withDescendants(doc.layers, tops);
  // mantém a ordem real: monta uma pilha só com as camadas escolhidas, cada uma no nível do documento
  const order = paintNodes(doc.layers).filter((l) => tops.includes(l.id));
  const sub: Layer[] = [];
  for (const t of order) {
    sub.push({ ...t, parent: null, clip: false });
    for (const d of doc.layers) if (d.id !== t.id && set.has(d.id) && withDescendants(doc.layers, [t.id]).has(d.id)) sub.push(d);
  }
  const t = trim(renderLayers(doc, sub));
  const ref = doc.layers.find((l) => l.id === tops[tops.length - 1])!;
  const topRef = order[order.length - 1] ?? ref;
  const img: ImageLayer = t ? newImage(t.canvas, name, t.x, t.y, t.canvas.width, t.canvas.height) : newImage(emptyCanvas(), name, 0, 0, 1, 1);
  const placed = { ...img, parent: topRef.parent ?? null };
  const idx = doc.layers.findIndex((l) => l.id === topRef.id);
  const ls = doc.layers.map((l, i) => (i === idx ? placed : l)).filter((l) => l === placed || !set.has(l.id));
  return { doc: { ...doc, layers: fixGroups(ls) }, id: placed.id };
}
/** Todas as camadas (inclusive grupos) na ordem de desenho, cada grupo antes do seu conteúdo. */
function paintNodes(layers: Layer[]): Layer[] {
  const out: Layer[] = [];
  const walk = (p: string | null) => { for (const l of kidsOf(layers, p)) { out.push(l); if (l.kind === "group") walk(l.id); } };
  walk(null);
  return out;
}
/** A irmã logo abaixo (para "Mesclar para baixo"). */
export function siblingBelow(layers: Layer[], id: string): Layer | null {
  const l = layers.find((x) => x.id === id);
  if (!l) return null;
  const sibs = kidsOf(layers, l.parent ?? null);
  const i = sibs.findIndex((x) => x.id === id);
  return i > 0 ? sibs[i - 1] : null;
}
/** Achata tudo numa camada só (sem perder a transparência do documento). */
export function flatten(doc: Doc): Doc {
  const c = renderLayers(doc, doc.layers);
  const img = newImage(c, "Fundo", 0, 0, doc.w, doc.h);
  return { ...doc, layers: [img] };
}
export { bounds };
