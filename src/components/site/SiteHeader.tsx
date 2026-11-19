import Link from "next/link";
import type { SiteSettingsWithLogo } from "@/lib/settings";

// Placeholder – full masthead + section nav built by subagent A.
export function SiteHeader({ settings }: { settings: SiteSettingsWithLogo }) {
  return (
    <header className="border-b border-rule py-6 text-center">
      <Link href="/" className="font-heading text-5xl font-bold text-primary">{settings.siteName}</Link>
    </header>
  );
}
