import { getSiteSettings, themeCss } from "@/lib/settings";
import { SiteHeader } from "@/components/site/SiteHeader";
import { SiteFonts } from "@/components/site/SiteFonts";
import { SiteFooter } from "@/components/site/SiteFooter";
import { SiteShell } from "@/components/site/SiteShell";

// Public site shell. Theme colors/fonts come from the database, so a change in
// Admin → Appearance restyles the whole site without a redeploy.
export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  const s = await getSiteSettings();
  return (
    <>
      {/* React 19 hoists <style> with `precedence` into <head>. */}
      <SiteFonts settings={s} />
      <style href="site-theme" precedence="high">{themeCss(s)}</style>
      <SiteShell header={<SiteHeader settings={s} />} footer={<SiteFooter settings={s} />}>
        {children}
      </SiteShell>
    </>
  );
}
