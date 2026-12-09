import type { Metadata } from "next";
import { getTool } from "./catalog";
import { siteConfig } from "@/config/site";

/** SEO individual por ferramenta (title, description, canonical, Open Graph). */
export function toolMetadata(id: string): Metadata {
  const t = getTool(id);
  const title = `${t.title} grátis e online`;
  return {
    title,
    description: t.description,
    keywords: t.keywords,
    alternates: { canonical: t.route },
    openGraph: {
      title: `${t.title} | ${siteConfig.name}`,
      description: t.description,
      url: t.route,
      images: [{ url: `/og?title=${encodeURIComponent(t.title)}&desc=${encodeURIComponent(t.short)}`, width: 1200, height: 630 }],
    },
  };
}
