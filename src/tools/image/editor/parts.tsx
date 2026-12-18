"use client";
/** Painéis do editor de imagens: propriedades da camada, estilo de camada, filtros, barra de menus e réguas. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as RPE, type ReactNode } from "react";
import {
  AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignStartHorizontal, AlignStartVertical,
  Copy, FlipHorizontal2, FlipVertical2, Layers, Trash2, Ungroup, Wand2,
} from "lucide-react";
import { Section } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Checkbox, Field, NumberInput, Range, Segmented, Select } from "@/components/ui/Fields";
import { ADJ, BLENDS, DEFAULT_ADJ, DEFAULT_FX, FONTS, KIND_LABEL, norm, type Blend, type Fx, type Layer } from "@/lib/image/editor/model";
import type { FilterDef } from "@/lib/image/editor/pixels";

export const RULER = 22; // espessura das réguas (px de tela)
export type AlignHow = "left" | "hcenter" | "right" | "top" | "vcenter" | "bottom";

export function MenuItem({ icon, label, keys, onClick, danger, disabled }: { icon?: ReactNode; label: string; keys?: string; onClick: () => void; danger?: boolean; disabled?: boolean }) {
  return (
    <button type="button" role="menuitem" onClick={onClick} disabled={disabled}
      className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-surface-2 disabled:opacity-40 ${danger ? "text-danger" : ""}`}>
      <span className="w-4 text-muted">{icon}</span><span className="flex-1">{label}</span>{keys && <span className="pl-4 text-xs text-muted">{keys}</span>}
    </button>
  );
}

export function AlignButtons({ align }: { align: (how: AlignHow) => void }) {
  const items = [
    { how: "left", label: "Alinhar à esquerda", icon: <AlignStartVertical size={16} /> },
    { how: "hcenter", label: "Centralizar na horizontal", icon: <AlignCenterVertical size={16} /> },
    { how: "right", label: "Alinhar à direita", icon: <AlignEndVertical size={16} /> },
    { how: "top", label: "Alinhar ao topo", icon: <AlignStartHorizontal size={16} /> },
    { how: "vcenter", label: "Centralizar na vertical", icon: <AlignCenterHorizontal size={16} /> },
    { how: "bottom", label: "Alinhar à base", icon: <AlignEndHorizontal size={16} /> },
  ] as const;
  return (
    <div className="grid grid-cols-6 gap-1">
      {items.map((it) => (
        <Button key={it.how} variant="secondary" size="sm" onClick={() => align(it.how)} title={it.label} aria-label={it.label}>{it.icon}</Button>
      ))}
    </div>
  );
}

// ── Barra de menus (estilo Photoshop) ────────────────────────────────────────
export type MenuEntry = { label: string; keys?: string; onClick: () => void; disabled?: boolean } | "sep";
export function MenuBar({ menus }: { menus: { label: string; items: MenuEntry[] }[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(null); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(null); };
    window.addEventListener("pointerdown", close); window.addEventListener("keydown", esc);
    return () => { window.removeEventListener("pointerdown", close); window.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div ref={ref} className="flex flex-wrap items-center gap-0.5 rounded-card border border-border bg-surface px-1.5 py-1 text-sm" role="menubar" data-testid="editor-menubar">
      {menus.map((m) => (
        <div key={m.label} className="relative">
          <button type="button" role="menuitem" aria-haspopup="menu" aria-expanded={open === m.label}
            onClick={() => setOpen((o) => (o === m.label ? null : m.label))} onPointerEnter={() => open && setOpen(m.label)}
            className={`rounded-md px-2.5 py-1 ${open === m.label ? "bg-surface-2 text-text" : "text-muted hover:bg-surface-2 hover:text-text"}`}>{m.label}</button>
          {open === m.label && (
            <div role="menu" aria-label={m.label} className="absolute left-0 top-full z-50 mt-1 max-h-[70vh] w-80 overflow-y-auto rounded-xl border border-border bg-surface p-1 shadow-xl">
              {m.items.map((it, i) => it === "sep" ? <div key={i} className="my-1 h-px bg-border" /> : (
                <MenuItem key={i} label={it.label} keys={it.keys} disabled={it.disabled} onClick={() => { setOpen(null); it.onClick(); }} />
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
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

export interface PropsActions {
  duplicate: () => void; remove: () => void; align: (how: AlignHow) => void;
  maskAction: (how: "invert" | "clear" | "bake") => void;
  bg: { busy: boolean; run: () => void };
  rasterize: () => void; ungroup: () => void; flip: (horizontal: boolean) => void;
}
export function Props({ l, patch, textRef, canClip, act }: {
  l: Layer; patch: (p: Partial<Layer>, key?: string) => void; textRef: React.RefObject<HTMLTextAreaElement | null>; canClip: boolean; act: PropsActions;
}) {
  const num = (v: number) => Math.round(v * 10) / 10;
  const isLine = l.kind === "line" || l.kind === "arrow" || l.kind === "brush";
  const group = l.kind === "group";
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
          <Field label="X" info={"Posição horizontal da camada, em pixels, a partir da borda esquerda da imagem."} htmlFor="pp-x"><NumberInput id="pp-x" value={num(l.x)} onChange={(x) => patch({ x }, "x")} /></Field>
          <Field label="Y" info={"Posição vertical da camada, em pixels, a partir do topo da imagem."} htmlFor="pp-y"><NumberInput id="pp-y" value={num(l.y)} onChange={(y) => patch({ y }, "y")} /></Field>
          {l.kind !== "text" && <Field label="Largura" htmlFor="pp-w"><NumberInput id="pp-w" value={num(l.w)} min={1} onChange={(w) => w >= 1 && patch({ w }, "w")} /></Field>}
          {l.kind !== "text" && <Field label="Altura" htmlFor="pp-h"><NumberInput id="pp-h" value={num(l.h)} min={isLine ? 0 : 1} onChange={(h) => h >= (isLine ? 0 : 1) && patch({ h }, "h")} /></Field>}
          {!group && <Field label="Rotação (°)" htmlFor="pp-r"><NumberInput id="pp-r" value={l.rotation} min={-180} max={180} onChange={(rotation) => patch({ rotation: norm(rotation) }, "rot")} /></Field>}
          <Field label="Opacidade" htmlFor="pp-o"><Range id="pp-o" value={l.opacity} min={0} max={100} format={(v) => `${v}%`} onChange={(opacity) => patch({ opacity }, "op")} /></Field>
        </div>
        <Field label="Modo de mesclagem" info={"Como a camada se combina com as de baixo. Multiplicação escurece, Tela clareia, Sobrepor aumenta o contraste; Normal só cobre."} htmlFor="pp-blend">
          <Select<Blend> id="pp-blend" value={l.blend ?? "source-over"} onChange={(blend) => patch({ blend })} options={BLENDS} />
        </Field>

        {!group && l.kind !== "image" && (
          <div className="space-y-2.5 border-t border-border pt-4">
            {!isLine && (
              <ColorRow id="pp-fill" label="Preenchimento" on={l.fillOn} color={l.fill} onToggle={(fillOn) => patch({ fillOn })} onColor={(fill) => patch({ fill, fillOn: true }, "fill")} />
            )}
            <ColorRow id="pp-stroke" label={l.kind === "brush" ? "Cor do traço" : isLine ? "Cor da linha" : l.kind === "text" ? "Contorno" : "Borda"} on={isLine ? true : l.strokeOn} color={l.stroke}
              onToggle={(strokeOn) => !isLine && patch({ strokeOn })} onColor={(stroke) => patch(isLine ? { stroke } : { stroke, strokeOn: true }, "stroke")}>
              <div className="w-24"><NumberInput id="pp-sw" value={l.strokeW} min={0} max={500} suffix="px" onChange={(strokeW) => strokeW >= 0 && patch({ strokeW }, "sw")} /></div>
            </ColorRow>
            {l.kind === "rect" && <Field label="Cantos arredondados" htmlFor="pp-rad"><Range id="pp-rad" value={l.radius} min={0} max={Math.round(Math.min(l.w, l.h) / 2)} format={(v) => `${v}px`} onChange={(radius) => patch({ radius } as Partial<Layer>, "rad")} /></Field>}
          </div>
        )}
        {l.kind === "image" && (
          <div className="space-y-2.5 border-t border-border pt-4">
            <ColorRow id="pp-stroke" label="Borda" on={l.strokeOn} color={l.stroke} onToggle={(strokeOn) => patch({ strokeOn })} onColor={(stroke) => patch({ stroke, strokeOn: true }, "stroke")}>
              <div className="w-24"><NumberInput id="pp-sw" value={l.strokeW} min={0} max={500} suffix="px" onChange={(strokeW) => strokeW >= 0 && patch({ strokeW }, "sw")} /></div>
            </ColorRow>
          </div>
        )}

        <FxPanel fx={l.fx ?? null} onChange={(fx, key) => patch({ fx }, key)} />

        {l.kind === "image" && (
          <div className="space-y-2 border-t border-border pt-4" data-testid="editor-bgremove">
            <p className="text-sm font-medium">Remover fundo (IA no seu navegador)</p>
            <Button variant="secondary" size="sm" className="w-full" onClick={act.bg.run} disabled={act.bg.busy}><Wand2 size={15} /> {act.bg.busy ? "Processando…" : "Remover fundo"}</Button>
            <p className="text-xs text-muted">A imagem não sai do seu computador. O modelo (cerca de 7 MB) é baixado uma vez e fica guardado no navegador. Depois, ajuste as bordas com a borracha (E).</p>
          </div>
        )}

        {l.mask && (
          <div className="space-y-2 border-t border-border pt-4" data-testid="editor-mask">
            <p className="text-sm font-medium">Máscara da camada</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" onClick={() => act.maskAction("invert")}>Inverter</Button>
              {l.kind === "image" && <Button variant="secondary" size="sm" onClick={() => act.maskAction("bake")} title="Aplica a máscara de vez na imagem">Aplicar</Button>}
              <Button variant="ghost" size="sm" onClick={() => act.maskAction("clear")}>Remover máscara</Button>
            </div>
          </div>
        )}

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

        <div className="border-t border-border pt-4"><AlignButtons align={act.align} /><p className="mt-1 text-xs text-muted">Alinhar ao documento</p></div>

        <div className="space-y-2 border-t border-border pt-4">
          <Checkbox checked={l.clip} onChange={(clip) => patch({ clip })} disabled={!canClip}
            label={<span>Máscara de recorte <span className="text-muted">(aparece só dentro da camada de baixo)</span></span>} />
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={() => act.flip(true)} title="Espelhar camada" aria-label="Espelhar camada"><FlipHorizontal2 size={15} /></Button>
            <Button variant="secondary" size="sm" onClick={() => act.flip(false)} title="Inverter camada" aria-label="Inverter camada"><FlipVertical2 size={15} /></Button>
            <Button variant="secondary" size="sm" onClick={act.duplicate} title="Duplicar (Ctrl+J)"><Copy size={15} /> Duplicar</Button>
            {group && <Button variant="secondary" size="sm" onClick={act.ungroup} title="Desagrupar (Ctrl+Shift+G)"><Ungroup size={15} /> Desagrupar</Button>}
            {l.kind !== "image" && <Button variant="secondary" size="sm" onClick={act.rasterize} title="Converte em imagem para usar filtros e retoque"><Layers size={15} /> {group ? "Mesclar grupo" : "Rasterizar"}</Button>}
            <Button variant="danger" size="sm" onClick={act.remove} title="Excluir (Delete)"><Trash2 size={15} /> Excluir</Button>
          </div>
        </div>
      </div>
    </Section>
  );
}

// ── Estilo de camada ─────────────────────────────────────────────────────────
function FxColor({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="flex items-center gap-2 text-xs text-muted" htmlFor={id}>
      {label}<input id={id} type="color" value={value} onChange={(e) => onChange(e.target.value)} className="h-7 w-10 rounded border border-border" />
    </label>
  );
}
function FxRange({ id, label, value, min, max, unit, onChange }: { id: string; label: string; value: number; min: number; max: number; unit?: string; onChange: (v: number) => void }) {
  return <Field label={label} htmlFor={id}><Range id={id} value={value} min={min} max={max} format={(v) => `${v}${unit ?? ""}`} onChange={onChange} /></Field>;
}
export function FxPanel({ fx, onChange }: { fx: Fx | null; onChange: (fx: Fx, key?: string) => void }) {
  const f = fx ?? DEFAULT_FX;
  const set = <K extends keyof Fx>(k: K, v: Partial<Fx[K]>, key?: string) => onChange({ ...f, [k]: { ...f[k], ...v } }, key ? `fx-${k}-${key}` : undefined);
  const active = [f.shadow.on, f.inner.on, f.glow.on, f.stroke.on, f.overlay.on].filter(Boolean).length;
  return (
    <details className="group border-t border-border pt-4" data-testid="editor-fx">
      <summary className="cursor-pointer select-none text-sm font-medium">Estilo de camada (efeitos){active ? <span className="ml-2 rounded bg-brand/15 px-1.5 text-xs text-brand">{active}</span> : null}</summary>
      <div className="mt-3 space-y-4">
        <div className="space-y-2">
          <Checkbox checked={f.shadow.on} onChange={(on) => set("shadow", { on })} label="Sombra projetada" />
          {f.shadow.on && (
            <div className="space-y-2 pl-6">
              <FxColor id="fx-sh-c" label="Cor" value={f.shadow.color} onChange={(color) => set("shadow", { color }, "c")} />
              <FxRange id="fx-sh-o" label="Opacidade" value={f.shadow.opacity} min={0} max={100} unit="%" onChange={(opacity) => set("shadow", { opacity }, "o")} />
              <FxRange id="fx-sh-a" label="Ângulo" value={f.shadow.angle} min={-180} max={180} unit="°" onChange={(angle) => set("shadow", { angle }, "a")} />
              <FxRange id="fx-sh-d" label="Distância" value={f.shadow.distance} min={0} max={200} unit="px" onChange={(distance) => set("shadow", { distance }, "d")} />
              <FxRange id="fx-sh-s" label="Tamanho (desfoque)" value={f.shadow.size} min={0} max={150} unit="px" onChange={(size) => set("shadow", { size }, "s")} />
            </div>
          )}
        </div>
        <div className="space-y-2">
          <Checkbox checked={f.inner.on} onChange={(on) => set("inner", { on })} label="Sombra interna" />
          {f.inner.on && (
            <div className="space-y-2 pl-6">
              <FxColor id="fx-in-c" label="Cor" value={f.inner.color} onChange={(color) => set("inner", { color }, "c")} />
              <FxRange id="fx-in-o" label="Opacidade" value={f.inner.opacity} min={0} max={100} unit="%" onChange={(opacity) => set("inner", { opacity }, "o")} />
              <FxRange id="fx-in-a" label="Ângulo" value={f.inner.angle} min={-180} max={180} unit="°" onChange={(angle) => set("inner", { angle }, "a")} />
              <FxRange id="fx-in-d" label="Distância" value={f.inner.distance} min={0} max={100} unit="px" onChange={(distance) => set("inner", { distance }, "d")} />
              <FxRange id="fx-in-s" label="Tamanho" value={f.inner.size} min={0} max={100} unit="px" onChange={(size) => set("inner", { size }, "s")} />
            </div>
          )}
        </div>
        <div className="space-y-2">
          <Checkbox checked={f.glow.on} onChange={(on) => set("glow", { on })} label="Brilho externo" />
          {f.glow.on && (
            <div className="space-y-2 pl-6">
              <FxColor id="fx-gl-c" label="Cor" value={f.glow.color} onChange={(color) => set("glow", { color }, "c")} />
              <FxRange id="fx-gl-o" label="Opacidade" value={f.glow.opacity} min={0} max={100} unit="%" onChange={(opacity) => set("glow", { opacity }, "o")} />
              <FxRange id="fx-gl-s" label="Tamanho" value={f.glow.size} min={1} max={150} unit="px" onChange={(size) => set("glow", { size }, "s")} />
            </div>
          )}
        </div>
        <div className="space-y-2">
          <Checkbox checked={f.stroke.on} onChange={(on) => set("stroke", { on })} label="Traçado (contorno)" />
          {f.stroke.on && (
            <div className="space-y-2 pl-6">
              <FxColor id="fx-st-c" label="Cor" value={f.stroke.color} onChange={(color) => set("stroke", { color }, "c")} />
              <FxRange id="fx-st-s" label="Tamanho" value={f.stroke.size} min={1} max={100} unit="px" onChange={(size) => set("stroke", { size }, "s")} />
              <FxRange id="fx-st-o" label="Opacidade" value={f.stroke.opacity} min={0} max={100} unit="%" onChange={(opacity) => set("stroke", { opacity }, "o")} />
            </div>
          )}
        </div>
        <div className="space-y-2">
          <Checkbox checked={f.overlay.on} onChange={(on) => set("overlay", { on })} label="Sobreposição de cor/degradê" />
          {f.overlay.on && (
            <div className="space-y-2 pl-6">
              <Segmented value={f.overlay.type} onChange={(type) => set("overlay", { type })} ariaLabel="Tipo de sobreposição" options={[{ value: "color", label: "Cor" }, { value: "gradient", label: "Degradê" }]} />
              <div className="flex gap-4">
                <FxColor id="fx-ov-c" label={f.overlay.type === "gradient" ? "De" : "Cor"} value={f.overlay.color} onChange={(color) => set("overlay", { color }, "c")} />
                {f.overlay.type === "gradient" && <FxColor id="fx-ov-c2" label="Para" value={f.overlay.color2} onChange={(color2) => set("overlay", { color2 }, "c2")} />}
              </div>
              {f.overlay.type === "gradient" && <FxRange id="fx-ov-a" label="Ângulo" value={f.overlay.angle} min={-180} max={180} unit="°" onChange={(angle) => set("overlay", { angle }, "a")} />}
              <FxRange id="fx-ov-o" label="Opacidade" value={f.overlay.opacity} min={0} max={100} unit="%" onChange={(opacity) => set("overlay", { opacity }, "o")} />
            </div>
          )}
        </div>
        {active > 0 && <Button variant="ghost" size="sm" onClick={() => onChange(DEFAULT_FX)}>Limpar efeitos</Button>}
      </div>
    </details>
  );
}

// ── Filtro (com pré-visualização) ────────────────────────────────────────────
export function FilterPanel({ def, params, setParam, preview, setPreview, onApply, onCancel, target, hasSel }: {
  def: FilterDef; params: Record<string, number>; setParam: (k: string, v: number) => void; preview: boolean; setPreview: (v: boolean) => void;
  onApply: () => void; onCancel: () => void; target: string; hasSel: boolean;
}) {
  return (
    <Section title={`Filtro · ${def.label}`}>
      <div className="space-y-3" data-testid="editor-filter">
        <p className="text-xs text-muted">Camada: {target}{hasSel ? " · só dentro da seleção" : ""}</p>
        {def.params.map((p) => (
          <Field key={p.key} label={p.label} htmlFor={`flt-${p.key}`}>
            <Range id={`flt-${p.key}`} value={params[p.key]} min={p.min} max={p.max} format={(v) => `${v}${p.unit ?? ""}`} onChange={(v) => setParam(p.key, v)} />
          </Field>
        ))}
        {def.params.length === 0 && <p className="text-sm text-muted">Este filtro não tem ajustes.</p>}
        <Checkbox checked={preview} onChange={setPreview} label="Visualizar" />
        <div className="flex gap-2">
          <Button size="sm" onClick={onApply}>Aplicar filtro</Button>
          <Button variant="secondary" size="sm" onClick={onCancel}>Cancelar</Button>
        </div>
      </div>
    </Section>
  );
}

// ── Réguas ───────────────────────────────────────────────────────────────────
export function RulerBar({ axis, zoom, paperRef, stageRef, cursor, deps, onDown }: {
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
