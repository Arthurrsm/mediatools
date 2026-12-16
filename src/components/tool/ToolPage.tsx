import Link from "next/link";
import { ChevronRight, Info, ShieldCheck, Cpu } from "lucide-react";
import type { ReactNode } from "react";
import { getCategory, getTool, viabilityLabel } from "@/lib/tools/catalog";
import { Icon } from "@/components/ui/Icon";
import { RelatedTools } from "./RelatedTools";
import { FocusFrame } from "./FocusFrame";
import { getSiteUrl, siteConfig } from "@/config/site";

/** Moldura padrão de todas as páginas de ferramenta (título, descrição, limitações, relacionadas). */
export function ToolPage({ id, children, wide = false }: { id: string; children: ReactNode; wide?: boolean }) {
  const tool = getTool(id);
  const cat = getCategory(tool.category);
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "WebApplication",
    name: tool.title,
    description: tool.description,
    url: `${getSiteUrl()}${tool.route}`,
    applicationCategory: "MultimediaApplication",
    operatingSystem: "Any (navegador moderno)",
    offers: { "@type": "Offer", price: "0", priceCurrency: "BRL" },
    isPartOf: { "@type": "WebSite", name: siteConfig.name },
  };
  return (
    <div className={`mx-auto px-4 py-8 ${wide ? "max-w-[1500px]" : "max-w-5xl"}`}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <nav aria-label="Trilha" className="mb-4 flex items-center gap-1 text-xs text-muted">
        <Link href="/" className="hover:text-text">Início</Link>
        <ChevronRight size={12} />
        <Link href={`/ferramentas#${cat.id}`} className="hover:text-text">{cat.title}</Link>
        <ChevronRight size={12} />
        <span className="text-text">{tool.short}</span>
      </nav>
      <header className="mb-6 flex items-start gap-4">
        <span className="hidden rounded-card border border-border bg-surface p-3 text-brand sm:block">
          <Icon name={tool.icon} size={28} />
        </span>
        <div>
          <h1 className="text-2xl font-bold sm:text-3xl">{tool.title}</h1>
          <p className="mt-2 max-w-3xl text-muted">{tool.description}</p>
          <div className="mt-3 flex flex-wrap gap-2 text-xs">
            <span className="inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-1 text-muted">
              <ShieldCheck size={13} className="text-brand" /> Processado no seu dispositivo
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-1 text-muted">
              <Cpu size={13} /> {tool.engine}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-1 text-muted">
              {viabilityLabel[tool.viability]}
            </span>
          </div>
        </div>
      </header>
      {tool.limitation && (
        <div className="mb-6 flex gap-3 rounded-card border border-warning/40 bg-warning/10 p-4 text-sm">
          <Info size={18} className="mt-0.5 shrink-0 text-warning" />
          <p><strong className="font-semibold">Limitação: </strong>{tool.limitation}</p>
        </div>
      )}
      <FocusFrame title={tool.title}>{children}</FocusFrame>
      <RelatedTools ids={tool.related} />
    </div>
  );
}
