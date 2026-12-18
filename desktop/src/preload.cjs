// Ponte mínima entre o site (janela) e o aplicativo: só o necessário para as atualizações.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("mediatoolsApp", {
  /** { version, available, checking, progress, ready } */
  info: () => ipcRenderer.invoke("mt:update-info"),
  /** Procura atualizações agora (mostra o resultado numa janela do aplicativo). */
  checkUpdates: () => ipcRenderer.invoke("mt:check-updates"),
  /** Avisa quando o estado muda (nova versão encontrada, procurando…). Devolve a função que cancela. */
  onUpdateState: (cb) => {
    const h = (_e, s) => cb(s);
    ipcRenderer.on("mt:update-state", h);
    return () => ipcRenderer.removeListener("mt:update-state", h);
  },
});
