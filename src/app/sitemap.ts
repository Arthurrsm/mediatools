import type { MetadataRoute } from "next";
import { tools } from "@/lib/tools/catalog";
import { getSiteUrl } from "@/config/site";

export default function sitemap(): MetadataRoute.Sitemap {
  const base = getSiteUrl();
  const now = new Date();
  return [
    { url: `${base}/`, lastModified: now, changeFrequency: "weekly", priority: 1 },
    { url: `${base}/ferramentas`, lastModified: now, changeFrequency: "weekly", priority: 0.9 },
    { url: `${base}/sobre`, lastModified: now, changeFrequency: "monthly", priority: 0.4 },
    { url: `${base}/privacidade`, lastModified: now, changeFrequency: "monthly", priority: 0.3 },
    ...tools.map((t) => ({ url: `${base}${t.route}`, lastModified: now, changeFrequency: "monthly" as const, priority: t.popular ? 0.8 : 0.7 })),
  ];
}
