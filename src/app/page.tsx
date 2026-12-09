import Link from "next/link";
import { ShieldCheck, Zap, BadgeDollarSign } from "lucide-react";
import { categories, tools, toolsByCategory } from "@/lib/tools/catalog";
import { siteConfig } from "@/config/site";
import { SearchBox } from "@/components/layout/SearchBox";
import { ToolCard } from "@/components/tool/ToolCard";
import { Icon } from "@/components/ui/Icon";

export default function Home() {
  const popular = tools.filter((t) => t.popular);
  return (
    <>
      <section className="border-b border-border bg-surface/40">
        <div className="mx-auto max-w-4xl px-4 py-14 text-center sm:py-20">
          <h1 className="text-3xl font-extrabold tracking-tight sm:text-5xl">{siteConfig.tagline}</h1>
          <p className="mx-auto mt-4 max-w-2xl text-muted sm:text-lg">{siteConfig.description}</p>
          <div className="mx-auto mt-8 max-w-2xl text-left"><SearchBox large /></div>
          <div className="mt-8 flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm text-muted">
            <span className="inline-flex items-center gap-2"><ShieldCheck size={16} className="text-brand" /> Arquivos não saem do seu dispositivo</span>
            <span className="inline-flex items-center gap-2"><BadgeDollarSign size={16} className="text-brand" /> 100% gratuito, sem cadastro</span>
            <span className="inline-flex items-center gap-2"><Zap size={16} className="text-brand" /> {tools.length} ferramentas</span>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-7xl px-4">
        <section className="py-10" aria-labelledby="populares">
          <h2 id="populares" className="mb-4 text-xl font-bold">Mais utilizadas</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {popular.map((t) => <ToolCard key={t.id} tool={t} />)}
          </div>
        </section>

        <section className="pb-6" aria-labelledby="categorias">
          <h2 id="categorias" className="mb-4 text-xl font-bold">Categorias</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {categories.map((c) => (
              <Link key={c.id} href={`/ferramentas#${c.id}`} className="flex items-start gap-4 rounded-card border border-border bg-surface p-5 hover:border-brand">
                <span className="rounded-lg bg-brand/15 p-3 text-brand"><Icon name={c.icon} size={22} /></span>
                <span>
                  <span className="block font-semibold">{c.title}</span>
                  <span className="mt-1 block text-sm text-muted">{c.description}</span>
                  <span className="mt-2 block text-xs text-brand">{toolsByCategory(c.id).length} ferramentas</span>
                </span>
              </Link>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}
