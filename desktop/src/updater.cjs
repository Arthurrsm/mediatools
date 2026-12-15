// Atualização do MediaTools pelo próprio aplicativo: procura uma versão nova nas Releases do GitHub,
// baixa o instalador (com o progresso na janela), confere o tamanho e o SHA-256 e instala em silêncio.
// O instalador fecha o programa, substitui os arquivos e abre o MediaTools de novo.
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const REPO = "Arthurrsm/mediatools";
const TAG = /^desktop-v(\d+\.\d+\.\d+)$/;

/** Compara versões "1.2.3": > 0 se a for mais nova. */
function compareVersions(a, b) {
  const pa = String(a).split(".").map(Number), pb = String(b).split(".").map(Number);
  for (let i = 0; i < 3; i++) { const d = (pa[i] || 0) - (pb[i] || 0); if (d) return d; }
  return 0;
}

/** Escolhe a release mais nova do app (tag desktop-vX.Y.Z, publicada, com o instalador anexado). */
function pickLatest(releases) {
  let best = null;
  for (const r of releases || []) {
    const m = TAG.exec(r.tag_name || "");
    if (!m || r.draft || r.prerelease) continue;
    const version = m[1];
    const asset = (r.assets || []).find((a) => a.name === `MediaTools-Setup-${version}.exe`);
    if (!asset) continue;
    if (!best || compareVersions(version, best.version) > 0) {
      const digest = /^sha256:([0-9a-f]{64})$/i.exec(asset.digest || "");
      best = { version, url: asset.browser_download_url, size: asset.size, sha256: digest ? digest[1].toLowerCase() : null, notes: r.body || "", page: r.html_url };
    }
  }
  return best;
}

/** Busca a última versão. fetchImpl: o fetch do Electron (net.fetch), que usa o proxy do sistema. */
async function findLatest(fetchImpl, currentVersion) {
  const res = await fetchImpl(`https://api.github.com/repos/${REPO}/releases?per_page=20`, {
    headers: { Accept: "application/vnd.github+json", "User-Agent": `MediaTools/${currentVersion}` },
  });
  if (!res.ok) throw new Error(`O GitHub respondeu ${res.status}.`);
  const latest = pickLatest(await res.json());
  return latest && compareVersions(latest.version, currentVersion) > 0 ? latest : null;
}

/** Trecho "Novidades" das notas da versão, em texto simples e curto. */
function summarize(notes) {
  const text = String(notes || "").replace(/\r/g, "");
  const m = /\*\*Novidades[^*]*\*\*\s*([\s\S]*?)(?:\n\s*\n|$)/.exec(text);
  const s = (m ? m[1] : text).replace(/\*\*|__|`/g, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").trim();
  return s.length > 600 ? `${s.slice(0, 597)}…` : s;
}

/** Baixa o instalador para a pasta temporária, com progresso, e confere tamanho e SHA-256. */
async function download(fetchImpl, info, dir, onProgress) {
  const file = path.join(dir, `MediaTools-Setup-${info.version}.exe`);
  const part = `${file}.part`;
  const res = await fetchImpl(info.url);
  if (!res.ok || !res.body) throw new Error(`Falha ao baixar a atualização (${res.status}).`);
  const total = Number(res.headers.get("content-length")) || info.size || 0;
  const hash = crypto.createHash("sha256");
  const out = fs.createWriteStream(part);
  let got = 0;
  try {
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      hash.update(value);
      got += value.length;
      if (!out.write(value)) await new Promise((r) => out.once("drain", r));
      onProgress?.(total ? got / total : -1, got, total);
    }
    await new Promise((resolve, reject) => out.end((e) => (e ? reject(e) : resolve())));
  } catch (e) {
    out.destroy();
    fs.rmSync(part, { force: true });
    throw e;
  }
  if (info.size && got !== info.size) { fs.rmSync(part, { force: true }); throw new Error("O download da atualização veio incompleto. Tente de novo."); }
  if (info.sha256 && hash.digest("hex") !== info.sha256) { fs.rmSync(part, { force: true }); throw new Error("O arquivo baixado não confere com o publicado (SHA-256). A atualização foi cancelada."); }
  fs.renameSync(part, file);
  return file;
}

module.exports = { compareVersions, pickLatest, findLatest, summarize, download, REPO };
