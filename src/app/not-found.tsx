import Link from "next/link";
export default function NotFound() {
  return (
    <div className="mx-auto max-w-xl px-4 py-24 text-center">
      <h1 className="text-3xl font-bold">Página não encontrada</h1>
      <p className="mt-3 text-muted">A ferramenta que você procura não existe ou mudou de endereço.</p>
      <Link href="/ferramentas" className="mt-6 inline-block rounded-lg bg-brand px-5 py-2.5 font-semibold text-brand-contrast">Ver todas as ferramentas</Link>
    </div>
  );
}
