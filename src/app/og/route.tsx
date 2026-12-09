import { ImageResponse } from "next/og";
import { siteConfig } from "@/config/site";


/** Imagem Open Graph dinâmica (gerada sob demanda e cacheada pela CDN). */
export function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const title = (searchParams.get("title") || siteConfig.tagline).slice(0, 90);
  const desc = (searchParams.get("desc") || "Grátis · Sem cadastro · Processado no seu navegador").slice(0, 90);
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 72, background: "#0b0e14", color: "#e8edf5" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 20, fontSize: 40, fontWeight: 700 }}>
          <div style={{ width: 64, height: 64, borderRadius: 16, background: "#2ee6a6", display: "flex", alignItems: "center", justifyContent: "center", color: "#04140e", fontSize: 36 }}>▶</div>
          {siteConfig.name}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ fontSize: 68, fontWeight: 800, lineHeight: 1.1 }}>{title}</div>
          <div style={{ fontSize: 32, color: "#94a0b4" }}>{desc}</div>
        </div>
        <div style={{ height: 8, width: 240, background: "#2ee6a6", borderRadius: 4 }} />
      </div>
    ),
    { width: 1200, height: 630, headers: { "Cache-Control": "public, max-age=86400, s-maxage=31536000, immutable" } },
  );
}
