"use client";
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowRight, CheckCircle2, X } from "lucide-react";
import { FileDropzone } from "@/components/tool/FileDropzone";
import { JobStatus } from "@/components/tool/JobStatus";
import { Results, type ResultItem } from "@/components/tool/Results";
import { Section } from "@/components/ui/Card";
import { Checkbox, Field, Range, Segmented, Select } from "@/components/ui/Fields";
import { useJob } from "@/hooks/useJob";
import { formatBytes, baseName } from "@/lib/format";
import { isCancelled, toUserMessage } from "@/lib/errors";
import {
  convertFile, defaultOptions, detectFormat, familyLabel, formatById, formats, imagesToSinglePdf, incompatibility, targetsFor,
  type ConvertOptions, type Family, type FormatDef,
} from "@/lib/convert";

interface Item { file: File; fmt: FormatDef | null }

const familyOrder: Family[] = ["pdf", "document", "image", "table", "presentation", "audio", "video", "subtitle"];
const outputs = formats.filter((f) => !f.inputOnly);

/** Destino sugerido assim que o arquivo é escolhido. */
function suggest(f: FormatDef): string {
  const pref: Record<string, string> = {
    pdf: "docx", docx: "pdf", odt: "pdf", rtf: "pdf", txt: "pdf", md: "pdf", html: "pdf", pptx: "pdf",
    xlsx: "pdf", ods: "xlsx", csv: "xlsx", tsv: "xlsx", json: "csv", xml: "json",
    jpg: "png", png: "jpg", webp: "png", avif: "png", gif: "mp4", bmp: "png", tiff: "png", ico: "png", svg: "png", psd: "png", heic: "jpg",
    mp3: "wav", srt: "vtt", vtt: "srt", ass: "srt", sbv: "srt", lrc: "srt",
  };
  if (pref[f.id]) return pref[f.id];
  if (f.family === "audio") return "mp3";
  if (f.family === "video") return f.id === "mp4" ? "mp3" : "mp4";
  return "pdf";
}

export default function FileConverter() {
  const [files, setFiles] = useState<File[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [to, setTo] = useState<string>("pdf");
  const [touched, setTouched] = useState(false);
  const [opts, setOpts] = useState<ConvertOptions>(defaultOptions);
  const [merge, setMerge] = useState(true);
  const [failures, setFailures] = useState<{ name: string; error: string }[]>([]);
  const job = useJob<ResultItem[]>();
  const set = <K extends keyof ConvertOptions>(k: K, v: ConvertOptions[K]) => setOpts((o) => ({ ...o, [k]: v }));

  // Destino vindo do link (/converter?para=pdf)
  useEffect(() => {
    const p = new URLSearchParams(location.search).get("para");
    if (p && formatById[p] && !formatById[p].inputOnly) { setTo(p); setTouched(true); }
  }, []);

  useEffect(() => {
    let alive = true;
    Promise.all(files.map(async (file) => ({ file, fmt: await detectFormat(file) }))).then((r) => {
      if (!alive) return;
      setItems(r);
      const first = r.find((i) => i.fmt && !i.fmt.unsupported)?.fmt;
      if (first && !touched) setTo(suggest(first));
      else if (first && touched && !targetsFor(first.id).has(to) && files.length === 1) { /* mantém a escolha: o erro aparece abaixo */ }
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files]);

  const compatible = useMemo(() => {
    const sets = items.filter((i) => i.fmt).map((i) => targetsFor(i.fmt!.id));
    return new Set(outputs.map((f) => f.id).filter((id) => sets.length && sets.some((s) => s.has(id))));
  }, [items]);

  const problems = items.map((i) => ({ item: i, why: incompatibility(i.fmt, to, i.file.name) }));
  const okItems = problems.filter((p) => !p.why).map((p) => p.item);
  const blocked = problems.filter((p) => p.why);
  const srcFamilies = new Set(okItems.map((i) => i.fmt!.family));
  const srcIds = new Set(okItems.map((i) => i.fmt!.id));
  const dst = formatById[to];
  const allImages = okItems.length > 1 && okItems.every((i) => i.fmt!.family === "image");
  const canMerge = to === "pdf" && allImages;

  const run = () => job.run(async ({ onProgress, setStage, signal }) => {
    setFailures([]);
    if (canMerge && merge) {
      setStage("Montando o PDF");
      const blob = await imagesToSinglePdf(okItems.map((i) => ({ file: i.file, fmt: i.fmt! })), opts, onProgress);
      return [{ name: `${baseName(okItems[0].file.name)}${okItems.length > 1 ? "_e_mais" : ""}.pdf`, blob, note: `${okItems.length} páginas` }];
    }
    const out: ResultItem[] = [];
    const fails: { name: string; error: string }[] = blocked.map((b) => ({ name: b.item.file.name, error: b.why! }));
    for (let i = 0; i < okItems.length; i++) {
      if (signal.aborted) break;
      const it = okItems[i];
      const prefix = okItems.length > 1 ? `${i + 1}/${okItems.length} · ` : "";
      try {
        const r = await convertFile(it.file, it.fmt!, to, opts, {
          onProgress: (p) => onProgress((i + p) / okItems.length),
          setStage: (s) => setStage(`${prefix}${it.file.name}: ${s}`),
        });
        out.push(...r.map((x) => ({ ...x, note: `de ${it.fmt!.label}` })));
      } catch (e) {
        if (isCancelled(e) || okItems.length === 1) throw e;
        fails.push({ name: it.file.name, error: toUserMessage(e) });
      }
    }
    setFailures(fails);
    if (!out.length && fails.length) throw new Error(fails[0].error);
    return out;
  });

  const lossy = ["jpg", "webp", "avif"].includes(to);
  const fromPdf = srcIds.has("pdf");
  const showPdfMode = fromPdf && (to === "docx" || to === "html" || to === "md");
  const toImg = dst?.family === "image" && to !== "svg";
  const fromRaster = [...srcFamilies].includes("image") && !srcIds.has("svg");
  const media = to && (dst?.family === "audio" || dst?.family === "video" || (to === "gif" && (srcFamilies.has("video"))));

  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-2">
        <Section title="1. Arquivo">
          <FileDropzone kind="any" multiple maxFiles={30} files={files} onFiles={(f) => { setFiles(f); job.reset(); setFailures([]); }} disabled={job.running}
            label="Arraste documentos, PDFs, imagens, planilhas, áudios ou vídeos" />
          {items.length > 0 && (
            <ul className="mt-3 space-y-1.5 text-sm" data-testid="detected">
              {problems.map(({ item, why }, i) => (
                <li key={`${item.file.name}-${i}`} className="flex items-start gap-2">
                  {why ? <AlertTriangle size={16} className="mt-0.5 shrink-0 text-danger" /> : <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-brand" />}
                  <span className="min-w-0">
                    <span className="font-medium break-all">{item.file.name}</span>{" "}
                    <span className="text-muted">· {item.fmt ? item.fmt.label : "formato desconhecido"} · {formatBytes(item.file.size)}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title="2. Converter para">
          <Field label="Formato de destino" htmlFor="cv-to">
            <select id="cv-to" className="field" value={to} disabled={job.running} data-testid="target"
              onChange={(e) => { setTo(e.target.value); setTouched(true); job.reset(); }}>
              {familyOrder.map((fam) => (
                <optgroup key={fam} label={familyLabel[fam]}>
                  {outputs.filter((f) => f.family === fam).map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label}{items.length && !compatible.has(f.id) ? " — incompatível" : ""}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </Field>

          {items.length > 0 && okItems.length > 0 && (
            <p className="mt-3 flex flex-wrap items-center gap-2 text-sm text-muted">
              {[...new Set(okItems.map((i) => i.fmt!.label))].join(", ")} <ArrowRight size={14} /> <strong className="text-text">{dst?.label}</strong>
            </p>
          )}

          {blocked.length > 0 && (
            <div role="alert" className="mt-4 space-y-2 rounded-card border border-danger/40 bg-danger/10 p-3 text-sm" data-testid="incompatible">
              {blocked.map((b, i) => (
                <p key={i} className="flex gap-2"><X size={16} className="mt-0.5 shrink-0 text-danger" />
                  <span>{blocked.length > 1 || okItems.length ? <strong>{b.item.file.name}: </strong> : null}{b.why}</span></p>
              ))}
            </div>
          )}

          <div className="mt-4 space-y-4">
            {canMerge && <Checkbox checked={merge} onChange={setMerge} label={`Juntar as ${okItems.length} imagens em um único PDF (uma por página)`} />}
            {(lossy && (fromRaster || fromPdf || srcFamilies.has("document") || srcFamilies.has("presentation"))) && (
              <Field label="Qualidade" htmlFor="cv-q"><Range id="cv-q" value={opts.quality} onChange={(v) => set("quality", v)} min={30} max={100} format={(v) => `${v}%`} /></Field>
            )}
            {fromPdf && toImg && (
              <Field label="Resolução das páginas" info={"Nitidez das imagens geradas de cada página, em DPI (pontos por polegada). 150 é bom para tela; 300 para impressão (arquivos maiores)."} htmlFor="cv-dpi">
                <Select id="cv-dpi" value={opts.dpi} onChange={(v) => set("dpi", v)} options={[{ value: 72, label: "72 dpi (tela, leve)" }, { value: 150, label: "150 dpi (recomendado)" }, { value: 200, label: "200 dpi" }, { value: 300, label: "300 dpi (impressão)" }]} />
              </Field>
            )}
            {showPdfMode && (
              <Field label="Como converter o PDF" hint={opts.pdfMode === "text" ? "Gera texto editável, com títulos e parágrafos. Tabelas e colunas complexas podem ficar desalinhadas." : "Cada página vira uma imagem: aparência idêntica ao PDF, mas o texto não fica editável."}>
                <Segmented value={opts.pdfMode} onChange={(v) => set("pdfMode", v)} options={[{ value: "text", label: "Texto editável" }, { value: "image", label: "Páginas como imagem" }]} />
              </Field>
            )}
            {to === "pdf" && srcFamilies.has("image") && (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Tamanho da página" htmlFor="cv-ps">
                  <Select id="cv-ps" value={opts.pageSize} onChange={(v) => set("pageSize", v)} options={[{ value: "a4", label: "A4" }, { value: "letter", label: "Carta" }, { value: "fit", label: "Mesmo tamanho da imagem" }]} />
                </Field>
                <Field label="Margem" info={"Espaço em branco entre o conteúdo e a borda da página do PDF."} htmlFor="cv-mg">
                  <Select id="cv-mg" value={opts.margin} onChange={(v) => set("margin", v)} options={[{ value: 0, label: "Sem margem" }, { value: 20, label: "Pequena" }, { value: 50, label: "Grande" }]} />
                </Field>
              </div>
            )}
            {to === "svg" && fromRaster && (
              <div className="space-y-3">
                <Segmented value={opts.svgMode} onChange={(v) => set("svgMode", v)} options={[{ value: "trace", label: "Vetorizar (traçar formas)" }, { value: "embed", label: "Só incorporar a imagem" }]} />
                {opts.svgMode === "trace" ? (
                  <Field label="Detalhe" hint="Vetorizar funciona melhor com logotipos, ícones e desenhos. Fotos geram arquivos grandes.">
                    <Segmented value={opts.svgDetail} onChange={(v) => set("svgDetail", v)} options={[{ value: "low", label: "Baixo (8 cores)" }, { value: "medium", label: "Médio (16 cores)" }, { value: "high", label: "Alto (32 cores)" }]} />
                  </Field>
                ) : <p className="text-xs text-muted">O SVG terá a imagem original dentro, sem perder qualidade, mas não vira vetor.</p>}
              </div>
            )}
            {to === "csv" && (
              <Field label="Separador" info={"Caractere que separa as colunas no CSV. O Excel em português abre melhor com ponto e vírgula; sistemas em inglês costumam usar vírgula."} htmlFor="cv-sep">
                <Select id="cv-sep" value={opts.csvDelim} onChange={(v) => set("csvDelim", v)} options={[{ value: ";", label: "Ponto e vírgula ( ; ) — Excel em português" }, { value: ",", label: "Vírgula ( , ) — padrão internacional" }]} />
              </Field>
            )}
            {media && (
              <Field label="Qualidade">
                <Segmented value={opts.videoQuality} onChange={(v) => set("videoQuality", v)} options={[{ value: "high", label: "Alta" }, { value: "medium", label: "Média" }, { value: "low", label: "Arquivo menor" }]} />
              </Field>
            )}
          </div>
        </Section>
      </div>

      <JobStatus job={job} onRun={run}
        runLabel={okItems.length > 1 ? (canMerge && merge ? `Juntar em PDF` : `Converter ${okItems.length} arquivos`) : `Converter para ${dst?.label ?? ""}`}
        disabled={!okItems.length} />
      {failures.length > 0 && (
        <div role="alert" className="rounded-card border border-warning/40 bg-warning/10 p-4 text-sm">
          <p className="mb-2 font-semibold">Alguns arquivos não foram convertidos:</p>
          <ul className="space-y-1">{failures.map((f, i) => <li key={i}><strong>{f.name}:</strong> {f.error}</li>)}</ul>
        </div>
      )}
      {job.result && <Results items={job.result} originalSize={okItems.reduce((s, i) => s + i.file.size, 0)} zipName="arquivos_convertidos.zip" />}
    </div>
  );
}
