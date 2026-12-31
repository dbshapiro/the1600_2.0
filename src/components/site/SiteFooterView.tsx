import Link from "next/link";
import type { SiteIdentity } from "./SiteHeaderView";

/** What the footer looks like, given its data. Apart from <SiteFooter> for the same reason as <SiteHeaderView>. */
export function SiteFooterView({
  settings,
  categories,
}: {
  settings: SiteIdentity;
  categories: { id: string; name: string; slug: string }[];
}) {
  return (
    <footer className="mt-16 border-t border-rule bg-site">
      <div className="mx-auto max-w-6xl px-4 py-10 text-center">
        <Link href="/" className="font-heading text-3xl font-bold text-primary">
          {settings.siteName}
        </Link>
        {categories.length > 0 && (
          <nav aria-label="Footer" className="mt-5">
            <ul className="flex flex-wrap justify-center gap-x-5 gap-y-2 font-ui text-xs font-semibold tracking-[0.1em] text-primary uppercase">
              {categories.map((c) => (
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
