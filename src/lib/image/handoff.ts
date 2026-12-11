/**
 * Passa uma imagem de uma ferramenta para outra (ex.: frame extraído → editor)
 * durante a navegação no próprio site, sem upload: fica só na memória da aba.
 */
let pending: { blob: Blob; name: string } | null = null;

export function setPendingImage(blob: Blob, name: string) {
  pending = { blob, name };
}

export function takePendingImage(): { blob: Blob; name: string } | null {
  const p = pending;
  pending = null;
  return p;
}
