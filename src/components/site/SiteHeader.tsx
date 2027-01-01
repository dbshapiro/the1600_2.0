import { cache } from "react";
import { publishedDesign } from "@/lib/homepage/server";
import { DesignFonts } from "./DesignFonts";
import type { SiteSettingsWithLogo } from "@/lib/settings";
import { getLatestEdition } from "@/lib/queries";
import { editionTitle, navCategories } from "./articles";
import { SiteHeaderView, type HeaderData } from "./SiteHeaderView";

// Masthead (large centered logo or site name) + edition line + section nav.
// This is a server component; only <SectionNav> ships JavaScript to the browser.
export async function SiteHeader({ settings }: { settings: SiteSettingsWithLogo }) {
  const [data, design] = await Promise.all([getHeaderData(), publishedDesign("header")]);
  return (
    <>
      <DesignFonts designs={[design]} />
      <SiteHeaderView settings={settings} {...data} design={design} />
    </>
  );
}

/** Shared by the header and footer, so it's only loaded once per page. */
export const getHeaderData = cache(async (): Promise<HeaderData> => {
  const [categories, edition] = await Promise.all([navCategories(), getLatestEdition()]);
  return {
    edition: edition && { slug: edition.slug, title: editionTitle(edition.label) },
    items: categories.map((c) => ({
      id: c.id,
      name: c.name,
      slug: c.slug,
      children: c.children.map((ch) => ({ id: ch.id, name: ch.name, slug: ch.slug })),
    })),
  };
});
