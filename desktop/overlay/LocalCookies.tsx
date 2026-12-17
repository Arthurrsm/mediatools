"use client";
/*
 * Só na versão local (copiado pelo scripts/build-mediatools.mjs): permite adicionar os cookies do
 * navegador quando um site recusa o acesso sem login (ex.: verificação anti-robô do YouTube).
 * Os cookies ficam na pasta de dados do aplicativo, no seu computador, e só o yt-dlp os lê.
 */
import { useEffect, useRef, useState } from "react";
import { Cookie, Upload, Trash2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Segmented, Select } from "@/components/ui/Fields";

type Status = { mode: "none" | "file" | "browser"; browser?: string; count?: number; updated?: number };

const BROWSERS = [
  { value: "firefox", label: "Firefox (recomendado)" }, { value: "chrome", label: "Google Chrome" }, { value: "edge", label: "Microsoft Edge" },
  { value: "brave", label: "Brave" }, { value: "opera", label: "Opera" }, { value: "vivaldi", label: "Vivaldi" },
];

/** Mensagem do servidor local que indica bloqueio por falta de login/cookies. */
export const needsCookies = (msg?: string | null) => !!msg && /anti-robô|sem login|com os cookies adicionados/i.test(msg);

export default function LocalCookies({ onSaved, open: initialOpen = true, compact = false }: { onSaved?: () => void; open?: boolean; compact?: boolean }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [open, setOpen] = useState(initialOpen);
  const [tab, setTab] = useState<"file" | "browser">("file");
  const [text, setText] = useState("");
  const [browser, setBrowser] = useState("firefox");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch("/api/cookies", { cache: "no-store" }).then((r) => r.json()).then((s: Status) => {
      setStatus(s);
      if (s.mode === "browser" && s.browser) { setTab("browser"); setBrowser(s.browser); }
    }).catch(() => undefined);
  }, []);

  const save = async (body: Record<string, unknown>) => {
    setBusy(true); setErr(null);
    try {
      const r = await fetch("/api/cookies", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "Não foi possível salvar os cookies.");
      setStatus(j); setText("");
      if (body.mode !== "none") onSaved?.();
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };

  const desc = status?.mode === "file" ? `arquivo de cookies (${status.count ?? 0} cookies)` : status?.mode === "browser" ? `cookies do ${BROWSERS.find((b) => b.value === status.browser)?.label.replace(" (recomendado)", "") ?? status.browser}` : null;

  if (compact && !open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-1.5 text-xs text-muted hover:text-text" data-testid="cookies-open">
        <Cookie size={13} /> Cookies: {desc ?? "não usados"} · {desc ? "alterar" : "adicionar (opcional)"}
      </button>
    );
  }

  return (
    <div className="mt-3 space-y-3 rounded-card border border-brand/40 bg-brand/5 p-4 text-sm" data-testid="cookies-panel">
      <div className="flex items-start gap-2">
        <Cookie size={18} className="mt-0.5 shrink-0 text-brand" />
        <div className="space-y-1">
          <p className="font-semibold">Adicionar cookies do navegador</p>
          <p className="text-xs text-muted">Com os cookies da sua conta (por exemplo, do YouTube), o yt-dlp acessa o vídeo como se fosse o seu navegador e o bloqueio some. Eles só são usados quando o site recusar o acesso sem login.</p>
          <p className="flex items-center gap-1 text-xs text-muted"><ShieldCheck size={13} className="text-brand" /> Ficam guardados só neste computador e não são enviados ao MediaTools nem a terceiros. Não compartilhe esse arquivo com ninguém.</p>
        </div>
      </div>
      {desc && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-xs" data-testid="cookies-status">
          <span>Em uso: <strong>{desc}</strong></span>
          <span className="flex-1" />
          <Button size="sm" variant="ghost" onClick={() => save({ mode: "none" })} disabled={busy}><Trash2 size={13} /> Remover</Button>
        </div>
      )}
      <Segmented value={tab} onChange={setTab} options={[{ value: "file", label: "Arquivo cookies.txt" }, { value: "browser", label: "Ler do navegador" }]} />
      {tab === "file" ? (
        <div className="space-y-2">
          <ol className="list-decimal space-y-0.5 pl-5 text-xs text-muted">
            <li>No navegador, entre no site (ex.: youtube.com) com a sua conta.</li>
            <li>Instale a extensão <strong>Get cookies.txt LOCALLY</strong> (Chrome/Edge/Firefox) ou <strong>Cookie-Editor</strong>.</li>
            <li>Na página do site, clique na extensão e exporte (Export / Download) os cookies.</li>
            <li>Escolha o arquivo abaixo ou cole o conteúdo.</li>
          </ol>
          <input ref={fileRef} type="file" accept=".txt,.json,text/plain,application/json" className="hidden" data-testid="cookies-file"
            onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) setText(await f.text()); }} />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => fileRef.current?.click()} disabled={busy}><Upload size={14} /> Escolher arquivo</Button>
          </div>
          <textarea className="field h-24 w-full font-mono text-[11px]" placeholder="# Netscape HTTP Cookie File  (ou o JSON exportado)" value={text} onChange={(e) => setText(e.target.value)} data-testid="cookies-text" spellCheck={false} />
          <Button size="sm" onClick={() => save({ mode: "file", text })} disabled={busy || !text.trim()} data-testid="cookies-save">Salvar cookies e tentar de novo</Button>
        </div>
      ) : (
        <div className="space-y-2">
          <p className="text-xs text-muted">O yt-dlp lê os cookies direto do navegador em que você está conectado. O <strong>Firefox</strong> funciona melhor. No Chrome, Edge e outros baseados no Chromium, feche o navegador antes de baixar; nas versões mais novas deles a leitura pode falhar por causa da criptografia do navegador. Se falhar, use a aba “Arquivo cookies.txt”.</p>
          <div className="max-w-xs"><Select value={browser} onChange={setBrowser} options={BROWSERS} /></div>
          <Button size="sm" onClick={() => save({ mode: "browser", browser })} disabled={busy} data-testid="cookies-browser-save">Usar este navegador e tentar de novo</Button>
        </div>
      )}
      {err && <p role="alert" className="text-xs text-danger">{err}</p>}
      {compact && <button type="button" className="text-xs text-muted hover:text-text" onClick={() => setOpen(false)}>Fechar</button>}
    </div>
  );
}
