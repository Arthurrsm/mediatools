import Link from "next/link";
import { siteConfig } from "@/config/site";
import { categories, toolsByCategory } from "@/lib/tools/catalog";

export function Footer() {
  return (
    <footer className="mt-16 border-t border-border bg-surface">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 sm:grid-cols-2 lg:grid-cols-4">
        <div className="lg:col-span-1">
          <p className="font-bold">{siteConfig.name}</p>
          <p className="mt-2 text-sm text-muted">{siteConfig.tagline}. Seus arquivos são processados no seu dispositivo.</p>
          <div className="mt-4 flex flex-col gap-1 text-sm">
            <Link href="/sobre" className="text-muted hover:text-text">Como funciona e limitações</Link>
            <Link href="/privacidade" className="text-muted hover:text-text">Privacidade e termos</Link>
            <Link href="/ferramentas" className="text-muted hover:text-text">Todas as ferramentas</Link>
          </div>
        </div>
        {categories.filter((c) => c.id !== "media" && c.id !== "link").map((c) => (
          <div key={c.id} className="hidden lg:block">
            <p className="text-sm font-semibold">{c.title}</p>
            <ul className="mt-2 space-y-1 text-sm">
              {toolsByCategory(c.id).slice(0, 6).map((t) => (
                <li key={t.id}><Link href={t.route} className="text-muted hover:text-text">{t.short}</Link></li>
              ))}
            </ul>
          </div>
        )).slice(0, 3)}
      </div>
      <div className="border-t border-border py-4 text-center text-xs text-muted">
        © {new Date().getFullYear()} {siteConfig.name} · Processamento com FFmpeg.wasm, Whisper e APIs do navegador
      </div>
    </footer>
  );
}
