"use client";
/** Biblioteca: mídia, títulos, formas, efeitos, filtros, transições, sons, narração, legendas e voz. */
import { useRef, useState, type ReactNode } from "react";
import { Film, ImageIcon, Music, Plus, Trash2, Mic, Square, Play, Upload, Captions, Type, Shapes, Sparkles, Palette, ArrowLeftRight, AudioLines, MessageSquareText } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/Fields";
import { formatBytes, formatDuration } from "@/lib/format";
import { FX, FX_CATS, LOOKS, TRANSITIONS } from "@/lib/video/editor/effects";
import { SFX, renderSfx } from "@/lib/video/editor/audio";
import type { MediaItem, ShapeType } from "@/lib/video/editor/model";
import { TEXT_PRESETS, SCRIPT_PRESETS } from "./Inspector";
import { DRAG_MIME, type DragItem } from "./Timeline";
import type { Runtime } from "./runtime";

const TABS = [
  { id: "media", label: "Mídia", icon: <Film size={15} /> }, { id: "text", label: "Texto", icon: <Type size={15} /> },
  { id: "shapes", label: "Formas", icon: <Shapes size={15} /> }, { id: "fx", label: "Efeitos", icon: <Sparkles size={15} /> },
  { id: "looks", label: "Filtros", icon: <Palette size={15} /> }, { id: "trans", label: "Transições", icon: <ArrowLeftRight size={15} /> },
  { id: "audio", label: "Áudio", icon: <AudioLines size={15} /> }, { id: "captions", label: "Legendas", icon: <Captions size={15} /> },
  { id: "tts", label: "Voz", icon: <MessageSquareText size={15} /> },
] as const;
type TabId = (typeof TABS)[number]["id"];

export const SHAPES: { type: ShapeType; label: string }[] = [
  { type: "rect", label: "Retângulo" }, { type: "ellipse", label: "Círculo" }, { type: "triangle", label: "Triângulo" }, { type: "star", label: "Estrela" },
  { type: "polygon", label: "Hexágono" }, { type: "arrow", label: "Seta" }, { type: "line", label: "Linha" }, { type: "heart", label: "Coração" }, { type: "bubble", label: "Balão" },
];
const LOOK_SWATCH: Record<string, string> = {
  cinematico: "linear-gradient(135deg,#0f4c5c,#e36414)", quente: "linear-gradient(135deg,#f6bd60,#f28482)", frio: "linear-gradient(135deg,#90e0ef,#0077b6)",
  vintage: "linear-gradient(135deg,#d4a373,#ccd5ae)", noir: "linear-gradient(135deg,#111,#bbb)", desbotado: "linear-gradient(135deg,#bdb2a7,#e5e1da)",
  vivido: "linear-gradient(135deg,#ff006e,#3a86ff)", por_do_sol: "linear-gradient(135deg,#ff7b00,#ffba08)", verao: "linear-gradient(135deg,#ffd60a,#06d6a0)",
  outono: "linear-gradient(135deg,#bc6c25,#606c38)", neon: "linear-gradient(135deg,#f72585,#4cc9f0)", matte: "linear-gradient(135deg,#6c757d,#adb5bd)",
  retro70: "linear-gradient(135deg,#e09f3e,#9e2a2b)", polaroid: "linear-gradient(135deg,#e9d8a6,#94d2bd)", cyberpunk: "linear-gradient(135deg,#7209b7,#f72585)",
  sombrio: "linear-gradient(135deg,#1b263b,#415a77)", pastel: "linear-gradient(135deg,#ffc8dd,#bde0fe)", esmeralda: "linear-gradient(135deg,#2d6a4f,#95d5b2)",
  rosa: "linear-gradient(135deg,#ff8fab,#ffc2d1)", pb_contraste: "linear-gradient(135deg,#000,#fff)",
};

function Card({ item, label, children, onAdd, testid }: { item: DragItem; label: string; children?: ReactNode; onAdd: () => void; testid?: string }) {
  return (
    <button type="button" draggable data-testid={testid}
      onDragStart={(e) => { e.dataTransfer.setData(DRAG_MIME, JSON.stringify(item)); e.dataTransfer.effectAllowed = "copy"; }}
      onClick={onAdd} title={`${label} — clique para adicionar no cursor ou arraste para a linha do tempo`}
      className="group flex flex-col items-stretch gap-1 rounded-lg border border-border bg-surface-2 p-1.5 text-left text-[11px] hover:border-brand">
      {children}
      <span className="line-clamp-2 leading-tight">{label}</span>
    </button>
  );
}

export function Library(p: {
  rt: Runtime; media: MediaItem[]; version: number;
  onImport: (files: File[]) => void; onAdd: (item: DragItem) => void; onDeleteMedia: (id: string) => void; usedMedia: Set<string>;
  onRecord: (blob: Blob) => void; onCaptions: (o: { model: string; lang: string; style: string; source: "all" | "selected" }) => void; captionsBusy: string | null;
  onTts: (o: { text: string; model: string }) => void; ttsBusy: string | null; onImportSrt: (f: File) => void; onExportSrt: () => void; hasSelection: boolean;
}) {
  const [tab, setTab] = useState<TabId>("media");
  const fileRef = useRef<HTMLInputElement>(null);
  return (
    <div className="flex h-full min-h-0 flex-col rounded-card border border-border bg-surface" data-testid="ve-library">
      <div className="grid grid-cols-5 gap-0.5 border-b border-border p-1" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
            className={`flex flex-col items-center gap-0.5 rounded-md px-1 py-1 text-[10px] ${tab === t.id ? "bg-brand/15 text-brand" : "text-muted hover:bg-surface-2 hover:text-text"}`}>{t.icon}{t.label}</button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {tab === "media" && (
          <div className="space-y-2">
            <input ref={fileRef} type="file" multiple accept="video/*,audio/*,image/*,.mkv,.avi,.mov,.flv,.wmv,.m4a,.flac,.opus" className="hidden" data-testid="ve-file"
              onChange={(e) => { if (e.target.files?.length) p.onImport(Array.from(e.target.files)); e.target.value = ""; }} />
            <button type="button" onClick={() => fileRef.current?.click()}
              onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (e.dataTransfer.files.length) p.onImport(Array.from(e.dataTransfer.files)); }}
              className="flex w-full flex-col items-center gap-1 rounded-lg border border-dashed border-border p-4 text-xs text-muted hover:border-brand hover:text-text">
              <Upload size={20} /> Importar vídeos, fotos e músicas<span className="text-[10px]">ou arraste os arquivos aqui</span>
            </button>
            <div className="grid grid-cols-2 gap-1.5">
              {p.media.map((m) => {
                const th = p.rt.thumbs.get(m.id)?.urls[0]; const url = m.kind === "image" ? p.rt.urls.get(m.id) : th; const pend = p.rt.pending.get(m.id);
                return (
                  <div key={m.id} className="relative">
                    <Card item={{ kind: "media", id: m.id }} label={m.name} onAdd={() => p.onAdd({ kind: "media", id: m.id })} testid="ve-media-card">
                      <div className="relative flex aspect-video items-center justify-center overflow-hidden rounded bg-black/40">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        {url ? <img src={url} alt="" className="h-full w-full object-cover" draggable={false} /> : m.kind === "audio" ? <Music size={20} className="text-emerald-400" /> : <Film size={20} className="text-muted" />}
                        <span className="absolute bottom-0.5 right-0.5 rounded bg-black/70 px-1 text-[9px] text-white">{m.kind === "image" ? <ImageIcon size={9} /> : formatDuration(m.duration)}</span>
                        {pend && <span className="absolute inset-x-0 top-0 bg-black/70 px-1 text-[9px] text-amber-300">{pend}</span>}
                      </div>
                    </Card>
                    {!p.usedMedia.has(m.id) && <button type="button" className="absolute right-1 top-1 rounded bg-black/60 p-0.5 text-white hover:text-danger" onClick={() => p.onDeleteMedia(m.id)} aria-label={`Remover ${m.name}`}><Trash2 size={11} /></button>}
                    <p className="px-1 text-[9px] text-muted">{m.kind === "image" ? `${m.width}×${m.height}` : m.kind === "video" ? `${m.width}×${m.height}${m.hasAudio ? "" : " · sem som"}` : "áudio"} · {formatBytes(m.size)}</p>
                  </div>
                );
              })}
            </div>
            <p className="pt-2 text-[11px] font-semibold">Fundos</p>
            <div className="grid grid-cols-4 gap-1.5">
              {["#000000", "#ffffff", "#0f172a", "#2563eb", "#16a34a", "#dc2626", "#f59e0b", "#a855f7"].map((c) => (
                <Card key={c} item={{ kind: "color", id: c }} label={c} onAdd={() => p.onAdd({ kind: "color", id: c })}><div className="aspect-video rounded" style={{ background: c }} /></Card>
              ))}
            </div>
            <Card item={{ kind: "adjust", id: "adjust" }} label="Camada de ajuste (aplica efeitos em tudo abaixo)" onAdd={() => p.onAdd({ kind: "adjust", id: "adjust" })}><div className="h-6 rounded bg-gradient-to-r from-violet-500/40 to-fuchsia-500/40" /></Card>
          </div>
        )}
        {tab === "text" && (
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-1.5">
              {TEXT_PRESETS.map((t) => (
                <Card key={t.id} item={{ kind: "text", id: t.id }} label={t.label} onAdd={() => p.onAdd({ kind: "text", id: t.id })} testid="ve-text-card">
                  <div className="flex h-10 items-center justify-center rounded bg-black/60 px-1 text-center" style={{ fontFamily: t.s.font, fontWeight: t.s.weight, fontStyle: t.s.italic ? "italic" : undefined, color: t.s.gradient ? undefined : t.s.color ?? "#fff", background: t.s.plate ? t.s.plateColor : undefined, WebkitTextStroke: t.s.stroke ? `1px ${t.s.strokeColor}` : undefined, backgroundImage: t.s.gradient ? `linear-gradient(${t.s.color},${t.s.color2})` : undefined, WebkitBackgroundClip: t.s.gradient ? "text" : undefined, textShadow: t.s.shadowBlur && t.s.shadowBlur > 0.3 ? `0 0 8px ${t.s.shadowColor}` : undefined }}>Aa</div>
                </Card>
              ))}
            </div>
            <p className="pt-1 text-[11px] font-semibold">Outros idiomas</p>
            <div className="grid grid-cols-3 gap-1.5">
              {SCRIPT_PRESETS.map((s) => <Card key={s.label} item={{ kind: "text", id: "title", extra: { font: s.font, text: s.text } }} label={s.label} onAdd={() => p.onAdd({ kind: "text", id: "title", extra: { font: s.font, text: s.text, size: 0.07 } })}><div className="truncate rounded bg-black/60 p-1 text-center text-white">{s.text}</div></Card>)}
            </div>
          </div>
        )}
        {tab === "shapes" && (
          <div className="grid grid-cols-3 gap-1.5">
            {SHAPES.map((s) => (
              <Card key={s.type} item={{ kind: "shape", id: s.type }} label={s.label} onAdd={() => p.onAdd({ kind: "shape", id: s.type })}>
                <svg viewBox="0 0 40 30" className="h-10 w-full rounded bg-black/40 p-1">{shapeIcon(s.type)}</svg>
              </Card>
            ))}
          </div>
        )}
        {tab === "fx" && (
          <div className="space-y-3">
            <p className="text-[11px] text-muted">{p.hasSelection ? "Clique para aplicar ao clipe selecionado, ou arraste até um clipe." : "Arraste até um clipe. Sem clipe selecionado, o clique cria uma camada de ajuste."}</p>
            {FX_CATS.map((cat) => (
              <div key={cat}>
                <p className="mb-1 text-[11px] font-semibold">{cat}</p>
                <div className="grid grid-cols-2 gap-1.5">
                  {FX.filter((f) => f.cat === cat && f.type !== "look").map((f) => (
                    <Card key={f.type} item={{ kind: "effect", id: f.type }} label={f.label} onAdd={() => p.onAdd({ kind: "effect", id: f.type })} testid="ve-fx-card">
                      <div className={`fx-card fx-${f.type} h-8 rounded`} />
                    </Card>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
        {tab === "looks" && (
          <div className="grid grid-cols-2 gap-1.5">
            {Object.entries(LOOKS).map(([k, l]) => (
              <Card key={k} item={{ kind: "look", id: k }} label={l.label} onAdd={() => p.onAdd({ kind: "look", id: k })}><div className="h-10 rounded" style={{ background: LOOK_SWATCH[k] }} /></Card>
            ))}
          </div>
        )}
        {tab === "trans" && (
          <div className="space-y-3">
            <p className="text-[11px] text-muted">Arraste até o encontro de dois clipes, ou clique para pôr no corte mais perto do cursor.</p>
            {Array.from(new Set(TRANSITIONS.map((t) => t.cat))).map((cat) => (
              <div key={cat}>
                <p className="mb-1 text-[11px] font-semibold">{cat}</p>
                <div className="grid grid-cols-2 gap-1.5">
                  {TRANSITIONS.filter((t) => t.cat === cat).map((t) => (
                    <Card key={t.id} item={{ kind: "transition", id: t.id }} label={t.label} onAdd={() => p.onAdd({ kind: "transition", id: t.id })} testid="ve-trans-card">
                      <div className={`tr-card tr-${t.id} relative h-8 overflow-hidden rounded bg-sky-600`}><span className="absolute inset-0 bg-amber-500" /></div>
                    </Card>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
        {tab === "audio" && <AudioTab onAdd={p.onAdd} onRecord={p.onRecord} />}
        {tab === "captions" && <CaptionsTab {...p} />}
        {tab === "tts" && <TtsTab onTts={p.onTts} busy={p.ttsBusy} />}
      </div>
    </div>
  );
}

function shapeIcon(t: ShapeType): ReactNode {
  const f = "#60a5fa";
  switch (t) {
    case "rect": return <rect x="6" y="5" width="28" height="20" rx="4" fill={f} />;
    case "ellipse": return <ellipse cx="20" cy="15" rx="10" ry="10" fill={f} />;
    case "triangle": return <polygon points="20,4 32,26 8,26" fill={f} />;
    case "star": return <polygon points="20,3 23,12 33,12 25,18 28,27 20,21 12,27 15,18 7,12 17,12" fill={f} />;
    case "polygon": return <polygon points="20,3 31,9 31,21 20,27 9,21 9,9" fill={f} />;
    case "arrow": return <polygon points="5,12 22,12 22,6 35,15 22,24 22,18 5,18" fill={f} />;
    case "line": return <rect x="4" y="14" width="32" height="2" fill={f} />;
    case "heart": return <path d="M20 26 C8 18 6 12 10 8 C14 4 19 7 20 10 C21 7 26 4 30 8 C34 12 32 18 20 26Z" fill={f} />;
    case "bubble": return <path d="M6 5 H34 V20 H16 L11 26 L12 20 H6 Z" fill={f} />;
  }
}

function AudioTab({ onAdd, onRecord }: { onAdd: (i: DragItem) => void; onRecord: (b: Blob) => void }) {
  const [rec, setRec] = useState<MediaRecorder | null>(null);
  const [level, setLevel] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [secs, setSecs] = useState(0);
  const start = async () => {
    setErr(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const mr = new MediaRecorder(stream); const chunks: Blob[] = [];
      const ac = new AudioContext(); const an = ac.createAnalyser(); ac.createMediaStreamSource(stream).connect(an); const buf = new Uint8Array(an.fftSize);
      const t0 = Date.now(); let raf = 0;
      const tick = () => { an.getByteTimeDomainData(buf); let m = 0; for (const v of buf) m = Math.max(m, Math.abs(v - 128)); setLevel(m / 128); setSecs((Date.now() - t0) / 1000); raf = requestAnimationFrame(tick); }; tick();
      mr.ondataavailable = (e) => chunks.push(e.data);
      mr.onstop = () => { cancelAnimationFrame(raf); stream.getTracks().forEach((t) => t.stop()); ac.close(); setLevel(0); onRecord(new Blob(chunks, { type: mr.mimeType })); };
      mr.start(); setRec(mr);
    } catch { setErr("Não foi possível usar o microfone. Permita o acesso no navegador."); }
  };
  const play = async (id: string) => { const f = await renderSfx(id); const a = new Audio(URL.createObjectURL(f)); a.play(); a.onended = () => URL.revokeObjectURL(a.src); };
  return (
    <div className="space-y-3">
      <div className="space-y-2 rounded-lg border border-border p-2">
        <p className="text-[11px] font-semibold">Narração</p>
        <p className="text-[11px] text-muted">Grava pelo microfone e coloca no cursor, numa faixa de áudio.</p>
        {!rec ? <Button size="sm" onClick={start}><Mic size={14} /> Gravar narração</Button>
          : <Button size="sm" variant="danger" onClick={() => { rec.stop(); setRec(null); }}><Square size={14} /> Parar ({secs.toFixed(0)} s)</Button>}
        {rec && <div className="h-1.5 overflow-hidden rounded bg-surface-2"><div className="h-full bg-emerald-500 transition-[width]" style={{ width: `${Math.min(100, level * 140)}%` }} /></div>}
        {err && <p className="text-[11px] text-danger">{err}</p>}
      </div>
      <p className="text-[11px] font-semibold">Efeitos sonoros</p>
      <div className="grid grid-cols-2 gap-1.5">
        {SFX.map((s) => (
          <div key={s.id} className="flex items-center gap-1 rounded-lg border border-border bg-surface-2 p-1">
            <button type="button" className="rounded p-1 text-muted hover:text-brand" onClick={() => play(s.id)} aria-label={`Ouvir ${s.label}`}><Play size={12} /></button>
            <button type="button" draggable onDragStart={(e) => e.dataTransfer.setData(DRAG_MIME, JSON.stringify({ kind: "sfx", id: s.id }))} onClick={() => onAdd({ kind: "sfx", id: s.id })}
              className="flex-1 truncate text-left text-[11px]" title={`${s.label} — clique para adicionar no cursor`}>{s.label}</button>
            <Plus size={11} className="text-muted" />
          </div>
        ))}
      </div>
    </div>
  );
}

const CAP_STYLES = [{ value: "caption", label: "Branca com contorno" }, { value: "yellow", label: "Amarela com contorno" }, { value: "plate", label: "Com placa escura" }, { value: "plate-y", label: "Placa amarela" }, { value: "neon", label: "Neon" }];
const MODELS = [{ value: "onnx-community/whisper-tiny", label: "Rápido (~40 MB)" }, { value: "onnx-community/whisper-base", label: "Equilibrado (~80 MB)" }, { value: "onnx-community/whisper-small", label: "Preciso (~250 MB)" }];
const LANGS = [{ value: "portuguese", label: "Português" }, { value: "english", label: "Inglês" }, { value: "spanish", label: "Espanhol" }, { value: "french", label: "Francês" }, { value: "german", label: "Alemão" }, { value: "italian", label: "Italiano" }, { value: "japanese", label: "Japonês" }, { value: "", label: "Detectar" }];

function CaptionsTab(p: { onCaptions: (o: { model: string; lang: string; style: string; source: "all" | "selected" }) => void; captionsBusy: string | null; onImportSrt: (f: File) => void; onExportSrt: () => void; hasSelection: boolean }) {
  const [model, setModel] = useState(MODELS[1].value); const [lang, setLang] = useState("portuguese"); const [style, setStyle] = useState("caption");
  const [source, setSource] = useState<"all" | "selected">("all");
  const srtRef = useRef<HTMLInputElement>(null);
  return (
    <div className="space-y-3 text-xs">
      <p className="font-semibold">Legendas automáticas</p>
      <p className="text-[11px] text-muted">Transcreve a fala com IA (Whisper) no seu computador e cria os blocos de texto numa faixa de legendas, já sincronizados. Nada é enviado.</p>
      <label className="block space-y-1"><span className="text-muted">Idioma falado</span><Select value={lang} onChange={setLang} options={LANGS} /></label>
      <label className="block space-y-1"><span className="text-muted">Modelo</span><Select value={model} onChange={setModel} options={MODELS} /></label>
      <label className="block space-y-1"><span className="text-muted">Estilo</span><Select value={style} onChange={setStyle} options={CAP_STYLES} /></label>
      <label className="block space-y-1"><span className="text-muted">Origem do áudio</span><Select value={source} onChange={(v) => setSource(v as "all" | "selected")} options={[{ value: "all", label: "Tudo o que toca na linha do tempo" }, { value: "selected", label: "Só o clipe selecionado" }]} /></label>
      <Button size="sm" onClick={() => p.onCaptions({ model, lang, style, source })} disabled={!!p.captionsBusy || (source === "selected" && !p.hasSelection)} data-testid="ve-captions"><Captions size={14} /> {p.captionsBusy ?? "Gerar legendas"}</Button>
      <div className="flex flex-wrap gap-2 border-t border-border pt-2">
        <input ref={srtRef} type="file" accept=".srt,.vtt,.ass,.ssa,.sbv,.txt" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) p.onImportSrt(f); e.target.value = ""; }} />
        <Button size="sm" variant="secondary" onClick={() => srtRef.current?.click()}>Importar SRT/VTT</Button>
        <Button size="sm" variant="secondary" onClick={p.onExportSrt}>Exportar SRT</Button>
      </div>
    </div>
  );
}

const TTS_MODELS = [{ value: "Xenova/mms-tts-por", label: "Português" }, { value: "Xenova/mms-tts-eng", label: "Inglês" }, { value: "Xenova/mms-tts-spa", label: "Espanhol" }, { value: "Xenova/mms-tts-fra", label: "Francês" }, { value: "Xenova/mms-tts-deu", label: "Alemão" }];
function TtsTab({ onTts, busy }: { onTts: (o: { text: string; model: string }) => void; busy: string | null }) {
  const [text, setText] = useState("Olá! Este vídeo foi editado no MediaTools.");
  const [model, setModel] = useState(TTS_MODELS[0].value);
  return (
    <div className="space-y-3 text-xs">
      <p className="font-semibold">Texto para fala</p>
      <p className="text-[11px] text-muted">Uma voz gratuita gerada no seu computador (modelo MMS, ~30 MB, baixado uma vez). O áudio entra no cursor, numa faixa de áudio.</p>
      <textarea className="field min-h-28 w-full text-sm" value={text} onChange={(e) => setText(e.target.value)} aria-label="Texto para falar" />
      <label className="block space-y-1"><span className="text-muted">Idioma da voz</span><Select value={model} onChange={setModel} options={TTS_MODELS} /></label>
      <Button size="sm" onClick={() => onTts({ text, model })} disabled={!!busy || !text.trim()}><MessageSquareText size={14} /> {busy ?? "Gerar voz"}</Button>
      <p className="text-[10px] text-muted">Os modelos MMS da Meta têm licença CC BY-NC 4.0 (uso não comercial).</p>
    </div>
  );
}
