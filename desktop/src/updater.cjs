// Texto curto das novidades para a janela "Atualização disponível".
// (A busca, o download e a instalação ficam com o electron-updater; veja main.cjs.)

/** Trecho "Novidades" das notas da versão (RELEASE.md), em texto simples e curto. */
function summarize(notes) {
  const text = String(notes || "").replace(/\r/g, "").replace(/<[^>]+>/g, "");
  const m = /\*\*Novidades[^*]*\*\*\s*([\s\S]*?)(?:\n\s*\n|$)/.exec(text);
  const s = (m ? m[1] : text).replace(/\*\*|__|`/g, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").trim();
  return s.length > 600 ? `${s.slice(0, 597)}…` : s;
}

module.exports = { summarize };
