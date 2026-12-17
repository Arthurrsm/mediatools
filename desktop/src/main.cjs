// MediaTools (aplicativo do Windows): abre o site MediaTools numa janela própria, servido por um
// servidor local (só em 127.0.0.1) que usa o yt-dlp e o FFmpeg que vêm junto com o programa.
const { app, BrowserWindow, Menu, shell, dialog, ipcMain, net: enet } = require("electron");
const updater = require("./updater.cjs");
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
  app.whenReady().then(start);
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

function stopServer() {
  if (!server) return;
  const s = server;
  const req = http.request({ host: "127.0.0.1", port, path: "/api/sair", method: "POST", headers: { "x-token": TOKEN }, timeout: 1500 });
  req.on("error", () => {});
  req.end();
  setTimeout(() => {
    if (s.exitCode !== null) return;
    if (process.platform === "win32") execFile("taskkill", ["/pid", String(s.pid), "/T", "/F"], () => {});
    else s.kill("SIGKILL");
  }, 1500);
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
// MT_UPDATE_TEST e MT_FAKE_VERSION: só para testar a atualização fora do Windows instalado.
const currentVersion = () => (process.env.MT_UPDATE_TEST && process.env.MT_FAKE_VERSION) || app.getVersion();
let updating = false;
const settingsFile = () => path.join(app.getPath("userData"), "atualizacao.json");
const readSettings = () => { try { return JSON.parse(fs.readFileSync(settingsFile(), "utf8")); } catch { return {}; } };
const writeSettings = (v) => { try { fs.writeFileSync(settingsFile(), JSON.stringify({ ...readSettings(), ...v })); } catch { /* ignora */ } };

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
  Object.assign(updState, patch, { version: currentVersion() });
  win?.webContents.send("mt:update-state", { ...updState });
}
let retryTimer = null;

/** Procura uma versão nova. manual = true quando o usuário pediu (avisa também se não houver). */
async function checkForUpdates(manual = false, attempt = 0) {
  if (!app.isPackaged && !process.env.MT_UPDATE_TEST) {
    if (manual && win) dialog.showMessageBox(win, { type: "info", title: "Atualizações", message: "A busca de atualizações só funciona no aplicativo instalado." });
    return;
  }
  if (updating) {
    if (manual && win) dialog.showMessageBox(win, { type: "info", title: "Atualizações", message: "Uma atualização já está sendo baixada ou instalada." });
    return;
  }
  if (updState.checking && !manual) return;
  clearTimeout(retryTimer);
  writeSettings({ lastCheck: Date.now() });
  pushState({ checking: true });
  let info;
  try {
    info = await updater.findLatest(enet.fetch, currentVersion());
  } catch (e) {
    log("[atualização] falha ao procurar:", e.message, "tentativa", attempt + 1);
    pushState({ checking: false });
    // Ao abrir, a internet ou o GitHub podem ainda não responder: tenta de novo em 1, 5 e 15 min
    if (!manual && attempt < 3) retryTimer = setTimeout(() => checkForUpdates(false, attempt + 1), [60, 300, 900][attempt] * 1000);
    if (manual && win) dialog.showMessageBox(win, { type: "warning", title: "Atualizações", message: "Não foi possível procurar atualizações agora.", detail: `Verifique a internet e tente de novo.\n\n${e.message}` });
    return;
  }
  pushState({ checking: false, available: info ? info.version : null });
  if (!info) {
    log("[atualização] nenhuma versão nova");
    if (manual && win) dialog.showMessageBox(win, { type: "info", title: "Atualizações", message: `Você já está com a versão mais recente (${currentVersion()}).` });
    return;
  }
  log("[atualização] nova versão", info.version);
  if (!manual && readSettings().skip === info.version) return;
  if (!win) return;
  const { response } = await dialog.showMessageBox(win, {
    type: "info", title: "Atualização disponível",
    message: `O MediaTools ${info.version} está disponível (você tem o ${currentVersion()}).`,
    detail: `${updater.summarize(info.notes)}\n\nA atualização é baixada e instalada pelo próprio programa (cerca de ${Math.round((info.size || 0) / 1048576)} MB). O MediaTools fecha e abre de novo sozinho, em poucos segundos.`,
    buttons: ["Atualizar agora", "Mais tarde", "Pular esta versão", "Ver as novidades"],
    defaultId: 0, cancelId: 1, noLink: true,
  });
  if (response === 2) { writeSettings({ skip: info.version }); return; }
  if (response === 3) { shell.openExternal(info.page); return; }
  if (response !== 0) return;
  await installUpdate(info);
}

async function installUpdate(info) {
  updating = true;
  try {
    let shown = -1;
    banner(`Baixando o MediaTools ${info.version}… 0%`);
    const file = await updater.download(enet.fetch, info, app.getPath("temp"), (frac) => {
      win?.setProgressBar(frac < 0 ? 2 : frac);
      const pct = Math.floor(Math.max(0, frac) * 100);
      if (pct !== shown) { shown = pct; banner(`Baixando o MediaTools ${info.version}… ${pct}%`); }
    });
    win?.setProgressBar(-1);
    banner(`Instalando o MediaTools ${info.version}… o programa vai fechar e abrir de novo.`);
    log("[atualização] instalando", file);
    // /S = silencioso; o instalador fecha o programa, troca os arquivos e abre a versão nova.
    // A pasta de instalação vem do registro (gravada na instalação anterior).
    await updater.launchInstaller(spawn, file, ["/S"], {
      onWait: (n) => { log("[atualização] instalador ocupado, tentativa", n); if (n === 2) banner(`Aguardando o Windows liberar o instalador do MediaTools ${info.version}…`); },
    });
    setTimeout(() => app.quit(), 800);
  } catch (e) {
    updating = false;
    win?.setProgressBar(-1);
    banner(null);
    log("[atualização] falhou:", e.message);
    if (win) dialog.showMessageBox(win, { type: "error", title: "Atualização", message: "Não foi possível atualizar o MediaTools.", detail: `${e.message}\n\nVocê pode tentar de novo pelo menu Ajuda → Procurar atualizações, ou baixar o instalador na página das versões.` });
  }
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

const LOADING = `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html><html><body style="margin:0;height:100vh;display:grid;place-items:center;background:#0b0f14;color:#cbd5e1;font:15px system-ui,sans-serif">
<div style="text-align:center"><div style="width:34px;height:34px;margin:0 auto 14px;border:3px solid #1f2937;border-top-color:#2ee6a6;border-radius:50%;animation:s 1s linear infinite"></div>Abrindo o MediaTools…</div>
<style>@keyframes s{to{transform:rotate(360deg)}}</style></body></html>`)}`;

ipcMain.handle("mt:update-info", () => ({ ...updState, version: currentVersion() }));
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

app.on("before-quit", () => { quitting = true; stopServer(); });
app.on("window-all-closed", () => app.quit());
