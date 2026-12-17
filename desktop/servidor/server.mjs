// MediaTools Local: o site MediaTools + yt-dlp e FFmpeg nativos nas ferramentas de link, só na sua máquina.
// Uso pessoal: o servidor escuta apenas em 127.0.0.1 (não fica acessível na rede).
import http from "node:http";
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, createReadStream, statSync, rmSync, existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";

const ROOT = dirname(fileURLToPath(import.meta.url));
const MT = join(ROOT, "mt"); // MediaTools estático (gerado por scripts/build-mediatools.mjs), servido na raiz
const HOST = "127.0.0.1";
const PORT = Number(process.env.PORT) || 5178;
const isWin = process.platform === "win32";

// Usa os executáveis da pasta ./bin se existirem; senão, os do PATH.
const localBin = (name) => join(ROOT, "bin", isWin ? `${name}.exe` : name);
const tool = (name) => (existsSync(localBin(name)) ? localBin(name) : name);
const YTDLP = tool("yt-dlp"), FFMPEG = tool("ffmpeg");
const ffmpegLocation = existsSync(localBin("ffmpeg")) ? ["--ffmpeg-location", join(ROOT, "bin")] : [];
// No Windows, usa os certificados do sistema em vez da lista embutida no yt-dlp.exe:
// resolve CERTIFICATE_VERIFY_FAILED com antivírus que inspecionam HTTPS ou proxies de rede,
// sem desligar a verificação de segurança.
const certArgs = isWin && process.env.MEDIATOOLS_CERTIFI !== "1" ? ["--compat-options", "no-certifi"] : [];
// O YouTube exige um runtime JavaScript para liberar os formatos (yt-dlp-ejs). Usa o próprio Node
// que está rodando este servidor; se o Deno estiver instalado, o yt-dlp também o usa.
const jsArgs = ["--js-runtimes", `node:${process.execPath}`];

// ── Cookies (opcionais) ─────────────────────────────────────────────────────
// Só usados quando um site recusa o acesso sem login (ex.: verificação anti-robô do YouTube) e o
// usuário escolheu adicioná-los. Ficam na pasta de dados do aplicativo, nunca saem do computador.
const DATA = process.env.MT_DATA || join(ROOT, "dados");
const COOKIE_FILE = join(DATA, "cookies.txt");
const COOKIE_CFG = join(DATA, "cookies.json");
const BROWSERS = ["firefox", "chrome", "edge", "brave", "opera", "vivaldi", "chromium", "whale"];
function cookieCfg() {
  try { const c = JSON.parse(readFileSync(COOKIE_CFG, "utf8")); if (c.mode === "file" && existsSync(COOKIE_FILE)) return c; if (c.mode === "browser" && BROWSERS.includes(c.browser)) return c; } catch { /* sem configuração */ }
  return { mode: "none" };
}
function cookieArgs() {
  const c = cookieCfg();
  return c.mode === "file" ? ["--cookies", COOKIE_FILE] : c.mode === "browser" ? ["--cookies-from-browser", c.browser] : [];
}
/** Aceita cookies.txt (formato Netscape) ou o JSON exportado por extensões (Cookie-Editor, EditThisCookie). */
function toNetscape(text) {
  const t = String(text || "").replace(/^\uFEFF/, "").trim();
  if (t.startsWith("[") || t.startsWith("{")) {
    let arr; try { arr = JSON.parse(t); } catch { return null; }
    if (!Array.isArray(arr)) arr = arr.cookies;
    if (!Array.isArray(arr)) return null;
    const lines = arr.filter((c) => c && c.name !== undefined && c.domain).map((c) => {
      const dom = String(c.domain), exp = Math.round(Number(c.expirationDate ?? c.expires ?? 0)) || 0;
      return [c.httpOnly ? `#HttpOnly_${dom}` : dom, dom.startsWith(".") ? "TRUE" : "FALSE", c.path || "/", c.secure ? "TRUE" : "FALSE", exp > 0 ? exp : 0, c.name, c.value ?? ""].join("\t");
    });
    return lines.length ? `# Netscape HTTP Cookie File\n${lines.join("\n")}\n` : null;
  }
  const ok = t.split(/\r?\n/).filter((l) => l && (!l.startsWith("#") || l.startsWith("#HttpOnly_"))).filter((l) => l.split("\t").length >= 7);
  return ok.length ? `# Netscape HTTP Cookie File\n${ok.join("\n")}\n` : null;
}
function cookieStatus() {
  const c = cookieCfg();
  let count = 0; if (c.mode === "file") try { count = readFileSync(COOKIE_FILE, "utf8").split("\n").filter((l) => l.includes("\t")).length; } catch { /* ignora */ }
  return { mode: c.mode, browser: c.browser, count, updated: c.updated };
}
function saveCookies(b) {
  mkdirSync(DATA, { recursive: true });
  preferCookies = false;
  if (b?.mode === "none") { rmSync(COOKIE_FILE, { force: true }); rmSync(COOKIE_CFG, { force: true }); return [200, cookieStatus()]; }
  if (b?.mode === "browser") {
    if (!BROWSERS.includes(b.browser)) return [400, { error: "Navegador inválido." }];
    rmSync(COOKIE_FILE, { force: true });
    writeFileSync(COOKIE_CFG, JSON.stringify({ mode: "browser", browser: b.browser, updated: Date.now() }));
    return [200, cookieStatus()];
  }
  if (b?.mode === "file") {
    const txt = toNetscape(b.text);
    if (!txt) return [400, { error: "Não reconheci os cookies. Use o arquivo cookies.txt (formato Netscape) ou o JSON exportado por uma extensão como \"Get cookies.txt LOCALLY\" ou \"Cookie-Editor\"." }];
    writeFileSync(COOKIE_FILE, txt, { mode: 0o600 });
    writeFileSync(COOKIE_CFG, JSON.stringify({ mode: "file", updated: Date.now() }));
    return [200, cookieStatus()];
  }
  return [400, { error: "Pedido inválido." }];
}

/** Executa um programa (sem shell: argumentos nunca são interpretados como comandos). */
function run(cmd, args) {
  return new Promise((resolve) => {
    let out = "", err = "";
    let p;
    try { p = spawn(cmd, args, { windowsHide: true }); } catch (e) { return resolve({ code: -1, out, err: String(e) }); }
    p.stdout.on("data", (c) => { out += c; });
    p.stderr.on("data", (c) => { err = (err + c).slice(-20000); });
    p.on("error", (e) => resolve({ code: -1, out, err: err + e.message }));
    p.on("close", (code) => resolve({ code, out, err }));
  });
}

// ── Atualização do yt-dlp a cada abertura do aplicativo ─────────────────────
// Os sites mudam com frequência e o yt-dlp acompanha. Downloads e análises esperam a atualização terminar
// (no Windows o yt-dlp.exe não pode ser trocado enquanto está em uso).
const ytdlpUpd = { state: "idle", version: "", message: "", at: 0 };
let ytdlpReady = Promise.resolve();
function updateYtdlpOnStart() {
  if (process.env.MT_YTDLP_AUTOUPDATE === "0" || !existsSync(localBin("yt-dlp"))) return;
  Object.assign(ytdlpUpd, { state: "updating", message: "Atualizando o yt-dlp…", at: Date.now() });
  ytdlpReady = (async () => {
    const timeout = new Promise((r) => setTimeout(() => r({ code: -2, out: "", err: "tempo esgotado" }), 120000));
    const r = await Promise.race([run(YTDLP, ["-U", ...certArgs]), timeout]);
    const text = `${r.out}\n${r.err}`;
    const ver = (await run(YTDLP, ["--version"])).out.trim();
    const updated = /Updated yt-dlp to|Updating to/i.test(text);
    if (r.code === 0 || /up to date/i.test(text)) Object.assign(ytdlpUpd, { state: "done", version: ver, message: updated ? `yt-dlp atualizado para a versão ${ver}.` : `yt-dlp já está na versão mais recente (${ver}).` });
    else Object.assign(ytdlpUpd, { state: "error", version: ver, message: `Não foi possível atualizar o yt-dlp agora (versão atual: ${ver || "desconhecida"}). Os downloads continuam funcionando.` });
    ytdlpUpd.at = Date.now();
    console.log(`[yt-dlp -U] ${text.trim().split(/\r?\n/).slice(-2).join(" | ")}`);
  })();
}

function checkUrl(raw) {
  try {
    const u = new URL(String(raw || "").trim());
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u.toString();
  } catch { return null; }
}

// O YouTube às vezes recusa pedidos de um IP com "Sign in to confirm you're not a bot … use --cookies".
// Não é preciso cookie: tentar com outros clientes do YouTube costuma liberar. Sem login, sem cookies.
const BOT_CHECK = /not a bot|cookies-from-browser|--cookies|Sign in to confirm|confirme que você não é um robô|login required|requires authentication|rate-limit reached/i;
// Os clientes "tv*" dependem do player JS da página; quando o YouTube bloqueia, eles falham com
// "No player URL available". Por isso ficam por último, e esse erro também leva à próxima tentativa.
const YT_CLIENTS = [null, "web_safari,mweb", "android_vr,web_embedded", "visionos,ios", "tv_simply,tv", "cookies"];
const PLAYER_ERR = /No player URL available|Cannot identify player|Failed to extract any player response|Requested format is not available|nsig extraction failed|Signature extraction failed/i;
/** Erro que vale tentar com outro cliente/cookies (bloqueio, login ou player indisponível). */
const retryable = (t) => BOT_CHECK.test(t) || PLAYER_ERR.test(t);
const COOKIES = YT_CLIENTS.indexOf("cookies");
/** Argumentos de cada tentativa: clientes alternativos do YouTube e, por último, os cookies (se o usuário os adicionou). */
const clientArgs = (i) => (i === COOKIES ? cookieArgs() : YT_CLIENTS[i] ? ["--extractor-args", `youtube:player_client=${YT_CLIENTS[i]}`] : []);
const isYoutube = (u) => { try { return /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/i.test(new URL(u).hostname); } catch { return false; } };
/** Cliente que funcionou na última vez (as informações e o download usam o mesmo). */
let goodClient = 0;
/** Os cookies já liberaram um download nesta sessão: passam a ser tentados primeiro. */
let preferCookies = false;
const hasCookies = () => cookieCfg().mode !== "none";
const clientOrder = (youtube = true) => (youtube ? [...(preferCookies ? [COOKIES] : []), goodClient, ...YT_CLIENTS.keys()] : preferCookies ? [COOKIES, 0] : [0, COOKIES])
  .filter((v, i, a) => a.indexOf(v) === i && (v !== COOKIES || hasCookies()));

const botMessage = () => (hasCookies()
  ? "O site recusou o acesso mesmo com os cookies adicionados (verificação anti-robô ou login). Os cookies podem ter expirado: exporte de novo, com a conta conectada no navegador, e substitua abaixo. Se usar VPN ou proxy, desligue e tente de novo."
  : "O site recusou o acesso sem login (verificação anti-robô). O MediaTools já tentou outros modos de acesso sem cookies. Você pode adicionar os cookies do seu navegador abaixo para liberar, ou esperar alguns minutos e tentar de novo (desligue VPN/proxy, se houver).");

function lastError(text) {
  if (BOT_CHECK.test(text)) return botMessage();
  if (PLAYER_ERR.test(text)) return hasCookies()
    ? "O YouTube não liberou o vídeo nem com os cookies adicionados (o player do vídeo não foi entregue). Os cookies podem ter expirado: exporte de novo e substitua abaixo. Também ajuda usar Ajuda → Atualizar o yt-dlp agora (o menu aparece com Alt)."
    : "O YouTube não liberou o vídeo sem login: nenhum dos modos de acesso recebeu o player do vídeo (geralmente é um bloqueio temporário à sua internet ou uma mudança recente no YouTube). Adicione os cookies do navegador abaixo, ou use Ajuda → Atualizar o yt-dlp agora (o menu aparece com Alt) e tente de novo.";
  if (/CERTIFICATE_VERIFY_FAILED/.test(text)) {
    return "Erro de certificado HTTPS. Geralmente é causado por antivírus com verificação de HTTPS, proxy da rede ou relógio do Windows errado. Veja a seção “Erro de certificado” no README.";
  }
  const lines = String(text).split(/\r?\n/).filter((l) => /ERROR|error|Invalid|No such|not found/i.test(l));
  return (lines.pop() || String(text).trim().split(/\r?\n/).pop() || "Erro desconhecido.").replace(/^ERROR:\s*/, "");
}

const parseTime = (s) => { const m = /(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(s); return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null; };

// ── Jobs (downloads e extrações rodando em segundo plano) ───────────────────
const jobs = new Map();

function newJob() {
  const dir = mkdtempSync(join(tmpdir(), "ferramentas-"));
  const job = { id: randomUUID(), dir, outDir: dir, status: "running", percent: 0, stage: "Iniciando…", speed: "", eta: "", files: [], error: null, log: [], proc: null };
  jobs.set(job.id, job);
  return job;
}
function killTree(proc) {
  if (!proc || proc.exitCode !== null) return;
  if (isWin) spawn("taskkill", ["/pid", String(proc.pid), "/T", "/F"], { windowsHide: true });
  else proc.kill("SIGTERM");
}
function cleanupJob(job, delayMs = 0) {
  setTimeout(() => { try { rmSync(job.dir, { recursive: true, force: true }); } catch { /* ignora */ } jobs.delete(job.id); }, delayMs);
}
function failJob(job, message) { if (job.status !== "running") return; job.status = "error"; job.error = message; cleanupJob(job, 60_000); }
function finishJob(job, files) { job.files = files; job.percent = 100; job.stage = "Pronto"; job.status = "done"; cleanupJob(job, 30 * 60_000); }

/** Roda um processo ligado ao job, repassando cada linha de saída para onLine. Resolve com o código de saída. */
function runInJob(job, cmd, args, onLine) {
  return new Promise((resolve) => {
    if (job.status !== "running") return resolve(-2);
    let proc;
    try { proc = spawn(cmd, args, { windowsHide: true }); } catch (e) { job.log.push(String(e)); return resolve(-1); }
    job.proc = proc;
    let buf = "";
    const feed = (c) => {
      buf += c.toString(); const parts = buf.split(/\r?\n|\r/); buf = parts.pop();
      for (const l of parts) if (l.trim()) { job.log.push(l); if (job.log.length > 300) job.log.shift(); onLine?.(l); }
    };
    proc.stdout.on("data", feed); proc.stderr.on("data", feed);
    proc.on("error", (e) => { job.log.push(e.message); resolve(-1); });
    proc.on("close", (code) => resolve(code));
  });
}

/** Progresso do FFmpeg pela linha "time=" em relação à duração esperada. */
const ffmpegProgress = (job, total, stage) => (line) => {
  const i = line.indexOf("time="); if (i < 0 || !total) return;
  const t = parseTime(line.slice(i)); if (t !== null) { job.percent = Math.min(99, (t / total) * 100); job.stage = stage; }
};

function listOutputs(dir) {
  return readdirSync(dir, { withFileTypes: true }).filter((d) => d.isFile() && !/\.(part|ytdl|temp)$/.test(d.name))
    .map((d) => ({ name: d.name, size: statSync(join(dir, d.name)).size }));
}

// ── Download pelo yt-dlp (Vídeo por link / Recortar por link) ────────────────────────────────────────────────────────
function downloadArgs({ url, start, end, quality, container }, dir, client = 0) {
  const args = ["--no-playlist", "--newline", "--no-warnings", "--no-mtime", ...certArgs, ...jsArgs, ...clientArgs(client), ...ffmpegLocation,
    "--progress-template", "download:PROG %(progress._percent_str)s|%(progress._speed_str)s|%(progress._eta_str)s",
    "-o", join(dir, "%(title).120B.%(ext)s")];
  if (Number.isFinite(start) && Number.isFinite(end)) args.push("--download-sections", `*${start}-${end}`, "--force-keyframes-at-cuts");
  if (quality === "audio") {
    args.push("-f", "ba/b", "-x", "--audio-format", container === "m4a" ? "m4a" : "mp3", "--audio-quality", "0");
  } else {
    const h = quality === "best" ? null : Number(quality);
    const res = h ? `res:${h}` : "res";
    // --remux-video garante o contêiner pedido também quando a fonte é um arquivo único
    if (container === "webm") args.push("-f", "bv*+ba/b", "-S", `${res},ext:webm:webm`, "--merge-output-format", "webm");
    else if (container === "mkv") args.push("-f", "bv*+ba/b", "-S", res, "--merge-output-format", "mkv", "--remux-video", "mkv");
    else args.push("-f", "bv*+ba/b", "-S", `${res},ext:mp4:m4a`, "--merge-output-format", "mp4", "--remux-video", "mp4");
  }
  args.push(url);
  return args;
}

function startDownload(opts) {
  const job = newJob();
  runDownload(job, opts).catch((e) => failJob(job, String(e?.message || e)));
  return job;
}
async function runDownload(job, opts) {
  const segLen = Number.isFinite(opts.start) && Number.isFinite(opts.end) ? opts.end - opts.start : null;
  const toFfmpeg = ffmpegProgress(job, segLen, "Baixando e recortando");
  if (ytdlpUpd.state === "updating") job.stage = "Aguardando a atualização do yt-dlp…";
  await ytdlpReady;
  const order = clientOrder(isYoutube(opts.url));
  let code = -1;
  for (const [n, client] of order.entries()) {
    if (n > 0) { job.stage = client === COOKIES ? "Acesso recusado; tentando com os seus cookies…" : "O YouTube recusou o acesso; tentando outro modo…"; job.log.push(`[MediaTools] nova tentativa: ${YT_CLIENTS[client]}`); }
    const from = job.log.length;
    code = await runInJob(job, YTDLP, downloadArgs(opts, job.dir, client), (line) => {
      if (line.startsWith("PROG ")) {
        const [p, speed, eta] = line.slice(5).split("|");
        const pc = parseFloat(p); if (Number.isFinite(pc)) job.percent = Math.min(99, pc);
        job.speed = speed?.trim() ?? ""; job.eta = eta?.trim() ?? ""; job.stage = "Baixando";
      } else if (/^\[Merger\]/.test(line)) job.stage = "Juntando áudio e vídeo";
      else if (/^\[ExtractAudio\]/.test(line)) job.stage = "Convertendo áudio";
      else if (/^\[info\].*Downloading/.test(line)) job.stage = "Preparando";
      else toFfmpeg(line);
    });
    if (job.status !== "running") return;
    if (code === 0) { if (client === COOKIES) preferCookies = true; else if (order.length > 1 && isYoutube(opts.url)) goodClient = client; break; }
    if (code === -1 || !retryable(job.log.slice(from).join("\n"))) break;
  }
  if (code === -1) return failJob(job, "Não foi possível executar o yt-dlp. Veja o README.");
  if (code !== 0) { const all = job.log.join("\n"); job.needsCookies = retryable(all); return failJob(job, lastError(all)); }
  const files = listOutputs(job.dir).sort((a, b) => b.size - a.size).slice(0, 1);
  if (!files.length) return failJob(job, "O download terminou, mas nenhum arquivo foi gerado.");
  finishJob(job, files);
}

// ── HTTP ────────────────────────────────────────────────────────────────────
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".mp4": "video/mp4", ".mkv": "video/x-matroska", ".webm": "video/webm", ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".svg": "image/svg+xml", ".ico": "image/x-icon",
  ".wasm": "application/wasm", ".mjs": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".txt": "text/plain; charset=utf-8",
  ".woff2": "font/woff2", ".woff": "font/woff", ".map": "application/json; charset=utf-8", ".gif": "image/gif", ".avif": "image/avif" };

/** Serve um arquivo de `root` sem nunca sair dessa pasta. Pastas servem o index.html. */
function serveStatic(req, res, root, rel) {
  let parts;
  try { parts = decodeURIComponent(rel).split("/").filter(Boolean); } catch { return false; }
  if (parts.some((p) => p === ".." || p.startsWith(".") || /[\\:\0]/.test(p))) return false;
  let path = join(root, ...parts);
  let st = existsSync(path) ? statSync(path) : null;
  if (st?.isDirectory()) { path = join(path, "index.html"); st = existsSync(path) ? statSync(path) : null; }
  if (!st?.isFile() && !extname(path) && existsSync(path + ".html")) { path += ".html"; st = statSync(path); }
  if (!st?.isFile()) return false;
  const immutable = rel.startsWith("_next/static/") || rel.startsWith("vendor/");
  res.writeHead(200, {
    "content-type": MIME[extname(path).toLowerCase()] || "application/octet-stream", "content-length": st.size,
    "cache-control": immutable ? "public, max-age=31536000, immutable" : "no-cache", "x-content-type-options": "nosniff",
  });
  if (req.method === "HEAD") { res.end(); return true; }
  createReadStream(path).pipe(res);
  return true;
}

// ── Links diretos nas ferramentas do MediaTools (/api/link/*) ──────────────
// No site público essas rotas rodam na Vercel; aqui o próprio servidor local responde.
const SITES_FOR_YTDLP = /(^|\.)(youtube\.com|youtu\.be|vimeo\.com|tiktok\.com|instagram\.com|facebook\.com|twitch\.tv|x\.com|twitter\.com)$/i;
async function fetchFollow(url, init = {}, timeoutMs = 15000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try { return await fetch(url, { redirect: "follow", ...init, signal: ctrl.signal, headers: { "user-agent": "Mozilla/5.0 (FerramentasLocais)", ...(init.headers || {}) } }); }
  finally { clearTimeout(t); }
}
async function linkInfo(raw) {
  const url = checkUrl(raw);
  if (!url) return [400, { error: "Link inválido. Use um endereço http:// ou https://." }];
  const host = new URL(url).hostname;
  if (SITES_FOR_YTDLP.test(host)) return ytdlpInfo(url);
  let r;
  try { r = await fetchFollow(url, { headers: { range: "bytes=0-0" } }); } catch (e) { return [502, { error: e.name === "AbortError" ? "O servidor do link demorou demais para responder." : "Não foi possível acessar o link." }]; }
  r.body?.cancel().catch(() => {});
  if (r.status >= 400) return [400, { error: `O servidor do link respondeu com erro ${r.status}.` }];
  const final = new URL(r.url || url);
  const ct = (r.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  const total = r.headers.get("content-range")?.match(/\/(\d+)$/)?.[1];
  const size = total ? Number(total) : Number(r.headers.get("content-length")) || undefined;
  const isHls = /mpegurl/.test(ct) || /\.m3u8$/i.test(final.pathname);
  const ext = final.pathname.match(/\.(mp4|webm|mkv|mov|mp3|m4a|ogg|wav|flac|ts)$/i)?.[1]?.toLowerCase();
  const kind = isHls ? "hls" : ct.startsWith("video/") ? "video" : ct.startsWith("audio/") ? "audio"
    : ext && /octet-stream|binary/.test(ct) ? (/mp3|m4a|ogg|wav|flac/.test(ext) ? "audio" : "video") : ct.startsWith("text/html") ? "page" : "unknown";
  const info = { url: final.toString(), platform: "other", kind, contentType: ct, size, acceptRanges: r.status === 206 || r.headers.get("accept-ranges") === "bytes",
    cors: false, proxyAllowed: true, downloadable: ["video", "audio", "hls"].includes(kind), title: decodeURIComponent(final.pathname.split("/").pop() || final.hostname) };
  // Página da web (ou tipo desconhecido): o yt-dlp tenta achar o vídeo (funciona com milhares de sites)
  if (kind === "page" || kind === "unknown") {
    const [st, yt] = await ytdlpInfo(url);
    if (st === 200) return [st, yt];
    info.reason = kind === "page" ? `Este link é uma página da web e o yt-dlp não encontrou vídeo nela: ${yt.error}` : `O link não parece ser um arquivo de mídia (tipo: ${ct || "desconhecido"}).`;
  }
  return [200, info];
}
/** Informações pelo yt-dlp, no formato que a ferramenta de link do MediaTools entende (kind "ytdlp"). */
async function ytdlpInfo(url) {
  await ytdlpReady;
  let r, errs = "";
  for (const client of clientOrder(isYoutube(url))) {
    r = await run(YTDLP, ["-J", "--no-playlist", "--no-warnings", ...certArgs, ...jsArgs, ...clientArgs(client), url]);
    if (r.code === 0) { if (client === COOKIES) preferCookies = true; else if (isYoutube(url)) goodClient = client; break; }
    errs += `\n${r.err}`;
    if (r.code === -1 || !retryable(r.err)) break;
    console.log(`[yt-dlp] acesso recusado pelo site; tentando outro modo (${YT_CLIENTS[client] ?? "padrão"} falhou)`);
  }
  if (r.code === -1) return [500, { error: "O yt-dlp não foi encontrado. Rode o instalador de novo." }];
  if (r.code !== 0) return [422, { error: lastError(errs), needsCookies: retryable(errs) }];
  let j; try { j = JSON.parse(r.out); } catch { return [500, { error: "Resposta inesperada do yt-dlp." }]; }
  const heights = [...new Set((j.formats || []).filter((f) => f.vcodec && f.vcodec !== "none" && f.height).map((f) => f.height))].sort((a, b) => b - a);
  const yt = j.extractor_key === "Youtube";
  return [200, {
    url: j.webpage_url || url, kind: "ytdlp", platform: yt ? "youtube" : j.extractor_key === "Vimeo" ? "vimeo" : "other", videoId: yt ? j.id : undefined,
    downloadable: true, title: j.title, author: j.uploader || j.channel, duration: j.duration, thumbnail: j.thumbnail,
    extractor: j.extractor_key, heights, hasVideo: heights.length > 0 || j.vcodec !== "none",
  }];
}

async function linkProxy(req, res, raw) {
  const url = checkUrl(raw);
  if (!url) return send(res, 400, { error: "Link inválido." });
  let r;
  try { r = await fetchFollow(url, { headers: req.headers.range ? { range: req.headers.range } : {} }, 30000); }
  catch { return send(res, 502, { error: "Não foi possível acessar o link." }); }
  if (r.status >= 400) { r.body?.cancel().catch(() => {}); return send(res, 502, { error: `A origem respondeu com erro ${r.status}.` }); }
  const headers = { "content-type": r.headers.get("content-type") || "application/octet-stream", "cache-control": "no-store", "x-content-type-options": "nosniff", "x-final-url": r.url || url };
  for (const h of ["content-range", "content-length", "accept-ranges"]) if (r.headers.get(h)) headers[h] = r.headers.get(h);
  res.writeHead(r.status, headers);
  if (!r.body) return res.end();
  const { Readable } = await import("node:stream");
  Readable.fromWeb(r.body).on("error", () => res.destroy()).pipe(res);
}

function send(res, status, body, headers = {}) {
  const isObj = typeof body === "object" && !Buffer.isBuffer(body);
  res.writeHead(status, { "content-type": isObj ? "application/json; charset=utf-8" : "text/plain; charset=utf-8", "cache-control": "no-store", ...headers });
  res.end(isObj ? JSON.stringify(body) : body);
}
function readJson(req, limit = 1e5) {
  return new Promise((resolve) => {
    let data = "";
    req.on("data", (c) => { data += c; if (data.length > limit) req.destroy(); });
    req.on("end", () => { try { resolve(JSON.parse(data || "{}")); } catch { resolve(null); } });
  });
}
const num = (v) => (v === null || v === undefined || v === "" ? NaN : Number(v));

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, `http://${HOST}:${PORT}`);
  // Aceita só chamadas da própria página (evita que outros sites abertos no navegador usem o servidor)
  const origin = req.headers.origin;
  if (origin && origin !== `http://${HOST}:${PORT}` && origin !== `http://localhost:${PORT}`) return send(res, 403, { error: "Origem não permitida." });

  // Chamadas à API só da própria página (o navegador envia Sec-Fetch-Site em todo pedido)
  const site = req.headers["sec-fetch-site"];
  if (u.pathname.startsWith("/api/") && site && site !== "same-origin" && site !== "none") return send(res, 403, { error: "Origem não permitida." });

  if ((req.method === "GET" || req.method === "HEAD") && !u.pathname.startsWith("/api/")) {
    if (!existsSync(join(MT, "index.html"))) return send(res, 500, "A pasta mt/ (MediaTools) não foi encontrada. Reinstale o programa.");
    if (serveStatic(req, res, MT, u.pathname.slice(1))) return;
    const nf = join(MT, "404.html");
    return send(res, 404, existsSync(nf) ? readFileSync(nf) : "Não encontrado.", { "content-type": "text/html; charset=utf-8" });
  }

  if (u.pathname === "/api/link/info") {
    const [status, body] = await linkInfo(u.searchParams.get("url"));
    return send(res, status, body);
  }
  if (u.pathname === "/api/ytdlp-status") return send(res, 200, ytdlpUpd);
  if (u.pathname === "/api/cookies") {
    if (req.method === "GET") return send(res, 200, cookieStatus());
    if (req.method === "POST") { const [st, body] = saveCookies(await readJson(req, 5e6)); return send(res, st, body); }
    return send(res, 405, { error: "Método não permitido." });
  }
  if (u.pathname === "/api/link/proxy") return linkProxy(req, res, u.searchParams.get("url"));

  // Desligamento pedido pelo atalho do programa (exige o token que o próprio atalho gerou)
  if (u.pathname === "/api/sair" && req.method === "POST") {
    const token = process.env.MT_TOKEN;
    if (!token || req.headers["x-token"] !== token) return send(res, 403, { error: "Não autorizado." });
    send(res, 200, { ok: true });
    return setTimeout(shutdown, 100);
  }

  if (u.pathname === "/api/check") {
    const [y, f] = await Promise.all([run(YTDLP, ["--version"]), run(FFMPEG, ["-version"])]);
    return send(res, 200, {
      ytdlp: y.code === 0 ? y.out.trim() : null,
      ffmpeg: f.code === 0 ? (f.out.split("\n")[0].match(/version (\S+)/)?.[1] ?? "ok") : null,
    });
  }

  if (u.pathname === "/api/download" && req.method === "POST") {
    const b = await readJson(req);
    const url = checkUrl(b?.url);
    if (!url) return send(res, 400, { error: "Link inválido." });
    const whole = !!b.whole;
    const start = whole ? NaN : num(b.start), end = whole ? NaN : num(b.end);
    if (!whole && !(Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end > start)) return send(res, 400, { error: "Defina um início menor que o fim." });
    const quality = b.quality === "audio" || b.quality === "best" ? b.quality : String(parseInt(b.quality, 10) || "best");
    const container = ["mp4", "mkv", "webm", "mp3", "m4a"].includes(b.container) ? b.container : "mp4";
    return send(res, 200, { id: startDownload({ url, start, end, quality, container }).id });
  }

  if (u.pathname === "/api/job") {
    const job = jobs.get(u.searchParams.get("id") || "");
    if (!job) return send(res, 404, { error: "Tarefa não encontrada." });
    const { id, status, percent, stage, speed, eta, files, error, needsCookies } = job;
    return send(res, 200, { id, status, percent, stage, speed, eta, files, error, needsCookies: !!needsCookies });
  }

  if (u.pathname === "/api/cancel" && req.method === "POST") {
    const job = jobs.get(u.searchParams.get("id") || "");
    if (job && job.status === "running") { job.status = "cancelled"; job.error = "Cancelado."; killTree(job.proc); cleanupJob(job, 15_000); }
    return send(res, 200, { ok: true });
  }

  if (u.pathname === "/api/file") {
    const job = jobs.get(u.searchParams.get("id") || "");
    if (!job || job.status !== "done") return send(res, 404, "Arquivo não encontrado.");
    const wanted = u.searchParams.get("name");
    const f = wanted ? job.files.find((x) => x.name === wanted) : job.files[0]; // só nomes que pertencem ao job
    if (!f) return send(res, 404, "Arquivo não encontrado.");
    const path = join(job.outDir, f.name);
    const ascii = f.name.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "'");
    const inline = u.searchParams.get("inline") === "1";
    res.writeHead(200, {
      "content-type": inline ? MIME[extname(f.name).toLowerCase()] || "application/octet-stream" : "application/octet-stream",
      "content-length": statSync(path).size,
      "cache-control": "no-store",
      ...(inline ? {} : { "content-disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(f.name)}` }),
    });
    return createReadStream(path).pipe(res);
  }

  send(res, 404, "Não encontrado.");
});

server.listen(PORT, HOST, () => {
  updateYtdlpOnStart();
  console.log(`\n  MediaTools Local rodando em http://localhost:${PORT}\n  (Ctrl+C para encerrar)\n`);
});

const shutdown = () => {
  for (const j of jobs.values()) { killTree(j.proc); try { rmSync(j.dir, { recursive: true, force: true }); } catch { /* ignora */ } }
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
