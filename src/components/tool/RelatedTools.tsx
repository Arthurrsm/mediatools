import Link from "next/link";
import { toolsById } from "@/lib/tools/catalog";
import { Icon } from "@/components/ui/Icon";

export function RelatedTools({ ids }: { ids: string[] }) {
  const list = ids.map((i) => toolsById[i]).filter(Boolean);
  if (!list.length) return null;
  return (
    <section className="mt-12" aria-labelledby="relacionadas">
      <h2 id="relacionadas" className="mb-3 text-lg font-semibold">Ferramentas relacionadas</h2>
      <div className="grid gap-3 sm:grid-cols-3">
        {list.map((t) => (
          <Link key={t.id} href={t.route} className="group rounded-card border border-border bg-surface p-4 transition-colors hover:border-brand">
            <Icon name={t.icon} className="text-brand" />
            <p className="mt-2 font-medium">{t.title}</p>
            <p className="mt-1 line-clamp-2 text-xs text-muted">{t.description}</p>
          </Link>
        ))}
      </div>
    </section>
  );
}
