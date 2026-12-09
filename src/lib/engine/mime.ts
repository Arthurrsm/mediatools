const map: Record<string, string> = {
  mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", mkv: "video/x-matroska", webm: "video/webm",
  avi: "video/x-msvideo", flv: "video/x-flv", ts: "video/mp2t", "3gp": "video/3gpp", ogv: "video/ogg", wmv: "video/x-ms-wmv",
  gif: "image/gif", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", bmp: "image/bmp",
  tiff: "image/tiff", tif: "image/tiff", avif: "image/avif", ico: "image/x-icon",
  mp3: "audio/mpeg", wav: "audio/wav", aac: "audio/aac", m4a: "audio/mp4", m4r: "audio/mp4", flac: "audio/flac",
  ogg: "audio/ogg", oga: "audio/ogg", opus: "audio/ogg", wma: "audio/x-ms-wma", aiff: "audio/aiff", ac3: "audio/ac3",
  srt: "application/x-subrip", vtt: "text/vtt", ass: "text/plain", ssa: "text/plain", txt: "text/plain", json: "application/json",
  sbv: "text/plain", lrc: "text/plain",
};
export function mimeForExt(ext: string): string {
  return map[ext.toLowerCase()] ?? "application/octet-stream";
}
