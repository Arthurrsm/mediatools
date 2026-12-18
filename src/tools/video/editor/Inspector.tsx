"use client";
/** Painel de propriedades do clipe, da transição ou da linha do tempo. */
import { useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, Diamond, Trash2, ArrowUp, ArrowDown, Plus, Wand2, Snowflake, Unlink, Scissors } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Checkbox, Select } from "@/components/ui/Fields";
import {
  ASPECTS, BLENDS, FONTS, KIND_LABEL, evalKf, getPath, setKeyframe, setPath, uid, hasSource,
  type Clip, type Ease, type MaskShape, type MediaItem, type Sequence, type TextStyle, type ShapeStyle, type Transition,
} from "@/lib/video/editor/model";
import { ANIM_IN, ANIM_LOOP, FX, FX_BY_TYPE, FX_CATS, LOOKS, TRANSITIONS } from "@/lib/video/editor/effects";
import { AFX, VOICE_PRESETS } from "@/lib/video/editor/audio";

/** Impede letras e sinais que o campo numérico do navegador aceitaria (ex.: "e" de notação científica). */
const blockKeys = (chars: string) => (e: React.KeyboardEvent<HTMLInputElement>) => { if (chars.includes(e.key)) e.preventDefault(); };

type Upd = (fn: (c: Clip) => Clip, key?: string) => void;
const EASES: { value: Ease; label: string }[] = [
  { value: "linear", label: "Linear" }, { value: "inout", label: "Suave (entrada e saída)" }, { value: "in", label: "Acelerando" }, { value: "out", label: "Desacelerando" },
  { value: "back", label: "Com recuo" }, { value: "elastic", label: "Elástico" }, { value: "hold", label: "Segurar (degrau)" },
];

export function Row({ label, children }: { label: ReactNode; children: ReactNode }) {
  return <div className="grid grid-cols-[96px_1fr] items-center gap-2 text-xs"><span className="text-muted">{label}</span><div className="min-w-0">{children}</div></div>;
}
export function Slider({ value, min, max, step = 1, onChange, fmt, id }: { value: number; min: number; max: number; step?: number; onChange: (v: number) => void; fmt?: (v: number) => string; id?: string }) {
  return (
    <div className="flex items-center gap-2">
      <input id={id} type="range" className="min-w-0 flex-1" value={value} min={min} max={max} step={step} onChange={(e) => onChange(Number(e.target.value))} />
      <input type="number" className="w-16 rounded border border-border bg-surface-2 px-1 py-0.5 text-right text-xs tabular-nums" value={Number(value.toFixed(3))} step={step} onKeyDown={blockKeys("eE+")}
        onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) onChange(v); }} aria-label="Valor" />
      {fmt && <span className="w-6 text-[10px] text-muted">{fmt(value)}</span>}
    </div>
  );
}

/** Propriedade numérica com quadros-chave. */
function KfRow({ c, path, label, min, max, step = 1, scale = 1, local, upd, onJump }: { c: Clip; path: string; label: string; min: number; max: number; step?: number; scale?: number; local: number; upd: Upd; onJump: (t: number) => void }) {
  const kfs = c.kf[path];
  const base = Number(getPath(c, path) ?? 0);
  const val = kfs?.length ? evalKf(kfs, local, base) : base;
  const at = kfs?.find((k) => Math.abs(k.t - local) < 1e-3);
  const set = (v: number) => upd((x) => {
    const real = v / scale;
    if (x.kf[path]?.length) return { ...x, kf: { ...x.kf, [path]: setKeyframe(x.kf[path], local, real) } };
    return setPath(x, path, real);
  }, `prop-${c.id}-${path}`);
  const toggle = () => upd((x) => {
    const list = x.kf[path] ?? [];
    if (at) { const n = list.filter((k) => k !== at); const kf = { ...x.kf }; if (n.length) kf[path] = n; else { delete kf[path]; return setPath({ ...x, kf }, path, at.v); } return { ...x, kf }; }
    return { ...x, kf: { ...x.kf, [path]: setKeyframe(list, local, val) } };
  });
  const prev = kfs?.filter((k) => k.t < local - 1e-3).pop(), next = kfs?.find((k) => k.t > local + 1e-3);
  return (
    <div className="grid grid-cols-[96px_1fr_auto] items-center gap-2 text-xs">
      <span className="text-muted">{label}</span>
      <Slider value={Number((val * scale).toFixed(4))} min={min} max={max} step={step} onChange={set} />
      <div className="flex items-center">
        <button type="button" className="p-0.5 text-muted disabled:opacity-30" disabled={!prev} onClick={() => prev && onJump(c.start + prev.t)} aria-label="Quadro-chave anterior"><ChevronLeft size={12} /></button>
        <button type="button" onClick={toggle} title={at ? "Remover quadro-chave" : "Adicionar quadro-chave aqui"} aria-label={`Quadro-chave de ${label}`}
          className={`p-0.5 ${at ? "text-amber-400" : kfs?.length ? "text-amber-200/70" : "text-muted"}`}><Diamond size={13} fill={at ? "currentColor" : "none"} /></button>
        <button type="button" className="p-0.5 text-muted disabled:opacity-30" disabled={!next} onClick={() => next && onJump(c.start + next.t)} aria-label="Próximo quadro-chave"><ChevronRight size={12} /></button>
      </div>
    </div>
  );
}

function Color({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return <input type="color" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className="h-7 w-12 cursor-pointer rounded border border-border bg-transparent" />;
}
function Tabs({ tabs, value, onChange }: { tabs: string[]; value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1 border-b border-border pb-2" role="tablist">
      {tabs.map((t) => <button key={t} type="button" role="tab" aria-selected={t === value} onClick={() => onChange(t)}
        className={`rounded-md px-2 py-1 text-xs ${t === value ? "bg-brand text-brand-contrast font-semibold" : "text-muted hover:bg-surface-2 hover:text-text"}`}>{t}</button>)}
    </div>
  );
}

export const TEXT_PRESETS: { id: string; label: string; s: Partial<TextStyle> }[] = [
  { id: "title", label: "Título", s: { size: 0.1, weight: 900 } },
  { id: "sub", label: "Subtítulo", s: { size: 0.055, weight: 600, shadow: true } },
  { id: "caption", label: "Legenda", s: { size: 0.05, weight: 800, stroke: 0.12, strokeColor: "#000000", shadow: false, caption: true } },
  { id: "yellow", label: "Destaque amarelo", s: { size: 0.07, weight: 900, color: "#ffd400", stroke: 0.1, strokeColor: "#000000" } },
  { id: "outline", label: "Só contorno", s: { size: 0.1, weight: 900, color: "#00000000", stroke: 0.05, strokeColor: "#ffffff", shadow: false } },
  { id: "neon", label: "Neon", s: { size: 0.09, weight: 700, color: "#7df9ff", shadow: true, shadowColor: "#00e5ff", shadowBlur: 0.6, shadowX: 0, shadowY: 0 } },
  { id: "plate", label: "Placa", s: { size: 0.055, weight: 700, plate: true, plateColor: "#111111", plateOpacity: 0.85, shadow: false } },
  { id: "plate-y", label: "Placa amarela", s: { size: 0.055, weight: 800, color: "#111111", plate: true, plateColor: "#ffd400", plateOpacity: 1, shadow: false } },
  { id: "gradient", label: "Degradê", s: { size: 0.1, weight: 900, gradient: true, color: "#ff5f6d", color2: "#ffc371" } },
  { id: "serif", label: "Elegante", s: { size: 0.08, weight: 400, font: "Georgia", italic: true, shadow: false } },
  { id: "mono", label: "Máquina de escrever", s: { size: 0.06, weight: 400, font: "Courier New", typewriter: true, shadow: false } },
  { id: "meme", label: "Meme", s: { size: 0.09, weight: 900, font: "Impact", stroke: 0.1, strokeColor: "#000000", shadow: false, text: "TEXTO DO MEME" } },
];
export const SCRIPT_PRESETS: { label: string; font: string; text: string }[] = [
  { label: "Árabe", font: "Noto Sans Arabic", text: "مرحبا بالعالم" }, { label: "Chinês", font: "Noto Sans SC", text: "你好，世界" },
  { label: "Japonês", font: "Noto Sans JP", text: "こんにちは世界" }, { label: "Coreano", font: "Noto Sans KR", text: "안녕하세요 세계" },
  { label: "Hindi", font: "Noto Sans Devanagari", text: "नमस्ते दुनिया" }, { label: "Tailandês", font: "Noto Sans Thai", text: "สวัสดีชาวโลก" },
  { label: "Hebraico", font: "Noto Sans Hebrew", text: "שלום עולם" }, { label: "Russo", font: "Arial", text: "Привет, мир" },
  { label: "Grego", font: "Arial", text: "Γειά σου Κόσμε" }, { label: "Bengali", font: "Arial", text: "হ্যালো বিশ্ব" },
  { label: "Turco", font: "Arial", text: "Merhaba Dünya" }, { label: "Emoji", font: "Inter", text: "🎬🔥✨😂" },
];

export function ClipInspector(p: {
  c: Clip; seq: Sequence; media?: MediaItem; time: number; upd: Upd; onJump: (t: number) => void;
  actions: { split: () => void; del: () => void; freeze: () => void; detach: () => void; removeBg: () => void; stabilize: () => void; enhance: () => void; bgBusy: string | null };
}) {
  const { c, upd, time } = p;
  const local = Math.max(0, Math.min(c.dur, time - c.start));
  const visual = !["audio"].includes(c.kind);
  const audio = c.kind === "audio" || (c.kind === "video" && !!p.media?.hasAudio);
  const tabs = [
    visual && c.kind !== "adjust" && "Clipe", c.kind === "text" && "Texto", c.kind === "shape" && "Forma", visual && "Efeitos",
    visual && c.kind !== "adjust" && "Máscara", visual && c.kind !== "adjust" && "Animação", hasSource(c) && "Velocidade", audio && "Áudio", (c.kind === "image" || c.kind === "video") && "IA",
  ].filter(Boolean) as string[];
  const [tab, setTab] = useState(c.kind === "text" ? "Texto" : c.kind === "shape" ? "Forma" : tabs[0]);
  const cur = tabs.includes(tab) ? tab : tabs[0];
  const kf = (path: string, label: string, min: number, max: number, step = 1, scale = 1) => <KfRow c={c} path={path} label={label} min={min} max={max} step={step} scale={scale} local={local} upd={upd} onJump={p.onJump} />;
  const set = (patch: Partial<Clip>, key?: string) => upd((x) => ({ ...x, ...patch }), key);
  const kfAt = Object.entries(c.kf).flatMap(([path, l]) => l.filter((k) => Math.abs(k.t - local) < 1e-3).map((k) => ({ path, k })));

  return (
    <div className="space-y-3" data-testid="ve-inspector">
      <div className="flex items-center gap-2">
        <input className="field flex-1 !py-1 text-sm" value={c.name} placeholder={KIND_LABEL[c.kind]} onChange={(e) => set({ name: e.target.value }, `name-${c.id}`)} aria-label="Nome do clipe" />
        <Button size="sm" variant="ghost" onClick={p.actions.split} title="Dividir no cursor (S)" aria-label="Dividir"><Scissors size={15} /></Button>
        <Button size="sm" variant="ghost" onClick={p.actions.del} title="Excluir (Delete)" aria-label="Excluir clipe"><Trash2 size={15} /></Button>
      </div>
      <p className="text-[11px] text-muted">{KIND_LABEL[c.kind]} · início {c.start.toFixed(2)} s · duração {c.dur.toFixed(2)} s{hasSource(c) ? ` · mídia ${c.in.toFixed(2)} s` : ""}</p>
      <Tabs tabs={tabs} value={cur} onChange={setTab} />

      {cur === "Clipe" && (
        <div className="space-y-2">
          {kf("x", "Posição X", -100, 200, 0.1, 100)}
          {kf("y", "Posição Y", -100, 200, 0.1, 100)}
          {kf("scale", "Escala %", 1, 500, 1, 100)}
          {kf("sx", "Largura %", 1, 400, 1, 100)}
          {kf("sy", "Altura %", 1, 400, 1, 100)}
          {kf("rot", "Rotação °", -360, 360, 1)}
          {kf("opacity", "Opacidade %", 0, 100, 1, 100)}
          {kfAt.length > 0 && (
            <Row label="Curva do ◆">
              <Select value={kfAt[0].k.ease} onChange={(v) => upd((x) => { const kf2 = { ...x.kf }; for (const { path } of kfAt) kf2[path] = kf2[path].map((k) => (Math.abs(k.t - local) < 1e-3 ? { ...k, ease: v } : k)); return { ...x, kf: kf2 }; })} options={EASES} />
            </Row>
          )}
          <Row label="Espelhar">
            <div className="flex gap-3"><Checkbox checked={c.flipH} onChange={(v) => set({ flipH: v })} label="Horizontal" /><Checkbox checked={c.flipV} onChange={(v) => set({ flipV: v })} label="Vertical" /></div>
          </Row>
          {(c.kind === "video" || c.kind === "image") && <Row label="Encaixe"><Select value={c.fit} onChange={(v) => set({ fit: v })} options={[{ value: "contain", label: "Caber inteiro" }, { value: "cover", label: "Preencher (cortar sobras)" }, { value: "fill", label: "Esticar" }]} /></Row>}
          <Row label="Mesclagem"><Select value={c.blend} onChange={(v) => set({ blend: v })} options={BLENDS} /></Row>
          {c.kind === "color" && <Row label="Cor"><Color label="Cor" value={c.color ?? "#000000"} onChange={(v) => set({ color: v }, `color-${c.id}`)} /></Row>}
          {(c.kind === "video" || c.kind === "image") && (
            <>
              <p className="pt-1 text-xs font-semibold">Recortar</p>
              {(["l", "r", "t", "b"] as const).map((k) => (
                <Row key={k} label={{ l: "Esquerda %", r: "Direita %", t: "Topo %", b: "Base %" }[k]}>
                  <Slider value={Math.round(c.crop[k] * 1000) / 10} min={0} max={95} step={0.5} onChange={(v) => upd((x) => ({ ...x, crop: { ...x.crop, [k]: Math.min(0.95 - (k === "l" ? x.crop.r : k === "r" ? x.crop.l : k === "t" ? x.crop.b : x.crop.t), v / 100) } }), `crop-${c.id}-${k}`)} />
                </Row>
              ))}
            </>
          )}
          <div className="flex flex-wrap gap-2 pt-1">
            <Button size="sm" variant="secondary" onClick={() => set({ x: 0.5, y: 0.5, scale: 1, sx: 1, sy: 1, rot: 0, opacity: 1, kf: {} })}>Redefinir posição</Button>
            {c.kind !== "text" && c.kind !== "shape" && <Button size="sm" variant="secondary" onClick={() => set({ fit: "cover", scale: 1, x: 0.5, y: 0.5 })}>Preencher a tela</Button>}
          </div>
        </div>
      )}

      {cur === "Texto" && c.text && <TextPanel c={c} upd={upd} />}
      {cur === "Forma" && c.shape && <ShapePanel c={c} upd={upd} />}
      {cur === "Efeitos" && <FxPanel c={c} upd={upd} local={local} onJump={p.onJump} />}
      {cur === "Máscara" && <MaskPanel c={c} upd={upd} />}
      {cur === "Animação" && (
        <div className="space-y-3">
          {(["in", "out", "loop"] as const).map((k) => {
            const a = c.anim[k]; const list = k === "loop" ? ANIM_LOOP : ANIM_IN;
            return (
              <div key={k} className="space-y-1.5 rounded-lg border border-border p-2">
                <p className="text-xs font-semibold">{k === "in" ? "Entrada" : k === "out" ? "Saída" : "Repetição (loop)"}</p>
                <div className="grid grid-cols-3 gap-1">
                  <AnimCard label="Nenhuma" on={!a} onClick={() => upd((x) => ({ ...x, anim: { ...x.anim, [k]: null } }))} />
                  {list.map((it) => <AnimCard key={it.id} id={it.id} kind={k} label={it.label} on={a?.type === it.id} onClick={() => upd((x) => ({ ...x, anim: { ...x.anim, [k]: { type: it.id, dur: a?.dur ?? (k === "loop" ? 1.5 : Math.min(0.6, x.dur / 2)) } } }))} />)}
                </div>
                {a && <Row label={k === "loop" ? "Período (s)" : "Duração (s)"}><Slider value={a.dur} min={0.1} max={k === "loop" ? 10 : Math.max(0.2, c.dur)} step={0.05} onChange={(v) => upd((x) => ({ ...x, anim: { ...x.anim, [k]: { ...a, dur: v } } }), `anim-${c.id}-${k}`)} /></Row>}
              </div>
            );
          })}
        </div>
      )}
      {cur === "Velocidade" && (
        <div className="space-y-2">
          <Row label="Velocidade">
            <Slider value={c.speed} min={0.1} max={10} step={0.05} fmt={() => "×"} onChange={(v) => upd((x) => {
              const sp = Math.max(0.1, Math.min(10, v)); const m = p.media; const span = x.dur * x.speed;
              let dur = span / sp; if (m && !x.reverse) dur = Math.min(dur, (m.duration - x.in) / sp);
              return { ...x, speed: sp, dur: Math.max(1 / p.seq.fps, dur) };
            }, `speed-${c.id}`)} />
          </Row>
          <div className="flex flex-wrap gap-1">{[0.25, 0.5, 0.75, 1, 1.5, 2, 3, 5].map((s) => <Button key={s} size="sm" variant={c.speed === s ? "primary" : "secondary"} onClick={() => upd((x) => ({ ...x, speed: s, dur: Math.max(1 / p.seq.fps, (x.dur * x.speed) / s) }))}>{s}×</Button>)}</div>
          <Checkbox checked={c.reverse} onChange={(v) => set({ reverse: v })} label="Tocar ao contrário (reverso)" />
          <p className="text-[11px] text-muted">O áudio acelera ou desacelera sem mudar o tom da voz. Na prévia, trechos em reverso podem engasgar; na exportação saem exatos.</p>
          {c.kind === "video" && <Button size="sm" variant="secondary" onClick={p.actions.freeze}><Snowflake size={14} /> Congelar quadro no cursor</Button>}
        </div>
      )}
      {cur === "Áudio" && (
        <div className="space-y-2">
          {kf("volume", "Volume %", 0, 400, 1, 100)}
          <Checkbox checked={c.mute} onChange={(v) => set({ mute: v })} label="Silenciar este clipe" />
          <Row label="Aparecer (s)"><Slider value={c.fadeIn} min={0} max={Math.min(10, c.dur)} step={0.05} onChange={(v) => set({ fadeIn: v }, `fi-${c.id}`)} /></Row>
          <Row label="Sumir (s)"><Slider value={c.fadeOut} min={0} max={Math.min(10, c.dur)} step={0.05} onChange={(v) => set({ fadeOut: v }, `fo-${c.id}`)} /></Row>
          <Checkbox checked={c.normalize} onChange={(v) => set({ normalize: v })} label="Nivelar o volume (normalizar)" />
          <Row label="Tom (semitons)"><Slider value={c.pitch} min={-12} max={12} step={1} onChange={(v) => set({ pitch: v }, `pitch-${c.id}`)} /></Row>
          <div className="flex flex-wrap gap-1">
            {VOICE_PRESETS.map((v) => <Button key={v.id} size="sm" variant={c.pitch === v.pitch ? "primary" : "secondary"} onClick={() => set({ pitch: c.pitch === v.pitch ? 0 : v.pitch })}>{v.label}</Button>)}
          </div>
          <p className="pt-1 text-xs font-semibold">Efeitos de áudio</p>
          <div className="space-y-1.5">
            {AFX.map((f) => {
              const on = c.afx.find((x) => x.type === f.type);
              return (
                <div key={f.type} className="grid grid-cols-[1fr_110px] items-center gap-2 text-xs">
                  <Checkbox checked={!!on?.on} label={f.label} onChange={(v) => upd((x) => {
                    const ex = x.afx.find((y) => y.type === f.type);
                    return { ...x, afx: ex ? x.afx.map((y) => (y.type === f.type ? { ...y, on: v } : y)) : [...x.afx, { id: uid(), type: f.type, on: v, amount: f.prep ? 100 : 60 }] };
                  })} />
                  {on?.on && <input type="range" min={0} max={100} value={on.amount} aria-label={`Intensidade de ${f.label}`} onChange={(e) => upd((x) => ({ ...x, afx: x.afx.map((y) => (y.type === f.type ? { ...y, amount: Number(e.target.value) } : y)) }), `afx-${c.id}-${f.type}`)} />}
                </div>
              );
            })}
          </div>
          {c.kind === "video" && <Button size="sm" variant="secondary" onClick={p.actions.detach}><Unlink size={14} /> Separar o áudio em outra faixa</Button>}
        </div>
      )}
      {cur === "IA" && (
        <div className="space-y-3 text-xs">
          {c.kind === "image" && (
            <div className="space-y-1.5"><p className="font-semibold">Remover fundo</p><p className="text-muted">Recorta pessoas e objetos com IA local. O modelo é baixado uma vez.</p>
              <Button size="sm" onClick={p.actions.removeBg} disabled={!!p.actions.bgBusy}><Wand2 size={14} /> {p.actions.bgBusy ?? (c.bgRemoved ? "Refazer" : "Remover fundo")}</Button>
              {c.bgRemoved && <Button size="sm" variant="ghost" onClick={() => set({ bgRemoved: undefined })}>Voltar ao original</Button>}
            </div>
          )}
          {c.kind === "video" && (
            <>
              <div className="space-y-1.5"><p className="font-semibold">Fundo verde (chroma key)</p><p className="text-muted">Na aba Efeitos: “Recorte de cor”. Escolha a cor do fundo e ajuste a tolerância.</p></div>
              <div className="space-y-1.5"><p className="font-semibold">Estabilizar</p><p className="text-muted">Suaviza tremidas de câmera na mão (gera uma nova versão do trecho).</p><Button size="sm" onClick={p.actions.stabilize} disabled={!!p.actions.bgBusy}>Estabilizar o trecho</Button></div>
              <div className="space-y-1.5"><p className="font-semibold">Melhorar imagem</p><p className="text-muted">Reduz ruído, aumenta a nitidez e amplia vídeos pequenos (até 2K).</p><Button size="sm" onClick={p.actions.enhance} disabled={!!p.actions.bgBusy}>Melhorar o trecho</Button></div>
              {p.actions.bgBusy && <p className="text-brand">{p.actions.bgBusy}</p>}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function AnimCard({ label, on, onClick, id, kind }: { label: string; on: boolean; onClick: () => void; id?: string; kind?: string }) {
  // cada cartão mostra a animação em ação ao passar o mouse
  return (
    <button type="button" onClick={onClick} title={label}
      className={`group flex flex-col items-center gap-1 rounded-md border p-1.5 text-[10px] leading-tight ${on ? "border-brand bg-brand/15 text-text" : "border-border text-muted hover:border-brand"}`}>
      <span className="relative h-5 w-8 overflow-hidden rounded-sm bg-surface-2">
        <span className={`absolute inset-1 rounded-[2px] bg-brand/80 ${id ? `mt-anim mt-anim-${kind}-${id}` : ""}`} />
      </span>
      <span className="line-clamp-2 text-center">{label}</span>
    </button>
  );
}

function TextPanel({ c, upd }: { c: Clip; upd: Upd }) {
  const s = c.text!;
  const st = (patch: Partial<TextStyle>, key?: string) => upd((x) => ({ ...x, text: { ...x.text!, ...patch } }), key);
  return (
    <div className="space-y-2">
      <textarea data-testid="ve-text" className="field min-h-20 w-full text-sm" value={s.text} onChange={(e) => st({ text: e.target.value }, `text-${c.id}`)} aria-label="Texto" />
      <div className="flex flex-wrap gap-1">{TEXT_PRESETS.map((pr) => <Button key={pr.id} size="sm" variant="secondary" onClick={() => st({ ...pr.s, text: pr.s.text ?? s.text })}>{pr.label}</Button>)}</div>
      <Row label="Fonte"><Select value={s.font} onChange={(v) => st({ font: v })} options={FONTS.map((f) => ({ value: f, label: f }))} /></Row>
      <Row label="Tamanho"><Slider value={Math.round(s.size * 1000) / 10} min={1} max={40} step={0.5} onChange={(v) => st({ size: v / 100 }, `ts-${c.id}`)} /></Row>
      <Row label="Peso"><Select value={s.weight} onChange={(v) => st({ weight: v })} options={[300, 400, 500, 600, 700, 800, 900].map((w) => ({ value: w, label: String(w) }))} /></Row>
      <Row label="Estilo"><div className="flex flex-wrap gap-3"><Checkbox checked={s.italic} onChange={(v) => st({ italic: v })} label="Itálico" /><Checkbox checked={s.underline} onChange={(v) => st({ underline: v })} label="Sublinhado" /><Checkbox checked={s.typewriter} onChange={(v) => st({ typewriter: v })} label="Digitando" /></div></Row>
      <Row label="Alinhamento"><Select value={s.align} onChange={(v) => st({ align: v })} options={[{ value: "left", label: "Esquerda" }, { value: "center", label: "Centro" }, { value: "right", label: "Direita" }]} /></Row>
      <Row label="Cor"><div className="flex items-center gap-2"><Color label="Cor do texto" value={s.color.slice(0, 7)} onChange={(v) => st({ color: v }, `tc-${c.id}`)} /><Checkbox checked={s.gradient} onChange={(v) => st({ gradient: v })} label="Degradê" />{s.gradient && <Color label="Segunda cor" value={s.color2} onChange={(v) => st({ color2: v }, `tc2-${c.id}`)} />}</div></Row>
      <Row label="Espaçamento"><Slider value={s.letter} min={-10} max={60} onChange={(v) => st({ letter: v }, `tl-${c.id}`)} /></Row>
      <Row label="Entrelinha"><Slider value={s.lineHeight} min={0.7} max={2.5} step={0.05} onChange={(v) => st({ lineHeight: v }, `tlh-${c.id}`)} /></Row>
      <Row label="Largura máx. %"><Slider value={Math.round(s.maxWidth * 100)} min={10} max={100} onChange={(v) => st({ maxWidth: v / 100 }, `tmw-${c.id}`)} /></Row>
      <Row label="Contorno"><div className="flex items-center gap-2"><Slider value={Math.round(s.stroke * 100)} min={0} max={40} onChange={(v) => st({ stroke: v / 100 }, `tst-${c.id}`)} /><Color label="Cor do contorno" value={s.strokeColor} onChange={(v) => st({ strokeColor: v }, `tsc-${c.id}`)} /></div></Row>
      <Row label="Sombra"><div className="flex items-center gap-2"><Checkbox checked={s.shadow} onChange={(v) => st({ shadow: v })} label="" />{s.shadow && <><Color label="Cor da sombra" value={s.shadowColor} onChange={(v) => st({ shadowColor: v }, `tshc-${c.id}`)} /><input type="range" min={0} max={100} value={s.shadowBlur * 100} onChange={(e) => st({ shadowBlur: Number(e.target.value) / 100 }, `tshb-${c.id}`)} aria-label="Desfoque da sombra" /></>}</div></Row>
      <Row label="Placa de fundo"><div className="flex items-center gap-2"><Checkbox checked={s.plate} onChange={(v) => st({ plate: v })} label="" />{s.plate && <><Color label="Cor da placa" value={s.plateColor} onChange={(v) => st({ plateColor: v }, `tpc-${c.id}`)} /><input type="range" min={0} max={100} value={s.plateOpacity * 100} onChange={(e) => st({ plateOpacity: Number(e.target.value) / 100 }, `tpo-${c.id}`)} aria-label="Opacidade da placa" /><input type="range" min={0} max={100} value={s.plateRadius * 100} onChange={(e) => st({ plateRadius: Number(e.target.value) / 100 }, `tpr-${c.id}`)} aria-label="Arredondamento da placa" /></>}</div></Row>
      <p className="pt-1 text-xs font-semibold">Outros idiomas</p>
      <div className="flex flex-wrap gap-1">{SCRIPT_PRESETS.map((x) => <Button key={x.label} size="sm" variant="ghost" onClick={() => st({ font: x.font, text: x.text })}>{x.label}</Button>)}</div>
    </div>
  );
}

function ShapePanel({ c, upd }: { c: Clip; upd: Upd }) {
  const s = c.shape!;
  const st = (patch: Partial<ShapeStyle>, key?: string) => upd((x) => ({ ...x, shape: { ...x.shape!, ...patch } }), key);
  return (
    <div className="space-y-2">
      <Row label="Forma"><Select value={s.type} onChange={(v) => st({ type: v })} options={[
        { value: "rect", label: "Retângulo" }, { value: "ellipse", label: "Elipse" }, { value: "triangle", label: "Triângulo" }, { value: "star", label: "Estrela" },
        { value: "polygon", label: "Polígono" }, { value: "arrow", label: "Seta" }, { value: "line", label: "Linha" }, { value: "heart", label: "Coração" }, { value: "bubble", label: "Balão de fala" },
      ]} /></Row>
      <Row label="Largura"><Slider value={Math.round(s.w * 100)} min={1} max={300} onChange={(v) => st({ w: v / 100 }, `sw-${c.id}`)} /></Row>
      <Row label="Altura"><Slider value={Math.round(s.h * 100)} min={1} max={300} onChange={(v) => st({ h: v / 100 }, `sh-${c.id}`)} /></Row>
      {s.type === "rect" && <Row label="Cantos"><Slider value={Math.round(s.radius * 100)} min={0} max={50} onChange={(v) => st({ radius: v / 100 }, `sr-${c.id}`)} /></Row>}
      {(s.type === "star" || s.type === "polygon") && <Row label="Pontas"><Slider value={s.points} min={3} max={16} onChange={(v) => st({ points: v }, `sp-${c.id}`)} /></Row>}
      {s.type === "star" && <Row label="Raio interno %"><Slider value={Math.round(s.inner * 100)} min={10} max={95} onChange={(v) => st({ inner: v / 100 }, `si-${c.id}`)} /></Row>}
      <Row label="Preenchimento"><div className="flex items-center gap-2"><Checkbox checked={s.fill} onChange={(v) => st({ fill: v })} label="" /><Color label="Cor" value={s.color} onChange={(v) => st({ color: v }, `sc-${c.id}`)} />
        <Select value={s.gradient} onChange={(v) => st({ gradient: v })} options={[{ value: "none", label: "Sólido" }, { value: "linear", label: "Degradê linear" }, { value: "radial", label: "Degradê radial" }]} />
        {s.gradient !== "none" && <Color label="Segunda cor" value={s.color2} onChange={(v) => st({ color2: v }, `sc2-${c.id}`)} />}</div></Row>
      {s.gradient === "linear" && <Row label="Ângulo"><Slider value={s.gradAngle} min={0} max={360} onChange={(v) => st({ gradAngle: v }, `sga-${c.id}`)} /></Row>}
      <Row label="Contorno"><div className="flex items-center gap-2"><Slider value={s.stroke} min={0} max={10} step={0.1} onChange={(v) => st({ stroke: v }, `sst-${c.id}`)} /><Color label="Cor do contorno" value={s.strokeColor} onChange={(v) => st({ strokeColor: v }, `ssc-${c.id}`)} /></div></Row>
      <Row label="Sombra"><div className="flex items-center gap-2"><Checkbox checked={s.shadow} onChange={(v) => st({ shadow: v })} label="" />{s.shadow && <Color label="Cor da sombra" value={s.shadowColor} onChange={(v) => st({ shadowColor: v }, `ssh-${c.id}`)} />}</div></Row>
    </div>
  );
}

function FxPanel({ c, upd, local, onJump }: { c: Clip; upd: Upd; local: number; onJump: (t: number) => void }) {
  const [add, setAdd] = useState("");
  const move = (i: number, d: number) => upd((x) => { const fx = [...x.fx]; const j = i + d; if (j < 0 || j >= fx.length) return x; [fx[i], fx[j]] = [fx[j], fx[i]]; return { ...x, fx }; });
  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <select className="field flex-1 !py-1 text-xs" value={add} onChange={(e) => setAdd(e.target.value)} aria-label="Efeito para adicionar">
          <option value="">Adicionar efeito…</option>
          {FX_CATS.map((cat) => <optgroup key={cat} label={cat}>{FX.filter((f) => f.cat === cat && f.type !== "look").map((f) => <option key={f.type} value={f.type}>{f.label}</option>)}</optgroup>)}
          <optgroup label="Filtros (looks)">{Object.entries(LOOKS).map(([k, l]) => <option key={k} value={`look:${k}`}>{l.label}</option>)}</optgroup>
        </select>
        <Button size="sm" disabled={!add} onClick={() => { upd((x) => ({ ...x, fx: [...x.fx, newFx(add)] })); setAdd(""); }}><Plus size={14} /></Button>
      </div>
      {c.fx.length === 0 && <p className="text-xs text-muted">Nenhum efeito. Escolha acima ou arraste um efeito da biblioteca até o clipe.</p>}
      {c.fx.map((e, i) => {
        const def = FX_BY_TYPE[e.type]; if (!def) return null;
        return (
          <div key={e.id} className="space-y-1.5 rounded-lg border border-border p-2" data-testid="ve-fx">
            <div className="flex items-center gap-1">
              <Checkbox checked={e.on} onChange={(v) => upd((x) => ({ ...x, fx: x.fx.map((y) => (y.id === e.id ? { ...y, on: v } : y)) }))} label={<span className="text-xs font-semibold">{e.type === "look" ? `Filtro: ${LOOKS[String(e.p.preset)]?.label}` : def.label}</span>} />
              <span className="flex-1" />
              <button type="button" className="p-1 text-muted" onClick={() => move(i, -1)} aria-label="Subir"><ArrowUp size={12} /></button>
              <button type="button" className="p-1 text-muted" onClick={() => move(i, 1)} aria-label="Descer"><ArrowDown size={12} /></button>
              <button type="button" className="p-1 text-muted hover:text-danger" onClick={() => upd((x) => ({ ...x, fx: x.fx.filter((y) => y.id !== e.id) }))} aria-label="Remover efeito"><Trash2 size={12} /></button>
            </div>
            {e.type === "look" && <Select value={String(e.p.preset)} onChange={(v) => upd((x) => ({ ...x, fx: x.fx.map((y) => (y.id === e.id ? { ...y, p: { ...y.p, preset: v } } : y)) }))} options={Object.entries(LOOKS).map(([k, l]) => ({ value: k, label: l.label }))} />}
            {def.params.map((pr) => <KfRow key={pr.key} c={c} path={`fx.${e.id}.p.${pr.key}`} label={pr.label} min={pr.min} max={pr.max} step={pr.step} local={local} upd={upd} onJump={onJump} />)}
          </div>
        );
      })}
      {c.kind !== "adjust" && c.kind !== "text" && c.kind !== "shape" && (
        <div className="space-y-1.5 rounded-lg border border-border p-2">
          <Checkbox checked={c.chroma.on} onChange={(v) => upd((x) => ({ ...x, chroma: { ...x.chroma, on: v } }))} label={<span className="text-xs font-semibold">Recorte de cor (fundo verde/azul)</span>} />
          {c.chroma.on && (
            <>
              <Row label="Cor do fundo"><div className="flex gap-2"><Color label="Cor do fundo" value={c.chroma.color} onChange={(v) => upd((x) => ({ ...x, chroma: { ...x.chroma, color: v } }), `ck-${c.id}`)} /><Button size="sm" variant="ghost" onClick={() => upd((x) => ({ ...x, chroma: { ...x.chroma, color: "#00ff00" } }))}>Verde</Button><Button size="sm" variant="ghost" onClick={() => upd((x) => ({ ...x, chroma: { ...x.chroma, color: "#0047bb" } }))}>Azul</Button></div></Row>
              <Row label="Tolerância"><Slider value={Math.round(c.chroma.sim * 100)} min={1} max={100} onChange={(v) => upd((x) => ({ ...x, chroma: { ...x.chroma, sim: v / 100 } }), `cks-${c.id}`)} /></Row>
              <Row label="Suavidade"><Slider value={Math.round(c.chroma.smooth * 100)} min={0} max={100} onChange={(v) => upd((x) => ({ ...x, chroma: { ...x.chroma, smooth: v / 100 } }), `ckm-${c.id}`)} /></Row>
              <Row label="Tirar reflexo"><Slider value={Math.round(c.chroma.spill * 100)} min={0} max={100} onChange={(v) => upd((x) => ({ ...x, chroma: { ...x.chroma, spill: v / 100 } }), `ckp-${c.id}`)} /></Row>
            </>
          )}
        </div>
      )}
    </div>
  );
}

export function newFx(type: string) {
  if (type.startsWith("look:")) return { id: uid(), type: "look", on: true, p: { preset: type.slice(5), amount: 80 } as Record<string, number | string> };
  const def = FX_BY_TYPE[type];
  return { id: uid(), type, on: true, p: Object.fromEntries(def.params.map((p) => [p.key, p.def])) as Record<string, number | string> };
}

function MaskPanel({ c, upd }: { c: Clip; upd: Upd }) {
  const addMask = (shape: MaskShape) => upd((x) => ({ ...x, masks: [...x.masks, { id: uid(), shape, on: true, mode: "add", x: 0.5, y: 0.5, w: shape === "band" ? 1 : 0.6, h: shape === "band" ? 0.3 : 0.6, rot: 0, feather: 0.1, invert: false, radius: 0.1 }] }));
  const shapes: { s: MaskShape; l: string }[] = [{ s: "rect", l: "Retângulo" }, { s: "ellipse", l: "Círculo" }, { s: "linear", l: "Linear" }, { s: "band", l: "Faixa" }, { s: "star", l: "Estrela" }, { s: "heart", l: "Coração" }];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1">{shapes.map((x) => <Button key={x.s} size="sm" variant="secondary" onClick={() => addMask(x.s)}><Plus size={12} /> {x.l}</Button>)}</div>
      {c.masks.length === 0 && <p className="text-xs text-muted">Máscaras mostram só uma parte do clipe. Combine várias: somar, subtrair ou cruzar.</p>}
      {c.masks.map((m) => {
        const sm = (patch: Partial<typeof m>, key?: string) => upd((x) => ({ ...x, masks: x.masks.map((y) => (y.id === m.id ? { ...y, ...patch } : y)) }), key);
        return (
          <div key={m.id} className="space-y-1.5 rounded-lg border border-border p-2">
            <div className="flex items-center gap-2">
              <Checkbox checked={m.on} onChange={(v) => sm({ on: v })} label={<span className="text-xs font-semibold">{shapes.find((x) => x.s === m.shape)?.l}</span>} />
              <span className="flex-1" />
              <button type="button" className="p-1 text-muted hover:text-danger" onClick={() => upd((x) => ({ ...x, masks: x.masks.filter((y) => y.id !== m.id) }))} aria-label="Remover máscara"><Trash2 size={12} /></button>
            </div>
            <Row label="Modo"><Select value={m.mode} onChange={(v) => sm({ mode: v })} options={[{ value: "add", label: "Somar" }, { value: "subtract", label: "Subtrair" }, { value: "intersect", label: "Cruzar" }]} /></Row>
            <Row label="Centro X %"><Slider value={Math.round(m.x * 100)} min={-50} max={150} onChange={(v) => sm({ x: v / 100 }, `mx-${m.id}`)} /></Row>
            <Row label="Centro Y %"><Slider value={Math.round(m.y * 100)} min={-50} max={150} onChange={(v) => sm({ y: v / 100 }, `my-${m.id}`)} /></Row>
            {m.shape !== "linear" && <Row label="Largura %"><Slider value={Math.round(m.w * 100)} min={1} max={200} onChange={(v) => sm({ w: v / 100 }, `mw-${m.id}`)} /></Row>}
            {m.shape !== "linear" && <Row label="Altura %"><Slider value={Math.round(m.h * 100)} min={1} max={200} onChange={(v) => sm({ h: v / 100 }, `mh-${m.id}`)} /></Row>}
            <Row label="Rotação °"><Slider value={m.rot} min={-180} max={180} onChange={(v) => sm({ rot: v }, `mr-${m.id}`)} /></Row>
            <Row label="Suavizar borda"><Slider value={Math.round(m.feather * 100)} min={0} max={100} onChange={(v) => sm({ feather: v / 100 }, `mf-${m.id}`)} /></Row>
            {m.shape === "rect" && <Row label="Cantos"><Slider value={Math.round(m.radius * 100)} min={0} max={50} onChange={(v) => sm({ radius: v / 100 }, `mrr-${m.id}`)} /></Row>}
            <Checkbox checked={m.invert} onChange={(v) => sm({ invert: v })} label="Inverter" />
          </div>
        );
      })}
    </div>
  );
}

export function TransitionInspector({ tr, update, del }: { tr: Transition; update: (patch: Partial<Transition>, key?: string) => void; del: () => void }) {
  return (
    <div className="space-y-3" data-testid="ve-trans-inspector">
      <div className="flex items-center justify-between"><p className="text-sm font-semibold">Transição</p><Button size="sm" variant="ghost" onClick={del} aria-label="Remover transição"><Trash2 size={15} /></Button></div>
      <Row label="Tipo"><Select value={tr.type} onChange={(v) => update({ type: v })} options={TRANSITIONS.map((t) => ({ value: t.id, label: `${t.cat} · ${t.label}` }))} /></Row>
      <Row label="Duração (s)"><Slider value={tr.dur} min={0.1} max={5} step={0.05} onChange={(v) => update({ dur: v }, `td-${tr.id}`)} /></Row>
      <p className="text-[11px] text-muted">Arraste a transição na linha do tempo para outro corte da mesma faixa ou puxe as bordas para mudar a duração.</p>
    </div>
  );
}

export function SequenceInspector({ seq, update }: { seq: Sequence; update: (patch: Partial<Sequence>, key?: string) => void }) {
  const asp = ASPECTS.find((a) => a.w === seq.w && a.h === seq.h)?.id ?? "custom";
  return (
    <div className="space-y-3" data-testid="ve-seq-inspector">
      <p className="text-sm font-semibold">Linha do tempo</p>
      <Row label="Nome"><input className="field !py-1 text-sm" value={seq.name} onChange={(e) => update({ name: e.target.value }, "seqname")} /></Row>
      <Row label="Formato"><Select value={asp} onChange={(v) => { const a = ASPECTS.find((x) => x.id === v); if (a) update({ w: a.w, h: a.h }); }} options={[...ASPECTS.map((a) => ({ value: a.id as string, label: a.label })), ...(asp === "custom" ? [{ value: "custom", label: `Personalizado ${seq.w}×${seq.h}` }] : [])]} /></Row>
      <Row label="Tamanho"><div className="flex items-center gap-1"><input type="number" className="field !py-1 w-20 text-xs" onKeyDown={blockKeys("eE+-.,")} value={seq.w} onChange={(e) => update({ w: Math.max(16, Math.min(7680, Number(e.target.value) || 16)) }, "seqw")} aria-label="Largura" /> × <input type="number" className="field !py-1 w-20 text-xs" onKeyDown={blockKeys("eE+-.,")} value={seq.h} onChange={(e) => update({ h: Math.max(16, Math.min(4320, Number(e.target.value) || 16)) }, "seqh")} aria-label="Altura" /></div></Row>
      <Row label="Quadros/s"><Select value={seq.fps} onChange={(v) => update({ fps: v })} options={[24, 25, 30, 50, 60].map((f) => ({ value: f, label: `${f} fps` }))} /></Row>
      <Row label="Fundo"><div className="flex flex-wrap items-center gap-3">{!seq.transparent && <Color label="Cor de fundo" value={seq.bg} onChange={(v) => update({ bg: v }, "seqbg")} />}
        <Checkbox checked={!!seq.transparent} onChange={(v) => update({ transparent: v })} label={<span data-testid="ve-transparent">Transparente</span>} /></div></Row>
      {seq.transparent && <p className="rounded-lg border border-brand/40 bg-brand/10 p-2 text-[11px]">Fundo transparente: o xadrez na prévia indica as áreas sem imagem. Exporte em <strong>WebM</strong> (VP9/VP8 com canal alfa) ou tire uma foto do quadro em PNG para manter a transparência. MP4, MOV e GIF saem com fundo preto.</p>}
      <p className="text-[11px] text-muted">Selecione um clipe para editar posição, efeitos, máscaras, animações, velocidade e áudio. Atalhos: Espaço toca/pausa, S divide, Delete apaga, Shift+Delete apaga e fecha o buraco, Ctrl+Z desfaz, ←/→ andam um quadro.</p>
    </div>
  );
}
