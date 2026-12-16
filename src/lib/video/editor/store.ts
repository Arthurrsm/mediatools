/** Projetos do editor de vídeo salvos no navegador (IndexedDB): JSON do projeto + arquivos de mídia. */
import type { Project } from "./model";

const DB = "mediatools-video-editor";
function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { const db = r.result; db.createObjectStore("projects"); db.createObjectStore("files"); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function tx<T>(store: string, mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((res, rej) => { const t = db.transaction(store, mode); const r = f(t.objectStore(store)); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
}

export const saveProject = (p: Project) => tx("projects", "readwrite", (s) => s.put(p, p.id));
export const loadProject = (id: string) => tx<Project | undefined>("projects", "readonly", (s) => s.get(id));
export async function listProjects(): Promise<Project[]> {
  const all = await tx<Project[]>("projects", "readonly", (s) => s.getAll());
  return all.sort((a, b) => b.updated - a.updated);
}
export async function deleteProject(p: Project) {
  await tx("projects", "readwrite", (s) => s.delete(p.id));
  // remove arquivos que nenhum outro projeto usa
  const rest = await listProjects(); const used = new Set(rest.flatMap((x) => x.media.map((m) => m.id)));
  for (const m of p.media) if (!used.has(m.id)) await tx("files", "readwrite", (s) => s.delete(m.id));
}
export const saveFile = (id: string, f: File) => tx("files", "readwrite", (s) => s.put(f, id));
export const loadFile = (id: string) => tx<File | undefined>("files", "readonly", (s) => s.get(id));

/** Pacote do projeto para levar a outro computador (JSON + mídias em base64 seria enorme: usamos um contêiner simples). */
export async function packProject(p: Project, files: Map<string, File>): Promise<Blob> {
  const parts: BlobPart[] = []; const index: { id: string; name: string; type: string; size: number }[] = [];
  for (const m of p.media) { const f = files.get(m.id); if (f) { index.push({ id: m.id, name: f.name, type: f.type, size: f.size }); parts.push(f); } }
  const head = new TextEncoder().encode(JSON.stringify({ v: 1, project: p, index }));
  const len = new Uint8Array(4); new DataView(len.buffer).setUint32(0, head.length);
  return new Blob([new TextEncoder().encode("MTVP"), len, head, ...parts], { type: "application/octet-stream" });
}
export async function unpackProject(b: Blob): Promise<{ project: Project; files: Map<string, File> }> {
  const magic = new TextDecoder().decode(await b.slice(0, 4).arrayBuffer());
  if (magic !== "MTVP") throw new Error("Arquivo de projeto inválido.");
  const n = new DataView(await b.slice(4, 8).arrayBuffer()).getUint32(0);
  const head = JSON.parse(new TextDecoder().decode(await b.slice(8, 8 + n).arrayBuffer())) as { project: Project; index: { id: string; name: string; type: string; size: number }[] };
  let off = 8 + n; const files = new Map<string, File>();
  for (const e of head.index) { files.set(e.id, new File([b.slice(off, off + e.size)], e.name, { type: e.type })); off += e.size; }
  return { project: head.project, files };
}
