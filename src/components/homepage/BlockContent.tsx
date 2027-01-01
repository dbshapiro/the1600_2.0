import Link from "next/link";
import { SiteBlockContent } from "@/components/site/SiteBlockContent";
import { PageBlockContent, type PageParts } from "@/components/site/PageBlockContent";
import { isPageBlock, type FieldOption, type PageKind } from "@/lib/homepage/designs";
import type { SiteData } from "@/components/site/SiteHeaderView";
import type { Align, CardMap, DividerBlock, HeadingBlock, HomepageBlock, TextBlock } from "@/lib/homepage/types";
import { ArticleCard } from "./ArticleCard";

export const alignClass = (align: Align = "left") => ({ left: "text-left", center: "text-center", right: "text-right" })[align];

/** Renders the inside of one homepage block (shared by the site and the builder). */
export function BlockContent({
  block,
  cards,
  site,
  parts,
  kind,
  fields,
  editing = false,
  eager = false,
}: {
  block: HomepageBlock;
  cards: CardMap;
  /** Needed by blocks that show part of the site, such as the logo. */
  site?: SiteData;
  /** Needed by the parts of an article, section… page. */
  parts?: PageParts;
  kind?: PageKind | null;
  fields?: readonly FieldOption[];
  editing?: boolean;
  eager?: boolean;
}) {
  switch (block.type) {
    case "article": {
      const article = cards[block.articleId];
      if (!article) {
        // Only reachable in the builder: the public renderer drops these blocks.
        return (
          <div className="flex h-full items-center justify-center border border-dashed border-neutral-400 p-3 text-center font-sans text-xs text-neutral-500">
            Article unavailable (unpublished or deleted). It will be hidden on the live site.
          </div>
        );
      }
      return <ArticleCard block={block} article={article} editing={editing} eager={eager} />;
    }
    case "heading":
      return <SectionHeading block={block} editing={editing} />;
    case "divider":
      return <Divider block={block} />;
    case "text":
      return <TextContent block={block} />;
    default:
      if (isPageBlock(block)) return <PageBlockContent block={block} parts={parts ?? {}} editing={editing} kind={kind} fields={fields} />;
      return site ? <SiteBlockContent block={block} site={site} editing={editing} /> : null;
  }
}

export function SectionHeading({ block, editing }: { block: HeadingBlock; editing?: boolean }) {
  const label = block.text || " ";
  return (
    <div className="flex h-full items-start border-t-2 border-primary pt-1.5">
      <h2 className={`w-full ${alignClass(block.align)} font-heading text-xl font-bold leading-7 text-primary`}>
        {block.href && !editing ? (
          <Link href={block.href} className="hover:underline">
            {label} <span aria-hidden className="text-accent">›</span>
          </Link>
        ) : (
          label
        )}
      </h2>
    </div>
  );
}

const DIVIDER: Record<NonNullable<DividerBlock["style"]>, string> = {
  thin: "border-t border-rule",
  thick: "border-t-[3px] border-primary",
  double: "border-t-4 border-double border-primary",
};

export function Divider({ block }: { block: DividerBlock }) {
  return (
    <div className="flex h-full items-center py-2" role="separator">
      <div className={`w-full ${DIVIDER[block.style ?? "thin"]}`} />
    </div>
  );
}

/** Wraps exactly like the editor's text box, so a block is the same height while typing as on the site. */
export function TextContent({ block }: { block: TextBlock }) {
  return (
    <div className={`h-full whitespace-pre-wrap break-words py-3 font-body text-base leading-relaxed text-ink ${alignClass(block.align)}`}>
      {block.text}
      {/* Browsers ignore a final line break unless something (here, an invisible character) follows it. */}
      {(!block.text || block.text.endsWith("\n")) && "\u200b"}
    </div>
  );
}
