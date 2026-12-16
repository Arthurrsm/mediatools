import {
  Link2, Video, AudioLines, Captions, Image as ImageIcon, ScanSearch, Scissors, RefreshCw,
  Minimize2, SplitSquareHorizontal, Expand, Film, Gauge, VolumeX, Images, Crop, Stamp,
  Combine, Volume2, Pause, Headphones, Waves, Mic2, BellRing, Sparkles, PencilLine,
  LayoutTemplate, Palette, Clapperboard, type LucideIcon,
} from "lucide-react";

const map: Record<string, LucideIcon> = {
  link: Link2, video: Video, audio: AudioLines, subtitles: Captions, image: ImageIcon,
  analyze: ScanSearch, scissors: Scissors, convert: RefreshCw, compress: Minimize2,
  split: SplitSquareHorizontal, resize: Expand, gif: Film, speed: Gauge, mute: VolumeX,
  frames: Images, crop: Crop, watermark: Stamp, merge: Combine, volume: Volume2,
  silence: Pause, channels: Headphones, noise: Waves, vocal: Mic2, ringtone: BellRing,
  sparkles: Sparkles, edit: PencilLine, thumbnail: LayoutTemplate, editor: Palette, clapper: Clapperboard,
};

export function Icon({ name, className, size = 20 }: { name: string; className?: string; size?: number }) {
  const C = map[name] ?? Sparkles;
  return <C className={className} size={size} aria-hidden="true" />;
}
