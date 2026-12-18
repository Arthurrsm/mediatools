"use client";
import Link from "next/link";
import { useState } from "react";
import { Menu, X, ChevronDown } from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { ThemeToggle } from "./ThemeToggle";
import { SearchBox } from "./SearchBox";
import { AppUpdateButton } from "./AppUpdateButton";
import { categories, toolsByCategory } from "@/lib/tools/catalog";
import { Icon } from "@/components/ui/Icon";

const mainCats = categories.filter((c) => !c.group);
const utilCats = categories.filter((c) => c.group === "utilities");

export function Header() {
  const [mobile, setMobile] = useState(false);
  return (
    <header className="sticky top-0 z-40 border-b border-border bg-bg/90 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-4 px-4">
        <Link href="/" aria-label="Página inicial"><Logo /></Link>
        <nav className="ml-4 hidden items-center gap-0.5 xl:flex" aria-label="Categorias">
          {mainCats.map((c) => (
            <div key={c.id} className="group relative">
              <Link href={`/ferramentas#${c.id}`} className="flex items-center gap-1 whitespace-nowrap rounded-lg px-2.5 py-2 text-sm text-muted hover:text-text">
                {c.nav ?? c.title} <ChevronDown size={14} />
              </Link>
              <div className="invisible absolute left-0 top-full w-72 pt-2 opacity-0 transition group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100">
                <div className="max-h-[75vh] overflow-y-auto rounded-card border border-border bg-surface p-2 shadow-xl">
                  {toolsByCategory(c.id).map((t) => (
                    <Link key={t.id} href={t.route} className="flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-surface-2">
                      <Icon name={t.icon} size={16} className="text-brand" /> {t.title}
                    </Link>
                  ))}
                </div>
              </div>
            </div>
          ))}
          <div className="group relative">
            <Link href="/ferramentas#text" className="flex items-center gap-1 whitespace-nowrap rounded-lg px-2.5 py-2 text-sm text-muted hover:text-text">
              Utilitários <ChevronDown size={14} />
            </Link>
            <div className="invisible absolute right-0 top-full w-[min(56rem,90vw)] pt-2 opacity-0 transition group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100">
              <div className="grid max-h-[80vh] grid-cols-4 gap-2 overflow-y-auto rounded-card border border-border bg-surface p-3 shadow-xl">
                {utilCats.map((c) => (
                  <div key={c.id}>
                    <p className="px-2 py-1 text-xs font-semibold uppercase tracking-wide text-muted">{c.title}</p>
                    {toolsByCategory(c.id).map((t) => (
                      <Link key={t.id} href={t.route} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-surface-2">
                        <Icon name={t.icon} size={15} className="shrink-0 text-brand" /> {t.short}
                      </Link>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </nav>
        <div className="flex-1 md:hidden" aria-hidden="true" />
        <div className="ml-auto hidden w-72 md:block"><SearchBox /></div>
        <AppUpdateButton />
        <ThemeToggle />
        <button type="button" className="rounded-lg p-2 text-muted hover:bg-surface-2 xl:hidden" onClick={() => setMobile(!mobile)}
          aria-label="Abrir menu" aria-expanded={mobile}>
          {mobile ? <X size={20} /> : <Menu size={20} />}
        </button>
      </div>
      {mobile && (
        <div className="max-h-[75vh] overflow-y-auto border-t border-border bg-bg px-4 pb-6 xl:hidden">
          <div className="py-3 md:hidden"><SearchBox /></div>
          {categories.map((c) => (
            <div key={c.id} className="py-2">
              <p className="px-2 py-1 text-xs font-semibold uppercase tracking-wide text-muted">{c.title}</p>
              {toolsByCategory(c.id).map((t) => (
                <Link key={t.id} href={t.route} onClick={() => setMobile(false)} className="flex items-center gap-2 rounded-md px-2 py-2 text-sm hover:bg-surface-2">
                  <Icon name={t.icon} size={16} className="text-brand" /> {t.title}
                </Link>
              ))}
            </div>
          ))}
        </div>
      )}
    </header>
  );
}
