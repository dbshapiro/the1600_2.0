import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SiteFonts } from "@/components/site/SiteFonts";
import { SiteFooter } from "@/components/site/SiteFooter";
import { SiteHeader } from "@/components/site/SiteHeader";
import { SiteShell } from "@/components/site/SiteShell";
import { getAdminOrNull } from "@/lib/auth";
import { getSiteSettings, themeCss } from "@/lib/settings";
import { ExportFrame } from "./ExportFrame";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Homepage export", robots: { index: false, follow: false } };

/**
 * The page behind File → Export in the homepage editor, which opens it in a
 * hidden <iframe> and sends it the layout. Non-admins get a 404, like the previews.
 */
export default async function HomepageExport() {
  if (!(await getAdminOrNull())) notFound();
  const s = await getSiteSettings();
  return (
    <>
      <SiteFonts settings={s} />
      <style href="site-theme" precedence="high">{themeCss(s)}</style>
      <div data-export>
        <SiteShell header={<SiteHeader settings={s} />} footer={<SiteFooter settings={s} />}>
          <ExportFrame />
        </SiteShell>
      </div>
    </>
  );
}
