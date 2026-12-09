// Gera mídias de teste reais com o FFmpeg instalado no sistema (necessário apenas para os testes).
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = dirname(fileURLToPath(import.meta.url));
const ff = (...args) => execFileSync("ffmpeg", ["-v", "error", "-y", ...args], { cwd: dir, stdio: "inherit" });

ff("-f", "lavfi", "-i", "testsrc2=size=640x360:rate=30", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=44100", "-t", "12", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", "sample.mp4");
ff("-f", "lavfi", "-i", "testsrc=size=320x240:rate=25", "-f", "lavfi", "-i", "sine=frequency=660", "-t", "6", "-c:v", "libvpx-vp9", "-c:a", "libopus", "sample.webm");
ff("-f", "lavfi", "-i", "sine=f=300:d=3,apad=pad_dur=3", "-f", "lavfi", "-i", "sine=f=500:d=3", "-filter_complex", "[0][1]concat=n=2:v=0:a=1,aformat=channel_layouts=stereo", "-ar", "44100", "speech_silence.wav");
ff("-f", "lavfi", "-i", "sine=f=440:d=10", "-f", "lavfi", "-i", "anoisesrc=d=10:c=pink:a=0.05", "-filter_complex", "[0]volume=0.3[s];[s][1]amix=inputs=2:normalize=0,aformat=channel_layouts=stereo", "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "192k", "noisy.mp3");
// Música estéreo sintética: "voz" centralizada (tom modulado) + instrumentos nas laterais
ff("-f", "lavfi", "-i", "sine=f=220:d=8", "-f", "lavfi", "-i", "sine=f=880:d=8", "-f", "lavfi", "-i", "sine=f=1320:d=8", "-filter_complex",
  "[0]volume=0.4,asplit[c1][c2];[1]volume=0.3[l];[2]volume=0.3[r];[c1][l]amix=inputs=2:normalize=0[L];[c2][r]amix=inputs=2:normalize=0[R];[L][R]join=inputs=2:channel_layout=stereo", "-ar", "44100", "song.wav");
writeFileSync(join(dir, "sub.srt"), "1\n00:00:01,000 --> 00:00:03,000\nOlá mundo\n\n2\n00:00:04,000 --> 00:00:06,500\nSegunda <i>linha</i>\n");
ff("-i", "sample.mp4", "-i", "sub.srt", "-map", "0", "-map", "1", "-c", "copy", "-c:s", "srt", "-metadata:s:s:0", "language=por", "with_subs.mkv");
ff("-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=24", "-t", "4", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-an", "noaudio.mp4");
ff("-f", "lavfi", "-i", "testsrc2=size=800x600", "-frames:v", "1", "image.png");
ff("-i", "image.png", "-q:v", "3", "image.jpg");
(await import("node:fs")).mkdirSync(join(dir, "hls"), { recursive: true });
ff("-i", "sample.mp4", "-c", "copy", "-f", "hls", "-hls_time", "4", "-hls_playlist_type", "vod", "-hls_segment_filename", "hls/seg%02d.ts", "hls/index.m3u8");
console.log("Fixtures geradas em", dir);
