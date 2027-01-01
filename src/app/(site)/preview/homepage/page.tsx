import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getAdminOrNull } from "@/lib/auth";
import { db } from "@/lib/db";
import { DesignFonts } from "@/components/site/DesignFonts";
import { PageColors } from "@/components/site/PageColors";
import { HomepageGrid } from "@/components/homepage/HomepageGrid";
import { getLayoutRow, resolveLayout } from "@/lib/homepage/server";

// Always render fresh, and keep previews out of search engines.
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Homepage preview", robots: { index: false, follow: false } };

/**
 * Admin-only preview of the DRAFT homepage (or a snapshot via ?snapshot=ID),
 * rendered inside the real site header/footer. Non-admins get a 404 so the
 * page's existence isn't advertised.
 */
export default async function HomepagePreview({
  searchParams,
}: {
  searchParams: Promise<{ snapshot?: string }>;
}) {
  if (!(await getAdminOrNull())) notFound();
  const { snapshot: snapshotId } = await searchParams;

  let label: string;
  let json: unknown;
  if (snapshotId) {
    const snap = await db.homepageSnapshot.findUnique({ where: { id: snapshotId } });
    if (!snap) notFound();
    if (snap.design !== "home") redirect(`/preview/design/${snap.design}?snapshot=${snap.id}`);
    label = `Snapshot: ${snap.name}`;
    json = snap.layout;
  } else {
    const row = await getLayoutRow();
    label = "Draft homepage";
    json = row.draft;
  }
  const { blocks, colors, cards } = await resolveLayout(json);

  return (
    <>
      <div className="sticky top-0 z-50 bg-amber-100 px-4 py-2 text-center font-sans text-sm text-amber-900 shadow-sm">
        <strong>Preview</strong> · {label} · not visible to the public.{" "}
        <Link href="/admin/homepage" className="underline">
          Back to the builder
        </Link>
      </div>
      <PageColors colors={colors}>
        <DesignFonts designs={[{ blocks }]} />
        <div className="mx-auto max-w-[1152px] px-4 py-6">
          {blocks.length > 0 ? (
            <HomepageGrid blocks={blocks} cards={cards} />
          ) : (
            <p className="py-16 text-center font-ui text-muted">This layout is empty.</p>
          )}
        </div>
      </PageColors>
    </>
  );
}
