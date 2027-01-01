import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getAdminOrNull } from "@/lib/auth";
import { PublicHomepage } from "@/components/homepage/PublicHomepage";
import { DesignFonts } from "@/components/site/DesignFonts";
import { getHeaderData } from "@/components/site/SiteHeader";
import { publishedDesign } from "@/lib/homepage/server";
import { PreviewFrame } from "./PreviewFrame";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Appearance preview", robots: { index: false, follow: false } };

/**
 * The homepage as visitors see it, for the preview in Admin → Appearance.
 * It's outside the (site) folder because that folder's layout adds the header,
 * footer and theme with the SAVED settings; <PreviewFrame> adds them with the
 * editor's. Non-admins get a 404, like the homepage preview.
 */
export default async function AppearancePreview() {
  if (!(await getAdminOrNull("SITE_EDIT"))) notFound();
  const [data, header, footer] = await Promise.all([getHeaderData(), publishedDesign("header"), publishedDesign("footer")]);
  return (
    <PreviewFrame {...data} header={header} footer={footer}>
      <DesignFonts designs={[header, footer]} />
      <PublicHomepage />
    </PreviewFrame>
  );
}
