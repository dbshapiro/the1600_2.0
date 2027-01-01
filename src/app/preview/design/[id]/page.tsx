import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PublicHomepage } from "@/components/homepage/PublicHomepage";
import { DesignFonts } from "@/components/site/DesignFonts";
import { SiteFonts } from "@/components/site/SiteFonts";
import { SiteFooterView } from "@/components/site/SiteFooterView";
import { getHeaderData } from "@/components/site/SiteHeader";
import { SiteHeaderView } from "@/components/site/SiteHeaderView";
import { SiteShell } from "@/components/site/SiteShell";
import { getAdminOrNull } from "@/lib/auth";
import { db } from "@/lib/db";
import { PageDesign } from "@/components/site/PageDesign";
import { pageSample } from "@/components/site/page-sample";
import { designInfo, isDesignId, pageKindOf, roleForDesign } from "@/lib/homepage/designs";
import { getDraft, publishedDesign } from "@/lib/homepage/server";
import { sanitizeLayout } from "@/lib/homepage/schema";
import { getSiteSettings, themeCss } from "@/lib/settings";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Design preview", robots: { index: false, follow: false } };

/** The site with the DRAFT of a header, footer or page design, or a snapshot of one (?snapshot=ID). Outside (site), whose layout adds the published ones. */
export default async function DesignPreview({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ snapshot?: string }>;
}) {
  const { id } = await params;
  if (!(await getAdminOrNull(roleForDesign(id)))) notFound();
  if (!isDesignId(id) || id === "home") notFound();
  const { snapshot: snapshotId } = await searchParams;
  const snapshot = snapshotId ? await db.homepageSnapshot.findUnique({ where: { id: snapshotId, design: id } }) : null;
  if (snapshotId && !snapshot) notFound();
  const [settings, data, draft, header, footer, sample] = await Promise.all([
    getSiteSettings(),
    getHeaderData(),
    snapshot ? sanitizeLayout(snapshot.layout) : getDraft(id),
    publishedDesign("header"),
    publishedDesign("footer"),
    pageSample(id),
  ]);
  if (pageKindOf(id) && !sample) notFound();
  return (
    <>
      <SiteFonts settings={settings} />
      <DesignFonts designs={[id === "header" ? draft : header, id === "footer" ? draft : footer]} />
      <style href="site-theme" precedence="high">{themeCss(settings)}</style>
      <div className="sticky top-0 z-50 bg-amber-100 px-4 py-2 text-center font-sans text-sm text-amber-900 shadow-sm">
        <strong>Preview</strong> · {snapshot ? `Snapshot: ${snapshot.name}` : `Draft ${designInfo(id).noun}`} · not visible to the public.{" "}
        {/* A plain link, so the editor opens with the newest draft. */}
        <a href={`/admin/homepage?design=${id}`} className="underline">
          Back to the editor
        </a>
      </div>
      <SiteShell
        header={<SiteHeaderView settings={settings} {...data} design={id === "header" ? draft : header} />}
        footer={<SiteFooterView settings={settings} {...data} design={id === "footer" ? draft : footer} />}
      >
        {sample ? (
          <PageDesign as={sample.kind === "article" || sample.kind === "game" ? "article" : "div"} design={draft} parts={sample.parts} />
        ) : (
          <PublicHomepage />
        )}
      </SiteShell>
    </>
  );
}
