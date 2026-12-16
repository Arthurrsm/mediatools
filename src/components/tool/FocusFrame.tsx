"use client";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Maximize2, Minimize2 } from "lucide-react";

/**
 * Modo tela cheia das ferramentas: mostra só a área de trabalho, sem o cabeçalho do site,
 * ocupando a tela toda (Fullscreen API). Se o navegador não permitir, ocupa ao menos a janela.
 * Sai pelo botão, por Esc ou F11 (o navegador sai da tela cheia) ou por Ctrl+Shift+F.
 */
export function FocusFrame({ children, title }: { children: ReactNode; title: string }) {
  const [on, setOn] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const exit = useCallback(() => {
    setOn(false);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
  }, []);
  const enter = useCallback(() => {
    setOn(true);
    document.documentElement.requestFullscreen?.({ navigationUI: "hide" }).catch(() => undefined);
  }, []);
  const toggle = useCallback(() => (on ? exit() : enter()), [on, enter, exit]);

  useEffect(() => {
    // Saiu da tela cheia pelo navegador (Esc/F11): sai também do modo foco
    const onFs = () => { if (!document.fullscreenElement) setOn(false); };
    const onKey = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "f") { e.preventDefault(); toggle(); } };
    document.addEventListener("fullscreenchange", onFs);
    window.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("fullscreenchange", onFs); window.removeEventListener("keydown", onKey); };
  }, [toggle]);

  useEffect(() => {
    document.documentElement.classList.toggle("mt-focus", on);
    if (on) ref.current?.scrollTo(0, 0);
    return () => document.documentElement.classList.remove("mt-focus");
  }, [on]);

  return (
    <div
      ref={ref}
      data-testid="focus-frame"
      data-focus={on ? "1" : undefined}
      className={on ? "fixed inset-0 z-[70] overflow-auto bg-bg px-3 pb-3" : "relative"}
    >
      <div className={on ? "sticky top-0 z-[60] -mx-3 mb-2 flex items-center gap-2 border-b border-border bg-bg/95 px-3 py-1.5 backdrop-blur" : "mb-2 flex justify-end"}>
        {on && <span className="truncate text-sm font-semibold">{title}</span>}
        {on && <span className="flex-1" />}
        <button
          type="button"
          onClick={toggle}
          data-testid="focus-toggle"
          title={on ? "Sair da tela cheia (Esc ou Ctrl+Shift+F)" : "Tela cheia: mostrar só a ferramenta (Ctrl+Shift+F)"}
          className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1 text-xs text-muted transition hover:border-brand hover:text-text"
        >
          {on ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          {on ? "Sair da tela cheia" : "Tela cheia"}
        </button>
      </div>
      <div className="space-y-5">{children}</div>
    </div>
  );
}
