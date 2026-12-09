// Servidor HTTP de teste: /cors/* envia CORS, /nocors/* não envia (força o uso do proxy). Suporta Range.
import { createServer } from "node:http";
import { createReadStream, statSync, existsSync } from "node:fs";
import { join, extname, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");
const types = { ".mp4": "video/mp4", ".webm": "video/webm", ".mp3": "audio/mpeg", ".wav": "audio/wav", ".m3u8": "application/vnd.apple.mpegurl", ".ts": "video/mp2t", ".html": "text/html" };

export function startFixtureServer(port = 8099) {
  const srv = createServer((req, res) => {
    const u = new URL(req.url, "http://x");
    const cors = u.pathname.startsWith("/cors/");
    const rel = u.pathname.replace(/^\/(no)?cors\//, "");
    if (rel === "page.html") { res.writeHead(200, { "Content-Type": "text/html" }); res.end("<html></html>"); return; }
    const file = join(root, rel);
    if (!file.startsWith(root) || !existsSync(file)) { res.writeHead(404); res.end(); return; }
    const size = statSync(file).size;
    const headers = { "Content-Type": types[extname(file)] ?? "application/octet-stream", "Accept-Ranges": "bytes" };
    if (cors) headers["Access-Control-Allow-Origin"] = "*";
    const m = req.headers.range?.match(/bytes=(\d+)-(\d*)/);
    if (m) {
      const s = Number(m[1]), e = Math.min(size - 1, m[2] ? Number(m[2]) : size - 1);
      res.writeHead(206, { ...headers, "Content-Range": `bytes ${s}-${e}/${size}`, "Content-Length": e - s + 1 });
      createReadStream(file, { start: s, end: e }).pipe(res);
    } else {
      res.writeHead(200, { ...headers, "Content-Length": size });
      createReadStream(file).pipe(res);
    }
  });
  return new Promise((r) => srv.listen(port, "127.0.0.1", () => r(srv)));
}
