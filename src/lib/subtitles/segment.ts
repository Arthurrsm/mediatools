import type { Cue } from "./index";

/**
 * Divide segmentos longos da transcrição em blocos de legenda legíveis,
 * distribuindo o tempo proporcionalmente ao número de caracteres.
 */
export function segmentsToCues(segs: { start: number; end: number; text: string }[], maxChars = 84, maxLineChars = 42): Cue[] {
  const cues: Cue[] = [];
  for (const s of segs) {
    const words = s.text.replace(/\s+/g, " ").trim().split(" ");
    const groups: string[] = [];
    let cur = "";
    for (const w of words) {
      if ((cur + " " + w).trim().length > maxChars && cur) { groups.push(cur.trim()); cur = w; } else cur = `${cur} ${w}`;
    }
    if (cur.trim()) groups.push(cur.trim());
    const totalChars = groups.reduce((a, g) => a + g.length, 0) || 1;
    let t = s.start;
    for (const g of groups) {
      const d = ((s.end - s.start) * g.length) / totalChars;
      cues.push({ start: t, end: t + d, text: wrap(g, maxLineChars) });
      t += d;
    }
  }
  // evita sobreposição entre blocos consecutivos
  for (let i = 1; i < cues.length; i++) if (cues[i].start < cues[i - 1].end) cues[i - 1].end = cues[i].start;
  return cues.filter((c) => c.end - c.start > 0.05);
}

function wrap(text: string, max: number): string {
  if (text.length <= max) return text;
  const words = text.split(" ");
  let best = text, bestDiff = Infinity;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(" "), b = words.slice(i).join(" ");
    const diff = Math.abs(a.length - b.length);
    if (diff < bestDiff && a.length <= max + 10) { best = `${a}\n${b}`; bestDiff = diff; }
  }
  return best;
}
