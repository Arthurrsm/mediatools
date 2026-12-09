/** Renderiza texto em PNG transparente via Canvas (suporta qualquer fonte/acentos/emoji do sistema). */
export async function renderTextPng(o: { text: string; color: string; bold: boolean; shadow: boolean; width: number; font?: string }): Promise<{ blob: Blob; w: number; h: number }> {
  const c = document.createElement("canvas");
  const ctx = c.getContext("2d")!;
  const family = o.font ?? "Inter, 'Segoe UI', Arial, sans-serif";
  const weight = o.bold ? "700" : "400";
  // Ajusta o tamanho da fonte para o texto ocupar `width` pixels
  ctx.font = `${weight} 100px ${family}`;
  const measured = ctx.measureText(o.text).width || 100;
  const fontPx = Math.max(6, Math.floor((100 * o.width * 0.92) / measured));
  const pad = Math.ceil(fontPx * 0.25);
  c.width = Math.max(2, o.width + pad * 2 - Math.round(o.width * 0.08));
  c.height = Math.ceil(fontPx * 1.35) + pad * 2;
  ctx.font = `${weight} ${fontPx}px ${family}`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  if (o.shadow) { ctx.shadowColor = "rgba(0,0,0,0.75)"; ctx.shadowBlur = fontPx * 0.12; ctx.shadowOffsetX = fontPx * 0.04; ctx.shadowOffsetY = fontPx * 0.04; }
  ctx.fillStyle = o.color;
  ctx.fillText(o.text, c.width / 2, c.height / 2);
  const blob = await new Promise<Blob>((res) => c.toBlob((b) => res(b!), "image/png"));
  return { blob, w: c.width, h: c.height };
}
