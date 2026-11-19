import { getSiteSettings, googleFontsUrl, themeCss } from "@/lib/settings";
import { SiteHeader } from "@/components/site/SiteHeader";
import { SiteFooter } from "@/components/site/SiteFooter";

// Public site shell. Theme colors/fonts come from the database, so a change in
// Admin → Appearance restyles the whole site without a redeploy.
export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  const s = await getSiteSettings();
  return (
    <>
      {/* React 19 hoists <link>/<style> with `precedence` into <head>. */}
      <link rel="stylesheet" href={googleFontsUrl([s.headingFont, s.bodyFont, s.uiFont])} precedence="default" />
      <style href="site-theme" precedence="high">{themeCss(s)}</style>
      <div className="min-h-screen bg-site text-ink font-body flex flex-col">
        <SiteHeader settings={s} />
        <main className="flex-1">{children}</main>
        <SiteFooter settings={s} />
      </div>
    </>
  );
}
