// Ajusta o dist/latest.yml (lido pelo electron-updater) antes de publicar:
// - endereço absoluto do instalador, na Release desta versão (não depende de "latest" no momento do download);
// - tamanho do arquivo (o app mostra "cerca de N MB" no aviso de atualização).
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const yaml = createRequire(import.meta.url)("js-yaml");
const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const file = join(root, "dist", "latest.yml");
const doc = yaml.load(readFileSync(file, "utf8"));
const name = `MediaTools-Setup-${version}.exe`;
const size = statSync(join(root, "dist", name)).size;
const url = `https://github.com/Arthurrsm/mediatools/releases/download/desktop-v${version}/${name}`;
if (doc.version !== version) throw new Error(`latest.yml é da versão ${doc.version}, esperado ${version}`);
for (const f of doc.files) if (f.url === name) { f.url = url; f.size = size; }
if (!doc.files.some((f) => f.url === url)) throw new Error(`latest.yml não lista ${name}`);
doc.path = url;
writeFileSync(file, yaml.dump(doc, { lineWidth: -1 }));
console.log(`latest.yml: ${version}, ${size} bytes, ${url}`);
