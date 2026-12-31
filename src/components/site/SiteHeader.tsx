import type { SiteSettingsWithLogo } from "@/lib/settings";
import { getLatestEdition } from "@/lib/queries";
import { editionTitle, navCategories } from "./articles";
import { SiteHeaderView, type HeaderData } from "./SiteHeaderView";

// Masthead (large centered logo or site name) + edition line + section nav.
// This is a server component; only <SectionNav> ships JavaScript to the browser.
export async function SiteHeader({ settings }: { settings: SiteSettingsWithLogo }) {
  return <SiteHeaderView settings={settings} {...await getHeaderData()} />;
}

export async function getHeaderData(): Promise<HeaderData> {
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
}
