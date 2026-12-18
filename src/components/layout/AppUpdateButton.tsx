"use client";
import { useEffect, useState } from "react";
import { RefreshCw, Download, RotateCw } from "lucide-react";

/** progress: 0..1 enquanto baixa em segundo plano · ready: versão baixada, pronta para instalar */
type UpdState = { version: string; available: string | null; checking: boolean; progress?: number | null; ready?: string | null };
type Bridge = {
  info: () => Promise<UpdState>;
  checkUpdates: () => Promise<void>;
  onUpdateState: (cb: (s: UpdState) => void) => () => void;
};

/** Só no aplicativo para Windows: mostra a versão instalada e procura atualizações com um clique. */
export function AppUpdateButton() {
  const [bridge, setBridge] = useState<Bridge | null>(null);
  const [st, setSt] = useState<UpdState | null>(null);

  useEffect(() => {
    const b = (window as unknown as { mediatoolsApp?: Bridge }).mediatoolsApp;
    if (!b) return;
    setBridge(b);
    b.info().then(setSt).catch(() => undefined);
    return b.onUpdateState(setSt);
  }, []);

  if (!bridge || !st) return null;
  const ready = st.ready ?? null;
  const loading = typeof st.progress === "number";
  const has = !!st.available || !!ready;
  const label = ready ? `Reiniciar para atualizar (${ready})`
    : loading ? `Baixando ${st.available ?? ""}… ${Math.round((st.progress ?? 0) * 100)}%`
    : st.available ? `Atualizar para ${st.available}`
    : st.checking ? "Procurando…" : `v${st.version} · Atualizações`;
  const title = ready ? `O MediaTools ${ready} já foi baixado. Clique para reiniciar e instalar (ou feche o programa: ele instala ao fechar).`
    : loading ? "Baixando a atualização em segundo plano. Pode continuar usando o programa."
    : st.available ? `O MediaTools ${st.available} está disponível. Clique para atualizar.`
    : `Você está com o MediaTools ${st.version}. Clique para procurar atualizações (F7).`;
  return (
    <button
      type="button"
      data-testid="app-update"
      onClick={() => { bridge.checkUpdates().catch(() => undefined); }}
      disabled={st.checking}
      title={title}
      className={`hidden shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs transition sm:inline-flex ${
        has ? "border-brand bg-brand/15 font-semibold text-brand hover:bg-brand/25" : "border-border text-muted hover:border-brand hover:text-text"
      }`}
    >
      {ready ? <RotateCw size={14} /> : has ? <Download size={14} className={loading ? "animate-pulse" : ""} /> : <RefreshCw size={14} className={st.checking ? "animate-spin" : ""} />}
      {label}
    </button>
  );
}
