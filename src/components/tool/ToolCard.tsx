import Link from "next/link";
import type { ToolDef } from "@/lib/tools/types";
import { Icon } from "@/components/ui/Icon";

export function ToolCard({ tool }: { tool: ToolDef }) {
  return (
    <Link href={tool.route} className="group flex flex-col rounded-card border border-border bg-surface p-4 transition-colors hover:border-brand">
      <span className="flex items-center gap-3">
        <span className="rounded-lg bg-surface-2 p-2 text-brand"><Icon name={tool.icon} size={18} /></span>
        <span className="font-medium group-hover:text-brand">{tool.title}</span>
      </span>
      <span className="mt-2 line-clamp-2 text-sm text-muted">{tool.description}</span>
    </Link>
  );
}
