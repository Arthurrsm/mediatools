import {
  Link2, Video, AudioLines, Captions, Image as ImageIcon, ScanSearch, Scissors, RefreshCw,
  Minimize2, SplitSquareHorizontal, Expand, Film, Gauge, VolumeX, Images, Crop, Stamp,
  Combine, Volume2, Pause, Headphones, Waves, Mic2, BellRing, Sparkles, PencilLine,
  LayoutTemplate, Palette, Clapperboard, FileOutput, Files, Hash, Replace, CaseSensitive, ArrowLeftRight,
  Type, Baseline, CopyX, ArrowDownAZ, Eraser, ListOrdered, Diff, Pilcrow, Binary, Radio, Code, Lock, Landmark,
  SpellCheck, Braces, QrCode, ScanLine, Barcode, KeyRound, IdCard, Building, BadgeCheck, UserRound, CreditCard,
  Dices, FingerprintPattern, MessageCircle, Percent, Calculator, Cake, CalendarDays, Clock, Scale, TrendingUp,
  Ruler, MapPin, Coins, Timer, NotebookPen, type LucideIcon,
} from "lucide-react";

const map: Record<string, LucideIcon> = {
  link: Link2, video: Video, audio: AudioLines, subtitles: Captions, image: ImageIcon,
  analyze: ScanSearch, scissors: Scissors, convert: RefreshCw, compress: Minimize2,
  split: SplitSquareHorizontal, resize: Expand, gif: Film, speed: Gauge, mute: VolumeX,
  frames: Images, crop: Crop, watermark: Stamp, merge: Combine, volume: Volume2,
  silence: Pause, channels: Headphones, noise: Waves, vocal: Mic2, ringtone: BellRing,
  sparkles: Sparkles, edit: PencilLine, thumbnail: LayoutTemplate, editor: Palette, clapper: Clapperboard,
  fileconvert: FileOutput, pages: Files, counter: Hash, replace: Replace, case: CaseSensitive, reverse: ArrowLeftRight,
  flip: Type, fancy: Baseline, accent: SpellCheck, dedupe: CopyX, sort: ArrowDownAZ, eraser: Eraser, lines: ListOrdered,
  diff: Diff, paragraph: Pilcrow, binary: Binary, morse: Radio, code: Code, hash: Hash, lock: Lock, roman: Landmark,
  spell: SpellCheck, braces: Braces, qr: QrCode, scan: ScanLine, barcode: Barcode, key: KeyRound, idcard: IdCard,
  building: Building, check: BadgeCheck, user: UserRound, card: CreditCard, dice: Dices, fingerprint: FingerprintPattern,
  chat: MessageCircle, palette: Palette, percent: Percent, calculator: Calculator, cake: Cake, calendar: CalendarDays,
  clock: Clock, scale: Scale, trending: TrendingUp, ruler: Ruler, mappin: MapPin, coins: Coins, timer: Timer, notepad: NotebookPen,
};

export function Icon({ name, className, size = 20 }: { name: string; className?: string; size?: number }) {
  const C = map[name] ?? Sparkles;
  return <C className={className} size={size} aria-hidden="true" />;
}
