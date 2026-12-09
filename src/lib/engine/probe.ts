/** Análise de mídia com FFprobe (dentro do FFmpeg.wasm). */
import { engine } from "./engine";
import { AppError } from "@/lib/errors";

export interface ProbeStream {
  index: number;
  codec_type: "video" | "audio" | "subtitle" | "data" | "attachment" | string;
  codec_name?: string;
  codec_long_name?: string;
  profile?: string;
  width?: number;
  height?: number;
  pix_fmt?: string;
  r_frame_rate?: string;
  avg_frame_rate?: string;
  sample_rate?: string;
  channels?: number;
  channel_layout?: string;
  bit_rate?: string;
  duration?: string;
  nb_frames?: string;
  display_aspect_ratio?: string;
  color_space?: string;
  field_order?: string;
  bits_per_raw_sample?: string;
  sample_fmt?: string;
  disposition?: Record<string, number>;
  tags?: Record<string, string>;
  side_data_list?: { rotation?: number; side_data_type?: string }[];
}

export interface ProbeResult {
  format: {
    filename?: string;
    format_name?: string;
    format_long_name?: string;
    duration?: string;
    size?: string;
    bit_rate?: string;
    nb_streams?: number;
    tags?: Record<string, string>;
  };
  streams: ProbeStream[];
  chapters?: { start_time: string; end_time: string; tags?: Record<string, string> }[];
}

export async function probe(file: Blob, name: string): Promise<ProbeResult> {
  const { files } = await engine.run({
    label: "Analisando arquivo",
    inputs: [{ data: file, name }],
    probe: true,
    outputs: ["probe.json"],
    args: ({ inputs, out }) => [
      "-v", "error", "-print_format", "json", "-show_format", "-show_streams", "-show_chapters",
      inputs[0], "-o", `${out}/probe.json`,
    ],
  });
  if (!files[0]) throw new AppError("Não foi possível analisar o arquivo.");
  const text = await files[0].blob.text();
  try {
    const data = JSON.parse(text) as ProbeResult;
    data.streams ??= [];
    data.format ??= {};
    return data;
  } catch {
    throw new AppError("O arquivo não pôde ser interpretado como mídia.");
  }
}

export function parseRate(r?: string): number | undefined {
  if (!r) return undefined;
  const [a, b] = r.split("/").map(Number);
  if (!b) return a || undefined;
  const v = a / b;
  return Number.isFinite(v) && v > 0 ? v : undefined;
}

/** Resumo prático usado pelas ferramentas */
export interface MediaSummary {
  duration: number;
  hasVideo: boolean;
  hasAudio: boolean;
  width?: number;
  height?: number;
  fps?: number;
  videoCodec?: string;
  audioCodec?: string;
  audioChannels?: number;
  sampleRate?: number;
  rotation?: number;
  subtitleStreams: ProbeStream[];
  raw: ProbeResult;
}

export function summarize(p: ProbeResult): MediaSummary {
  const v = p.streams.find((s) => s.codec_type === "video" && !s.disposition?.attached_pic);
  const a = p.streams.find((s) => s.codec_type === "audio");
  const rot = v?.side_data_list?.find((d) => typeof d.rotation === "number")?.rotation ?? (v?.tags?.rotate ? Number(v.tags.rotate) : 0);
  let width = v?.width, height = v?.height;
  if (rot && Math.abs(rot) % 180 === 90) [width, height] = [height, width];
  const duration = Number(p.format.duration) || Number(v?.duration) || Number(a?.duration) || 0;
  return {
    duration,
    hasVideo: !!v,
    hasAudio: !!a,
    width, height,
    fps: parseRate(v?.avg_frame_rate) ?? parseRate(v?.r_frame_rate),
    videoCodec: v?.codec_name,
    audioCodec: a?.codec_name,
    audioChannels: a?.channels,
    sampleRate: a?.sample_rate ? Number(a.sample_rate) : undefined,
    rotation: rot || 0,
    subtitleStreams: p.streams.filter((s) => s.codec_type === "subtitle"),
    raw: p,
  };
}
