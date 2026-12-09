/** Leitura de playlists HLS (M3U8) sem criptografia/DRM. */
import { AppError } from "@/lib/errors";

export interface Variant { uri: string; bandwidth: number; width?: number; height?: number; codecs?: string; audioGroup?: string; label: string }
export interface Rendition { type: string; groupId: string; name: string; uri?: string; language?: string; isDefault: boolean }
export interface MediaPlaylist { segments: { uri: string; duration: number; start: number }[]; init?: string; duration: number; encrypted: boolean; keyMethod?: string }

function attrs(line: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /([A-Z0-9-]+)=("[^"]*"|[^,]*)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) out[m[1]] = m[2].replace(/^"|"$/g, "");
  return out;
}

export function isMaster(text: string) { return /#EXT-X-STREAM-INF/.test(text); }

export function parseMaster(text: string, base: string): { variants: Variant[]; renditions: Rendition[] } {
  const lines = text.split(/\r?\n/);
  const variants: Variant[] = [];
  const renditions: Rendition[] = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trim();
    if (l.startsWith("#EXT-X-STREAM-INF:")) {
      const a = attrs(l.slice(18));
      let j = i + 1;
      while (j < lines.length && (!lines[j].trim() || lines[j].startsWith("#"))) j++;
      if (j >= lines.length) break;
      const [w, h] = (a.RESOLUTION ?? "").split("x").map(Number);
      const bw = Number(a.BANDWIDTH) || 0;
      variants.push({ uri: new URL(lines[j].trim(), base).toString(), bandwidth: bw, width: w || undefined, height: h || undefined, codecs: a.CODECS, audioGroup: a.AUDIO,
        label: `${h ? `${h}p` : "Áudio/Desconhecida"} · ${Math.round(bw / 1000)} kb/s` });
      i = j;
    } else if (l.startsWith("#EXT-X-MEDIA:")) {
      const a = attrs(l.slice(13));
      renditions.push({ type: a.TYPE, groupId: a["GROUP-ID"], name: a.NAME, uri: a.URI ? new URL(a.URI, base).toString() : undefined, language: a.LANGUAGE, isDefault: a.DEFAULT === "YES" });
    }
  }
  variants.sort((a, b) => b.bandwidth - a.bandwidth);
  return { variants, renditions };
}

export function parseMedia(text: string, base: string): MediaPlaylist {
  const lines = text.split(/\r?\n/);
  const segments: MediaPlaylist["segments"] = [];
  let dur = 0, pending = 0, init: string | undefined, encrypted = false, keyMethod: string | undefined;
  for (const raw of lines) {
    const l = raw.trim();
    if (!l) continue;
    if (l.startsWith("#EXTINF:")) pending = parseFloat(l.slice(8));
    else if (l.startsWith("#EXT-X-KEY:")) { const a = attrs(l.slice(11)); if (a.METHOD && a.METHOD !== "NONE") { encrypted = true; keyMethod = a.METHOD; } }
    else if (l.startsWith("#EXT-X-SESSION-KEY") || l.startsWith("#EXT-X-FAXS-CM")) encrypted = true;
    else if (l.startsWith("#EXT-X-MAP:")) { const a = attrs(l.slice(11)); if (a.URI) init = new URL(a.URI, base).toString(); }
    else if (!l.startsWith("#")) { segments.push({ uri: new URL(l, base).toString(), duration: pending, start: dur }); dur += pending; pending = 0; }
  }
  if (!segments.length) throw new AppError("A playlist não contém segmentos (pode ser uma transmissão ao vivo ainda não iniciada).");
  return { segments, init, duration: dur, encrypted, keyMethod };
}

/** Segmentos necessários para cobrir [start, end] */
export function segmentsFor(pl: MediaPlaylist, start?: number, end?: number) {
  if (start === undefined || end === undefined) return { segs: pl.segments, offset: 0 };
  const segs = pl.segments.filter((s) => s.start + s.duration > start && s.start < end);
  return { segs, offset: segs[0]?.start ?? 0 };
}
