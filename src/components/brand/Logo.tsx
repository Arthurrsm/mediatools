import { siteConfig } from "@/config/site";

/**
 * Logo da plataforma. Para trocar por outro, coloque o arquivo em
 * /public/brand/logo.svg e troque o <svg> abaixo por <img src="/brand/logo.svg" … />.
 */
export function Logo({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 font-bold tracking-tight ${className}`}>
      <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="8" fill="var(--brand)" />
        <path d="M11 9.5v13l11-6.5-11-6.5Z" fill="var(--brand-contrast)" />
      </svg>
      <span>{siteConfig.name}</span>
    </span>
  );
}
