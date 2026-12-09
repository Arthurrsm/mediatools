import type { Metadata } from "next";
import { categories, toolsByCategory } from "@/lib/tools/catalog";
import { ToolCard } from "@/components/tool/ToolCard";
import { SearchBox } from "@/components/layout/SearchBox";
import { Icon } from "@/components/ui/Icon";

export const metadata: Metadata = {
  title: "Todas as ferramentas",
  description: "Lista completa de ferramentas de vídeo, áudio, legendas, imagem e análise de mídia.",
  alternates: { canonical: "/ferramentas" },
};

export default function AllTools() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-10">
      <h1 className="text-3xl font-bold">Todas as ferramentas</h1>
      <div className="mt-6 max-w-xl"><SearchBox large /></div>
      {categories.map((c) => (
        <section key={c.id} id={c.id} className="scroll-mt-24 pt-10" aria-labelledby={`h-${c.id}`}>
          <h2 id={`h-${c.id}`} className="mb-1 flex items-center gap-2 text-xl font-bold"><Icon name={c.icon} className="text-brand" /> {c.title}</h2>
          <p className="mb-4 text-sm text-muted">{c.description}</p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {toolsByCategory(c.id).map((t) => <ToolCard key={t.id} tool={t} />)}
          </div>
        </section>
      ))}
    </div>
  );
}
