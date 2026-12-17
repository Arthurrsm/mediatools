// MediaTools (aplicativo do Windows): abre o site MediaTools numa janela própria, servido por um
// servidor local (só em 127.0.0.1) que usa o yt-dlp e o FFmpeg que vêm junto com o programa.
const { app, BrowserWindow, Menu, shell, dialog, ipcMain } = require("electron");
const { summarize } = require("./updater.cjs");
const { spawn, execFile } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");

const ICON = path.join(__dirname, "icon.ico");
const SERVER_DIR = app.isPackaged ? path.join(process.resourcesPath, "servidor") : path.join(__dirname, "..", "servidor");
const YTDLP = path.join(SERVER_DIR, "bin", process.platform === "win32" ? "yt-dlp.exe" : "yt-dlp");
const TOKEN = randomUUID();
const PREFERRED_PORT = 5178;

let win = null;
let server = null;
let port = 0;
let quitting = false;
let logStream = null;

function log(...a) {
  const line = `[${new Date().toISOString()}] ${a.join(" ")}\n`;
  try { logStream?.write(line); } catch { /* ignora */ }
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app.whenReady().then(async () => {
    if (await guardUpdateInProgress()) start();
    else app.quit();
  });
}

function freePort(wanted) {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once("error", () => {
      const s2 = net.createServer();
      s2.listen(0, "127.0.0.1", () => { const p = s2.address().port; s2.close(() => resolve(p)); });
    });
    s.listen(wanted, "127.0.0.1", () => s.close(() => resolve(wanted)));
  });
}

function startServer() {
  server = spawn(process.execPath, [path.join(SERVER_DIR, "server.mjs")], {
    cwd: SERVER_DIR,
    // ELECTRON_RUN_AS_NODE faz o executável do programa funcionar como Node.js: roda o servidor e
    // também serve de runtime JavaScript para o yt-dlp (necessário para o YouTube).
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", PORT: String(port), MT_TOKEN: TOKEN, MT_DATA: app.getPath("userData") },
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  server.stdout.on("data", (c) => {
    const t = String(c);
    log("[servidor]", t.trim());
    if (/rodando em/i.test(t)) serverUp?.();
  });
  server.stderr.on("data", (c) => log("[servidor:erro]", String(c).trim()));
  server.on("exit", (code) => {
    log("servidor saiu com código", code);
    server = null;
    if (!quitting && win) {
      dialog.showMessageBox(win, {
        type: "error", title: "MediaTools",
        message: "O servidor interno do MediaTools parou.",
        detail: "Feche e abra o programa de novo. Se continuar, reinstale o MediaTools.",
      });
    }
  });
}

let serverUp = null;
/** Espera o servidor ficar pronto: pelo aviso que ele imprime ao abrir a porta ou por uma página leve.
 *  (Não usa /api/check: ele roda o yt-dlp, que no Windows demora a abrir na primeira vez.) */
function waitReady(timeoutMs = 90000) {
  const t0 = Date.now();
  return new Promise((resolve, reject) => {
    let done = false;
    const ok = () => { if (!done) { done = true; serverUp = null; resolve(); } };
    serverUp = ok;
    const tryOnce = () => {
      if (done) return;
      const req = http.get({ host: "127.0.0.1", port, path: "/icon.svg", timeout: 10000 }, (res) => {
        res.resume();
        if (res.statusCode === 200) ok(); else retry();
      });
      req.on("error", retry);
      req.on("timeout", () => { req.destroy(); });
    };
    const retry = () => {
      if (done) return;
      if (Date.now() - t0 > timeoutMs) return reject(new Error("O servidor interno não respondeu."));
      setTimeout(tryOnce, 250);
    };
    tryOnce();
  });
}

/** Pede ao servidor para sair e espera ele fechar (no máximo ~2,5 s; depois encerra à força). */
function stopServer() {
  if (!server) return Promise.resolve();
  const s = server;
  return new Promise((resolve) => {
    if (s.exitCode !== null) return resolve();
    s.once("exit", () => resolve());
    const req = http.request({ host: "127.0.0.1", port, path: "/api/sair", method: "POST", headers: { "x-token": TOKEN }, timeout: 1500 });
    req.on("error", () => {});
    req.end();
    setTimeout(() => {
      if (s.exitCode !== null) return;
      if (process.platform === "win32") execFile("taskkill", ["/pid", String(s.pid), "/T", "/F"], () => resolve());
      else s.kill("SIGKILL");
      setTimeout(resolve, 1000);
    }, 1500);
  });
}

/** Espera os arquivos do site (pasta mt/) existirem: logo depois de uma atualização o instalador
 *  ainda pode estar copiando. Mostra "Concluindo a instalação…" e tenta por até 3 minutos. */
async function waitForSiteFiles() {
  const index = path.join(SERVER_DIR, "mt", "index.html");
  const t0 = Date.now();
  let shown = false;
  while (!fs.existsSync(index)) {
    if (Date.now() - t0 > 180000) return false;
    if (!shown) { shown = true; log("pasta mt/ ainda não existe; aguardando a instalação terminar"); win?.loadURL(loadingPage("Concluindo a instalação do MediaTools…")); }
    await new Promise((r) => setTimeout(r, 1000));
  }
  if (shown) await new Promise((r) => setTimeout(r, 2000)); // deixa a cópia terminar
  return true;
}

/** Atualiza o yt-dlp uma vez por dia, em segundo plano (os sites mudam e o yt-dlp acompanha). */
function updateYtdlp(manual = false) {
  const stamp = path.join(app.getPath("userData"), "ytdlp-update.txt");
  if (!manual) {
    try { if (Date.now() - Number(fs.readFileSync(stamp, "utf8")) < 20 * 3600 * 1000) return; } catch { /* nunca atualizou */ }
  }
  if (!fs.existsSync(YTDLP)) return;
  const args = ["-U", ...(process.platform === "win32" ? ["--compat-options", "no-certifi"] : [])];
  execFile(YTDLP, args, { windowsHide: true, timeout: 180000 }, (err, out, errOut) => {
    const text = `${out || ""}${errOut || ""}`.trim();
    log("[yt-dlp -U]", text || String(err));
    if (!err) try { fs.writeFileSync(stamp, String(Date.now())); } catch { /* ignora */ }
    if (manual && win) {
      dialog.showMessageBox(win, {
        type: err ? "warning" : "info", title: "Atualizar yt-dlp",
        message: err ? "Não foi possível atualizar o yt-dlp agora." : "yt-dlp verificado.",
        detail: text.split("\n").slice(-3).join("\n"),
      });
    }
  });
}

// ── Atualização do aplicativo ────────────────────────────────────────────────
// Padrão do electron-builder: o electron-updater lê o latest.yml publicado na última Release do GitHub
// (sem usar a API do GitHub, que tem limite de consultas), baixa o instalador, confere o SHA-512 e roda
// o instalador NSIS com a tela de progresso. O instalador fecha o programa, troca os arquivos e abre a
// versão nova sozinho (build/instalador.nsh).
const FEED = "https://github.com/Arthurrsm/mediatools/releases/latest/download";
const RELEASES_PAGE = "https://github.com/Arthurrsm/mediatools/releases";
let updating = false;
let downloaded = null; // versão já baixada e pronta para instalar
const settingsFile = () => path.join(app.getPath("userData"), "atualizacao.json");
const markerFile = () => path.join(app.getPath("userData"), "atualizando.json");
const readSettings = () => { try { return JSON.parse(fs.readFileSync(settingsFile(), "utf8")); } catch { return {}; } };
const writeSettings = (v) => { try { fs.writeFileSync(settingsFile(), JSON.stringify({ ...readSettings(), ...v })); } catch { /* ignora */ } };

let autoUpdater = null;
function getUpdater() {
  if (autoUpdater) return autoUpdater;
  const { NsisUpdater } = require("electron-updater");
  const testFeed = process.env.MT_UPDATE_FEED; // só para testes fora do aplicativo instalado
  autoUpdater = new NsisUpdater(testFeed ? { provider: "generic", url: testFeed } : undefined);
  if (testFeed || !app.isPackaged) autoUpdater.forceDevUpdateConfig = true;
  if (!testFeed && !app.isPackaged) autoUpdater.setFeedURL({ provider: "generic", url: FEED });
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.disableDifferentialDownload = true;
  autoUpdater.allowDowngrade = false;
  autoUpdater.logger = {
    info: (m) => log("[atualização]", m), warn: (m) => log("[atualização:aviso]", m),
    error: (m) => log("[atualização:erro]", m), debug: () => {},
  };
  autoUpdater.on("download-progress", (p) => {
    const frac = p.total ? p.transferred / p.total : -1;
    win?.setProgressBar(frac < 0 ? 2 : frac);
    banner(`Baixando o MediaTools ${updState.available || ""}… ${Math.floor(Math.max(0, frac) * 100)}%`);
  });
  return autoUpdater;
}

/** Separa "não há versão publicada" (não é erro para o usuário) de falta de internet e outros erros. */
function classifyUpdateError(e) {
  const text = `${e?.code || ""} ${e?.message || e || ""}`;
  if (/ERR_UPDATER_CHANNEL_FILE_NOT_FOUND|ERR_UPDATER_LATEST_VERSION_NOT_FOUND|ERR_UPDATER_NO_PUBLISHED_VERSIONS|\b404\b|Cannot find (channel|latest)/i.test(text)) return "none";
  if (/ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|ERR_NETWORK_CHANGED|ERR_CONNECTION_(RESET|REFUSED|CLOSED|TIMED_OUT)|ERR_TIMED_OUT|ERR_ADDRESS_UNREACHABLE|ERR_PROXY|ENOTFOUND|ECONNRESET|ETIMEDOUT|EAI_AGAIN|net::/i.test(text)) return "offline";
  return "other";
}

/** Aviso de progresso dentro da janela (canto inferior direito). */
function banner(text) {
  if (!win) return;
  const js = `(() => { let d = document.getElementById("mt-update-banner");
    if (${JSON.stringify(text)} === null) { d?.remove(); return; }
    if (!d) { d = document.createElement("div"); d.id = "mt-update-banner";
      d.style.cssText = "position:fixed;right:18px;bottom:18px;z-index:2147483647;padding:12px 16px;border-radius:12px;background:#111827;color:#e5e7eb;border:1px solid #2ee6a6;font:14px system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.4);max-width:360px";
      document.body.appendChild(d); }
    d.textContent = ${JSON.stringify(text)}; })()`;
  win.webContents.executeJavaScript(js).catch(() => {});
}

// Estado mostrado no botão de atualizações do cabeçalho do site
const updState = { version: "", available: null, checking: false };
function pushState(patch) {
  Object.assign(updState, patch, { version: app.getVersion() });
  win?.webContents.send("mt:update-state", { ...updState });
}
let retryTimer = null;
const info = (message, detail) => win && dialog.showMessageBox(win, { type: "info", title: "Atualizações", message, detail });

/** Procura uma versão nova. manual = true quando o usuário pediu (avisa também se não houver). */
async function checkForUpdates(manual = false, attempt = 0) {
  if (!app.isPackaged && !process.env.MT_UPDATE_FEED) {
    if (manual) info("A busca de atualizações só funciona no aplicativo instalado.");
    return;
  }
  if (updating) {
    if (manual) info("Uma atualização já está sendo baixada ou instalada.");
    return;
  }
  if (updState.checking) return;
  clearTimeout(retryTimer);
  writeSettings({ lastCheck: Date.now() });
  pushState({ checking: true });
  let result;
  try {
    result = await getUpdater().checkForUpdates();
  } catch (e) {
    const kind = classifyUpdateError(e);
    log("[atualização] falha ao procurar:", kind, e?.message || e, "tentativa", attempt + 1);
    pushState({ checking: false, available: null });
    if (kind === "none") {
      // Nenhuma versão publicada no momento (ex.: uma versão nova sendo publicada agora): não é erro.
      if (manual) info(`Você já está com a versão mais recente (${app.getVersion()}).`);
      return;
    }
    // Ao abrir, a internet pode ainda não responder: tenta de novo em 1, 5 e 15 min
    if (!manual && attempt < 3) retryTimer = setTimeout(() => checkForUpdates(false, attempt + 1), [60, 300, 900][attempt] * 1000);
    if (manual && win) {
      dialog.showMessageBox(win, kind === "offline"
        ? { type: "warning", title: "Atualizações", message: "Sem conexão com a internet.", detail: "Não deu para procurar atualizações agora. Confira a conexão e tente de novo." }
        : { type: "warning", title: "Atualizações", message: "Não foi possível procurar atualizações agora.", detail: `Tente de novo em alguns minutos.\n\n${e?.message || e}` });
    }
    return;
  }
  const latest = result?.isUpdateAvailable ? result.updateInfo : null;
  pushState({ checking: false, available: latest ? latest.version : null });
  if (!latest) {
    log("[atualização] nenhuma versão nova");
    if (manual) info(`Você já está com a versão mais recente (${app.getVersion()}).`);
    return;
  }
  log("[atualização] nova versão", latest.version);
  if (!manual && readSettings().skip === latest.version) return;
  if (!win) return;
  const size = (latest.files || []).reduce((n, f) => Math.max(n, f.size || 0), 0);
  const notes = typeof latest.releaseNotes === "string" ? latest.releaseNotes : (latest.releaseNotes || []).map((n) => n.note || "").join("\n");
  const { response } = await dialog.showMessageBox(win, {
    type: "info", title: "Atualização disponível",
    message: `O MediaTools ${latest.version} está disponível (você tem o ${app.getVersion()}).`,
    detail: `${summarize(notes)}\n\nO MediaTools baixa a atualização${size ? ` (cerca de ${Math.round(size / 1048576)} MB)` : ""}, fecha e mostra o instalador com o progresso. No fim, abre de novo sozinho.`,
    buttons: ["Atualizar agora", "Mais tarde", "Pular esta versão", "Ver as novidades"],
    defaultId: 0, cancelId: 1, noLink: true,
  });
  if (response === 2) { writeSettings({ skip: latest.version }); return; }
  if (response === 3) { shell.openExternal(`${RELEASES_PAGE}/tag/desktop-v${latest.version}`); return; }
  if (response !== 0) return;
  await installUpdate(latest.version);
}

async function installUpdate(version) {
  updating = true;
  const u = getUpdater();
  try {
    if (downloaded !== version) {
      banner(`Baixando o MediaTools ${version}… 0%`);
      await u.downloadUpdate(); // confere o SHA-512 do latest.yml
      downloaded = version;
    }
    win?.setProgressBar(-1);
    banner(`Instalando o MediaTools ${version}… o programa vai fechar e abrir de novo sozinho.`);
    log("[atualização] instalando", version);
    // Marca "atualização em andamento": se alguém abrir o programa antes do instalador terminar, ele avisa
    // em vez de abrir pela metade. O instalador apaga a marca ao terminar.
    try { fs.writeFileSync(markerFile(), JSON.stringify({ from: app.getVersion(), to: version, at: Date.now() })); } catch { /* ignora */ }
    // Instalador com a tela de progresso (não silencioso); --updated pula as perguntas e --force-run reabre o app.
    setTimeout(() => u.quitAndInstall(false, true), 600);
  } catch (e) {
    updating = false;
    win?.setProgressBar(-1);
    banner(null);
    try { fs.rmSync(markerFile(), { force: true }); } catch { /* ignora */ }
    const kind = classifyUpdateError(e);
    log("[atualização] falhou:", kind, e?.message || e);
    if (win) dialog.showMessageBox(win, {
      type: "error", title: "Atualização", message: "Não foi possível baixar a atualização do MediaTools.",
      detail: `${kind === "offline" ? "A conexão com a internet caiu durante o download." : e?.message || e}\n\nTente de novo pelo botão de atualizações (ou F7). Se preferir, baixe o instalador em ${RELEASES_PAGE}.`,
    });
  }
}

/**
 * Antes de abrir: se uma atualização acabou de começar e o instalador ainda está trocando os arquivos,
 * avisa e fecha (o instalador abre o MediaTools no fim). Devolve true se pode abrir.
 */
async function guardUpdateInProgress() {
  let m = null;
  try { m = JSON.parse(fs.readFileSync(markerFile(), "utf8")); } catch { return true; }
  const fresh = m && Date.now() - Number(m.at || 0) < 5 * 60 * 1000;
  if (!fresh || m.to === app.getVersion() || process.argv.includes("--updated")) {
    try { fs.rmSync(markerFile(), { force: true }); } catch { /* ignora */ }
    return true;
  }
  const { response } = await dialog.showMessageBox({
    type: "info", title: "MediaTools",
    message: `O MediaTools está sendo atualizado para a versão ${m.to}.`,
    detail: "Aguarde o instalador terminar: o MediaTools abre sozinho em instantes.",
    buttons: ["OK", "Abrir mesmo assim"], defaultId: 0, cancelId: 0, noLink: true,
  });
  if (response === 1) { try { fs.rmSync(markerFile(), { force: true }); } catch { /* ignora */ } return true; }
  return false;
}

function buildMenu() {
  const home = () => win?.loadURL(`http://127.0.0.1:${port}/`);
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: "Arquivo", submenu: [
      { label: "Página inicial", accelerator: "Alt+Home", click: home },
      { role: "reload", label: "Recarregar" },
      { type: "separator" },
      { role: "quit", label: "Sair" },
    ] },
    { label: "Exibir", submenu: [
      { role: "zoomIn", label: "Aumentar zoom" },
      { role: "zoomOut", label: "Diminuir zoom" },
      { role: "resetZoom", label: "Zoom normal" },
      { type: "separator" },
      { role: "togglefullscreen", label: "Tela cheia" },
    ] },
    { label: "Ajuda", submenu: [
      { label: "Procurar atualizações do MediaTools…", accelerator: "F7", click: () => checkForUpdates(true) },
      { label: "Atualizar o yt-dlp agora", click: () => updateYtdlp(true) },
      { label: "Abrir pasta de registros", click: () => shell.openPath(app.getPath("logs")) },
      { type: "separator" },
      { role: "toggleDevTools", label: "Ferramentas do desenvolvedor" },
      { label: `Sobre o MediaTools ${app.getVersion()}`, click: () => dialog.showMessageBox(win, {
        type: "info", title: "MediaTools", message: `MediaTools ${app.getVersion()}`,
        detail: "Tudo roda no seu computador: vídeos por link com yt-dlp, edição com FFmpeg e as ferramentas do MediaTools.",
      }) },
    ] },
  ]));
}

const loadingPage = (text) => `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html><html><body style="margin:0;height:100vh;display:grid;place-items:center;background:#0b0f14;color:#cbd5e1;font:15px system-ui,sans-serif">
<div style="text-align:center"><div style="width:34px;height:34px;margin:0 auto 14px;border:3px solid #1f2937;border-top-color:#2ee6a6;border-radius:50%;animation:s 1s linear infinite"></div>${text}</div>
<style>@keyframes s{to{transform:rotate(360deg)}}</style></body></html>`)}`;
const LOADING = loadingPage("Abrindo o MediaTools…");

ipcMain.handle("mt:update-info", () => ({ ...updState, version: app.getVersion() }));
ipcMain.handle("mt:check-updates", () => checkForUpdates(true));

async function start() {
  fs.mkdirSync(app.getPath("logs"), { recursive: true });
  logStream = fs.createWriteStream(path.join(app.getPath("logs"), "mediatools.log"), { flags: "w" });
  buildMenu();

  win = new BrowserWindow({
    width: 1440, height: 920, minWidth: 900, minHeight: 600,
    title: "MediaTools", icon: ICON, backgroundColor: "#0b0f14", autoHideMenuBar: true, show: false,
    webPreferences: { contextIsolation: true, sandbox: true, spellcheck: false, preload: path.join(__dirname, "preload.cjs") },
  });
  win.once("ready-to-show", () => win.show());
  // A cada página carregada, o botão do cabeçalho recebe o estado atual
  win.webContents.on("did-finish-load", () => pushState({}));
  win.loadURL(LOADING);
  win.on("closed", () => { win = null; });

  const isLocal = (u) => { try { const x = new URL(u); return x.hostname === "127.0.0.1" && x.port === String(port); } catch { return false; } };
  // Links externos abrem no navegador padrão
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isLocal(url)) { win.loadURL(url); return { action: "deny" }; }
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (isLocal(url) || url.startsWith("data:")) return;
    e.preventDefault();
    if (/^https?:/i.test(url)) shell.openExternal(url);
  });
  // Menu do botão direito (copiar/colar links etc.)
  win.webContents.on("context-menu", (_e, p) => {
    const f = p.editFlags, items = [];
    if (p.isEditable) items.push({ role: "cut", label: "Recortar", enabled: f.canCut }, { role: "copy", label: "Copiar", enabled: f.canCopy }, { role: "paste", label: "Colar", enabled: f.canPaste }, { type: "separator" }, { role: "selectAll", label: "Selecionar tudo" });
    else if (p.selectionText) items.push({ role: "copy", label: "Copiar" });
    if (p.linkURL && /^https?:/i.test(p.linkURL) && !isLocal(p.linkURL)) items.push({ label: "Abrir link no navegador", click: () => shell.openExternal(p.linkURL) });
    if (items.length) Menu.buildFromTemplate(items).popup({ window: win });
  });
  // Downloads: pergunta onde salvar (o Electron mostra a janela "Salvar como")
  win.webContents.session.on("will-download", (_e, item) => {
    item.once("done", (_ev, state) => {
      if (state === "completed" && win) win.setProgressBar(-1);
    });
  });

  if (!(await waitForSiteFiles())) {
    dialog.showErrorBox("MediaTools", "Os arquivos do MediaTools estão incompletos (pasta mt/ não encontrada).\n\nBaixe e rode o instalador de novo: https://github.com/Arthurrsm/mediatools/releases/latest");
    app.quit();
    return;
  }
  port = await freePort(PREFERRED_PORT);
  log("iniciando servidor na porta", port, "pasta", SERVER_DIR);
  startServer();
  try {
    await waitReady();
    win?.loadURL(`http://127.0.0.1:${port}/`);
    // O yt-dlp se atualiza a cada abertura pelo próprio servidor local (com aviso nas ferramentas de link)
    // Procura atualizações do programa ao abrir e a cada 6 horas
    setTimeout(() => checkForUpdates(false), 5000);
    setInterval(() => checkForUpdates(false), 6 * 3600 * 1000);
  } catch (e) {
    log("falha ao iniciar:", e.message);
    dialog.showErrorBox("MediaTools", `Não foi possível iniciar o MediaTools.\n\n${e.message}\n\nVeja o registro em: ${app.getPath("logs")}`);
    app.quit();
  }
}

// Ao sair, espera o servidor interno fechar (senão ele pode ficar preso e travar os arquivos na atualização)
app.on("before-quit", (e) => {
  quitting = true;
  if (!server) return;
  e.preventDefault();
  stopServer().finally(() => { server = null; app.quit(); });
});
app.on("window-all-closed", () => app.quit());
