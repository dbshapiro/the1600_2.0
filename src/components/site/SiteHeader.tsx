import Link from "next/link";
import type { SiteSettingsWithLogo } from "@/lib/settings";
import { getLatestEdition } from "@/lib/queries";
import { editionTitle, navCategories } from "./articles";
import { MediaImage } from "./MediaImage";
import { SectionNav, type NavItem } from "./SectionNav";

// Masthead (large centered logo or site name) + edition line + section nav.
// This is a server component; only <SectionNav> ships JavaScript to the browser.
export async function SiteHeader({ settings }: { settings: SiteSettingsWithLogo }) {
  const [categories, edition] = await Promise.all([navCategories(), getLatestEdition()]);
  const items: NavItem[] = categories.map((c) => ({
    id: c.id,
    name: c.name,
    slug: c.slug,
    children: c.children.map((ch) => ({ id: ch.id, name: ch.name, slug: ch.slug })),
  }));

  return (
    <header className="bg-site">
      <div className="mx-auto max-w-6xl px-4 pt-5 pb-6 text-center">
        {edition && (
          <p className="mb-4 font-ui text-[0.7rem] font-semibold tracking-[0.16em] text-muted uppercase">
            <Link href={`/edition/${edition.slug}`} className="hover:text-accent">
              {editionTitle(edition.label)}
            </Link>
          </p>
        )}
        <Link href="/" className="inline-block" aria-label={`${settings.siteName} home`}>
          {settings.logo ? (
            <MediaImage
              media={settings.logo}
              alt={settings.siteName}
              priority
              className="mx-auto h-auto max-h-40 w-auto max-w-full sm:max-w-[600px]"
            />
          ) : (
            <span className="block font-heading text-5xl leading-none font-bold tracking-tight text-primary sm:text-7xl md:text-8xl">
              {settings.siteName}
            </span>
          )}
        </Link>
        {settings.tagline && <p className="mt-3 font-body text-sm text-muted italic">{settings.tagline}</p>}
      </div>
      {items.length > 0 && <SectionNav items={items} />}
    </header>
  );
}
