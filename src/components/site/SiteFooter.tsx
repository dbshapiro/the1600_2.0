import type { SiteSettingsWithLogo } from "@/lib/settings";

// Placeholder – built out by subagent A.
export function SiteFooter({ settings }: { settings: SiteSettingsWithLogo }) {
  return (
    <footer className="border-t border-rule py-8 text-center font-ui text-sm text-muted">
      {settings.footerText || `© ${new Date().getFullYear()} ${settings.siteName}`}
    </footer>
  );
}
