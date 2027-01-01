import Link from "next/link";
import { HomepageGrid } from "@/components/homepage/HomepageGrid";
import type { HomepageLayoutData } from "@/lib/homepage/types";
import { MediaImage, type MediaLike } from "./MediaImage";
import { pageStyle } from "./PageColors";
import { SectionNav, type NavItem } from "./SectionNav";

/** The parts of the site settings that show as text or a picture. */
export type SiteIdentity = { siteName: string; tagline: string; footerText: string; logo: MediaLike | null };

export type HeaderData = { edition: { slug: string; title: string } | null; items: NavItem[] };
/** Everything a header or footer block can show. */
export type SiteData = HeaderData & { settings: SiteIdentity };

/**
 * What the header looks like, given its data. Kept apart from <SiteHeader>,
 * which reads the database, so the Appearance preview can draw the same header
 * in the browser with settings that aren't saved yet.
 *
 * `design` is a header made in the site editor. Without one, this is the original.
 */
export function SiteHeaderView({ settings, edition, items, design }: SiteData & { design?: HomepageLayoutData | null }) {
  if (design) {
    if (!design.blocks.length) return null;
    return (
      // Clipped sideways only: the menu's lines reach the edges of the window, and its dropdowns hang below.
      <header className="overflow-x-clip bg-site" style={pageStyle(design.colors)}>
        <div className="mx-auto max-w-[1152px] px-4 pt-5">
          <HomepageGrid blocks={design.blocks} site={{ settings, edition, items }} />
        </div>
      </header>
    );
  }
  return (
    <header className="bg-site">
      <div className="mx-auto max-w-6xl px-4 pt-5 pb-6 text-center">
        {edition && (
          <p className="mb-4 font-ui text-[0.7rem] font-semibold tracking-[0.16em] text-muted uppercase">
            <Link href={`/edition/${edition.slug}`} className="hover:text-accent">
              {edition.title}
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
