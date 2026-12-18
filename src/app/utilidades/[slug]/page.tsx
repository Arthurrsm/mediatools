import { notFound } from "next/navigation";
import { ToolPage } from "@/components/tool/ToolPage";
import { toolMetadata } from "@/lib/tools/metadata";
import { utilityTools } from "@/lib/tools/utilities";
import UtilityHost from "@/tools/utils/UtilityHost";

export const dynamicParams = false;

export function generateStaticParams() {
  return utilityTools.map((t) => ({ slug: t.id }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return toolMetadata(slug);
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!utilityTools.some((t) => t.id === slug)) notFound();
  const wide = slug === "comparar-textos" || slug === "gerador-de-qr-code";
  return (
    <ToolPage id={slug} wide={wide}>
      <UtilityHost id={slug} />
    </ToolPage>
  );
}
