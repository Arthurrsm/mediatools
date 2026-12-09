"use client";
import { useEffect, useState } from "react";
import { probe, summarize, type MediaSummary } from "@/lib/engine/probe";
import { toUserMessage, isCancelled } from "@/lib/errors";
import type { LoadProgress } from "@/lib/engine/engine";

/** Analisa o arquivo selecionado com FFprobe (duração, resolução, faixas…). */
export function useMediaInfo(file: File | null) {
  const [info, setInfo] = useState<MediaSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [load, setLoad] = useState<LoadProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setInfo(null);
    setError(null);
    if (!file) return;
    setLoading(true);
    import("@/lib/engine/engine").then(({ engine }) => engine.load((p) => alive && setLoad(p.stage === "init" ? null : p)))
      .then(() => { if (alive) setLoad(null); return probe(file, file.name); })
      .then((p) => { if (alive) setInfo(summarize(p)); })
      .catch((e) => { if (alive && !isCancelled(e)) setError(toUserMessage(e)); })
      .finally(() => { if (alive) { setLoading(false); setLoad(null); } });
    return () => { alive = false; };
  }, [file]);

  return { info, loading, load, error };
}
