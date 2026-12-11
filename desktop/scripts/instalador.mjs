// Gera o instalador (MediaTools-Setup-<versão>.exe) com o NSIS a partir de dist/win-unpacked.
// Precisa do NSIS 3 (makensis): no Windows, instale de https://nsis.sourceforge.io; no Linux, "apt install nsis".
// Também aceita o caminho em MAKENSIS=...
import { existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
if (!existsSync(join(root, "dist", "win-unpacked", "MediaTools.exe"))) {
  console.error("Gere o pacote antes: npm run pacote");
  process.exit(1);
}
const candidates = [process.env.MAKENSIS, "C:\\Program Files (x86)\\NSIS\\makensis.exe", "C:\\Program Files\\NSIS\\makensis.exe"].filter(Boolean);
const makensis = candidates.find((c) => existsSync(c)) || "makensis";
execFileSync(makensis, ["-V2", `-DAPP_VERSION=${version}`, "instalador.nsi"], { cwd: join(root, "build"), stdio: "inherit" });
console.log(`Pronto: dist/MediaTools-Setup-${version}.exe`);
