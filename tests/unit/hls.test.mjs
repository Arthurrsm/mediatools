import { test } from "node:test";
import assert from "node:assert/strict";

// hls.ts importa "@/lib/errors" (alias do Next): o teste substitui esse import por uma classe local
const src = (await import("node:fs")).readFileSync(new URL("../../src/lib/link/hls.ts", import.meta.url), "utf8")
  .replace('import { AppError } from "@/lib/errors";', "class AppError extends Error {}");
const fs = await import("node:fs");
const tmp = new URL("./.tmp-hls.ts", import.meta.url);
fs.writeFileSync(tmp, src);
const mod = await import(tmp.href).finally(() => fs.rmSync(tmp, { force: true }));

test("parse de master e media playlist", () => {
  const master = "#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"aud\",NAME=\"pt\",DEFAULT=YES,URI=\"a/pt.m3u8\"\n#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360,AUDIO=\"aud\"\nlow.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=3000000,RESOLUTION=1920x1080,AUDIO=\"aud\"\nhigh/index.m3u8\n";
  const m = mod.parseMaster(master, "https://x.com/v/master.m3u8");
  assert.equal(m.variants[0].height, 1080);
  assert.equal(m.variants[0].uri, "https://x.com/v/high/index.m3u8");
  assert.equal(m.renditions[0].uri, "https://x.com/v/a/pt.m3u8");
  const media = "#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4.0,\ns0.ts\n#EXTINF:4.0,\ns1.ts\n#EXTINF:2.5,\ns2.ts\n#EXT-X-ENDLIST\n";
  const pl = mod.parseMedia(media, "https://x.com/v/high/index.m3u8");
  assert.equal(pl.duration, 10.5);
  assert.equal(pl.encrypted, false);
  assert.equal(mod.segmentsFor(pl, 5, 9).segs.length, 2);
  const enc = mod.parseMedia("#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI=\"k\"\n#EXTINF:4,\na.ts\n", "https://x.com/");
  assert.equal(enc.encrypted, true);
});
