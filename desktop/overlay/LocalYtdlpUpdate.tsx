"use client";
/*
 * Só na versão local: aviso de que o yt-dlp está se atualizando (isso acontece a cada abertura do
 * aplicativo). Fica nas ferramentas "Processador de vídeos por link" e "Recortar por link".
 */
import { useEffect, useState } from "react";
import { RefreshCw, CheckCircle2, AlertTriangle } from "lucide-react";

type St = { state: "idle" | "updating" | "done" | "error"; version: string; message: string; at: number };

export default function LocalYtdlpUpdate() {
  const [st, setSt] = useState<St | null>(null);
  const [hide, setHide] = useState(false);

  useEffect(() => {
    let alive = true, timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      try {
        const s: St = await (await fetch("/api/ytdlp-status", { cache: "no-store" })).json();
        if (!alive) return;
        setSt(s);
        if (s.state === "updating") timer = setTimeout(poll, 1000);
        else if (s.state === "done") timer = setTimeout(() => alive && setHide(true), 8000); // o "pronto" some sozinho
      } catch { /* servidor sem o recurso: não mostra nada */ }
    };
    poll();
    return () => { alive = false; clearTimeout(timer); };
  }, []);

  if (!st || st.state === "idle" || hide) return null;
  // Resultado antigo (atualização de quando o app abriu, há mais de 1 min): não incomoda
  if (st.state === "done" && Date.now() - st.at > 60000) return null;
  const tone = st.state === "error" ? "border-warning/40 bg-warning/10" : "border-brand/40 bg-brand/10";
  return (
    <div role="status" data-testid="ytdlp-update" className={`mb-3 flex items-center gap-2 rounded-lg border px-3 py-2 text-sm ${tone}`}>
      {st.state === "updating" ? <RefreshCw size={15} className="shrink-0 animate-spin text-brand" />
        : st.state === "done" ? <CheckCircle2 size={15} className="shrink-0 text-brand" /> : <AlertTriangle size={15} className="shrink-0 text-warning" />}
      <span>{st.state === "updating" ? "Atualizando o yt-dlp para a versão mais recente… Os downloads começam assim que terminar (leva alguns segundos)." : st.message}</span>
    </div>
  );
}
