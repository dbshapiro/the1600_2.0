import Link from "next/link";
import { HomepageGrid } from "@/components/homepage/HomepageGrid";
import type { HomepageLayoutData } from "@/lib/homepage/types";
import { pageStyle } from "./PageColors";
import type { SiteData } from "./SiteHeaderView";

/** What the footer looks like, given its data. Apart from <SiteFooter> for the same reason as <SiteHeaderView>. */
export function SiteFooterView({
  settings,
  edition,
  items,
  design,
}: SiteData & { design?: HomepageLayoutData | null }) {
  if (design) {
    if (!design.blocks.length) return null;
    return (
      <footer className="mt-16 overflow-x-clip border-t border-rule bg-site" style={pageStyle(design.colors)}>
        <div className="mx-auto max-w-[1152px] px-4 py-10">
          <HomepageGrid blocks={design.blocks} site={{ settings, edition, items }} />
        </div>
      </footer>
    );
  }
  return (
    <footer className="mt-16 border-t border-rule bg-site">
      <div className="mx-auto max-w-6xl px-4 py-10 text-center">
        <Link href="/" className="font-heading text-3xl font-bold text-primary">
          {settings.siteName}
        </Link>
        {items.length > 0 && (
          <nav aria-label="Footer" className="mt-5">
            <ul className="flex flex-wrap justify-center gap-x-5 gap-y-2 font-ui text-xs font-semibold tracking-[0.1em] text-primary uppercase">
              {items.map((c) => (
                <li key={c.id}>
                  <Link href={`/category/${c.slug}`} className="hover:text-accent">
                    {c.name}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        )}
        <p className="mt-6 font-ui text-xs whitespace-pre-line text-muted">
          {settings.footerText || `© ${new Date().getFullYear()} ${settings.siteName}`}
        </p>
        <p className="mt-4">
          <Link href="/admin" className="font-ui text-[0.7rem] text-muted hover:text-accent">
            Admin
          </Link>
        </p>
      </div>
    </footer>
  );
}
