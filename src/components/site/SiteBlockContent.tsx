import Link from "next/link";
import type { ReactNode } from "react";
import type { CardSize, SiteBlock } from "@/lib/homepage/types";
import { SITE_BLOCKS } from "@/lib/homepage/designs";
import { ADMIN_LINK, usualFooter } from "@/lib/homepage/wording";
import { MediaImage } from "./MediaImage";
import { SectionNav } from "./SectionNav";
import type { SiteData } from "./SiteHeaderView";

const NAME: Record<CardSize, string> = {
  sm: "text-3xl",
  md: "text-4xl sm:text-5xl",
  lg: "text-5xl sm:text-7xl md:text-8xl",
  xl: "text-6xl sm:text-8xl md:text-9xl",
};
const PICTURE: Record<CardSize, string> = { sm: "max-h-16", md: "max-h-28", lg: "max-h-40", xl: "max-h-64" };
const TEXT = { left: "text-left", center: "text-center", right: "text-right" };
const ROW = { left: "justify-start", center: "justify-center", right: "justify-end" };

/** A block that shows part of the site itself, such as its logo or menu. */
export function SiteBlockContent({
  block,
  site,
  editing = false,
  typing,
}: {
  block: SiteBlock;
  site: SiteData;
  editing?: boolean;
  /** The box its words are being typed in. */
  typing?: ReactNode;
}) {
  const align = block.align ?? "center";
  const inside = draw(block, site, editing, typing);
  if (!inside) {
    // Visitors see nothing; an editor needs something to click on.
    if (!editing) return null;
    return (
      <div className="flex h-full items-center justify-center border border-dashed border-neutral-400 px-3 font-sans text-xs text-neutral-500">
        {SITE_BLOCKS[block.type].label}: nothing to show yet
      </div>
    );
  }
  if (block.type === "menu") {
    // Across the whole page, its lines run to the edges of the screen, as in the original header.
    return <div className={block.w === 12 && !editing ? "mx-[calc(50%-50vw)]" : ""}>{inside}</div>;
  }
  return (
    <div className={`flex h-full items-center ${ROW[align]}`}>
      <div className={`min-w-0 max-w-full ${TEXT[align]}`}>{inside}</div>
    </div>
  );
}

function draw(block: SiteBlock, { settings, edition, items }: SiteData, editing: boolean, typing: ReactNode) {
  const words = (usual: string) => typing ?? (block.text || usual);
  const size = block.size ?? "md";
  switch (block.type) {
    case "logo":
    case "name": {
      const name = <span data-own className={`block font-heading leading-none font-bold tracking-tight text-primary ${NAME[size]}`}>{words(settings.siteName)}</span>;
      if (typing) return name; // not a link, or a click would leave the editor
      return (
        <Link href="/" className="inline-block max-w-full" aria-label={`${settings.siteName} home`}>
          {block.type === "logo" && settings.logo ? (
            <MediaImage media={settings.logo} alt={settings.siteName} priority className={`h-auto w-auto max-w-full ${PICTURE[size]}`} />
          ) : (
            name
          )}
        </Link>
      );
    }
    case "tagline":
      return words(settings.tagline) && <p data-own className="font-body text-sm text-muted italic">{words(settings.tagline)}</p>;
    case "edition":
      return (
        edition && (
          <p data-own className="font-ui text-[0.7rem] font-semibold tracking-[0.16em] text-muted uppercase">
            <Link href={`/edition/${edition.slug}`} className="hover:text-accent">
              {edition.title}
            </Link>
          </p>
        )
      );
    case "menu":
      return items.length > 0 && <SectionNav items={items} align={block.align ?? "center"} />;
    case "sections":
      return (
        items.length > 0 && (
          <nav aria-label="Sections list">
            <ul
              data-own
              className={`flex flex-wrap gap-x-5 gap-y-2 font-ui text-xs font-semibold tracking-[0.1em] text-primary uppercase ${ROW[block.align ?? "center"]}`}
            >
              {items.map((c) => (
                <li key={c.id}>
                  <Link href={`/category/${c.slug}`} className="hover:text-accent">
                    {c.name}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        )
      );
    case "footerText":
      return (
        <p data-own className="font-ui text-xs whitespace-pre-line text-muted">
          {words(usualFooter(settings))}
        </p>
      );
    case "adminLink":
      if (typing) return <span data-own className="font-ui text-[0.7rem] text-muted">{typing}</span>;
      return (
        <Link href="/admin" prefetch={editing ? false : undefined} data-own className="font-ui text-[0.7rem] text-muted hover:text-accent">
          {words(ADMIN_LINK)}
        </Link>
      );
  }
}
