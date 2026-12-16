"use client";
import { useEffect, useState } from "react";
import { RefreshCw, Download } from "lucide-react";

type UpdState = { version: string; available: string | null; checking: boolean };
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
  const has = !!st.available;
  return (
    <button
      type="button"
      data-testid="app-update"
      onClick={() => { bridge.checkUpdates().catch(() => undefined); }}
      disabled={st.checking}
      title={has ? `O MediaTools ${st.available} está disponível. Clique para atualizar.` : `Você está com o MediaTools ${st.version}. Clique para procurar atualizações (F7).`}
      className={`hidden shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs transition sm:inline-flex ${
        has ? "border-brand bg-brand/15 font-semibold text-brand hover:bg-brand/25" : "border-border text-muted hover:border-brand hover:text-text"
      }`}
    >
      {has ? <Download size={14} /> : <RefreshCw size={14} className={st.checking ? "animate-spin" : ""} />}
      {has ? `Atualizar para ${st.available}` : st.checking ? "Procurando…" : `v${st.version} · Atualizações`}
    </button>
  );
}
