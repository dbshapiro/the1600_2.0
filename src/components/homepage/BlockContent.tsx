import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { colorSlots, colorVars } from "@/lib/homepage/colors";
import { SiteBlockContent } from "@/components/site/SiteBlockContent";
import { PageBlockContent, type PageParts } from "@/components/site/PageBlockContent";
import { isPageBlock, type FieldOption, type PageKind } from "@/lib/homepage/designs";
import type { SiteData } from "@/components/site/SiteHeaderView";
import type { Align, CardMap, DividerBlock, HeadingBlock, HomepageBlock, TextBlock } from "@/lib/homepage/types";
import { textLook } from "@/lib/homepage/text-style";
import { ArticleCard } from "./ArticleCard";
import { RichWords } from "./RichWords";

const alignClass = (align: Align = "left") => ({ left: "text-left", center: "text-center", right: "text-right" })[align];

/** Gives what's inside a block the colors, font and so on chosen for it. A background gets some room at the sides, so text doesn't touch its edge. */
function BlockLook({ block, editing, children }: { block: HomepageBlock; editing?: boolean; children: ReactNode }) {
  const colors = colorVars(block.colors, colorSlots(block));
  const text = textLook(block.textStyle);
  // In the editor the box is always there. Adding it with the first choice would start what's inside over, and lose the cursor.
  if (!colors && !text && !editing) return children;
  const filled = !!block.colors?.bg;
  // The menu paints its own, because it can be wider than its block. A heading's line runs the whole width, so it has the room inside.
  const look = !filled || block.type === "menu" ? "" : block.type === "heading" ? "bg-site" : "bg-site px-3";
  return (
    <div className={`relative h-full ${look} ${text?.className ?? ""}`} style={{ ...colors, ...text?.vars, ...(filled && { "--menu-bg": "var(--c-bg)" }) } as CSSProperties}>
      {children}
    </div>
  );
}

type BlockProps = Parameters<typeof draw>[0];

/** Renders the inside of one homepage block (shared by the site and the builder). */
export function BlockContent(props: BlockProps) {
  const inside = draw(props);
  return inside && <BlockLook block={props.block} editing={props.editing}>{inside}</BlockLook>;
}

function draw({
  block,
  cards,
  site,
  parts,
  kind,
  fields,
  editing = false,
  eager = false,
  typing,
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
  /** In the editor, the box its words are being typed in. */
  typing?: ReactNode;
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
      return <SectionHeading block={block} editing={editing} typing={typing} />;
    case "divider":
      return <Divider block={block} />;
    case "text":
      return <TextContent block={block} typing={typing} />;
    default:
      if (isPageBlock(block)) return <PageBlockContent block={block} parts={parts ?? {}} editing={editing} kind={kind} fields={fields} typing={typing} />;
      return site ? <SiteBlockContent block={block} site={site} editing={editing} typing={typing} /> : null;
  }
}

/** The line above a heading is the headline color unless it has its own. */
const headingBox = (block: HeadingBlock) =>
  `flex h-full items-start border-t-2 border-[color:var(--c-line,var(--c-primary))] pt-1.5 ${block.colors?.bg ? "px-3 pb-1.5" : ""}`;

function SectionHeading({ block, editing, typing }: { block: HeadingBlock; editing?: boolean; typing?: ReactNode }) {
  const label = typing || block.text || " ";
  return (
    <div className={headingBox(block)}>
      <h2 data-own className={`w-full min-w-0 break-words ${alignClass(block.align)} font-heading text-xl font-bold leading-7 text-primary`}>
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
  thin: "border-t border-[color:var(--c-line,var(--c-border))]",
  thick: "border-t-[3px] border-[color:var(--c-line,var(--c-primary))]",
  double: "border-t-4 border-double border-[color:var(--c-line,var(--c-primary))]",
};

export function Divider({ block }: { block: DividerBlock }) {
  return (
    <div className="flex h-full items-center py-2" role="separator">
      <div className={`w-full ${DIVIDER[block.style ?? "thin"]}`} />
    </div>
  );
}

function TextContent({ block, typing }: { block: TextBlock; typing?: ReactNode }) {
  return (
    <div data-own className={`h-full whitespace-pre-wrap break-words py-3 font-body text-base leading-relaxed text-ink ${alignClass(block.align)}`}>
      {typing || <RichWords text={block.text} marks={block.marks} />}
      {/* Browsers ignore a final line break unless something (here, an invisible character) follows it. */}
      {!typing && (!block.text || block.text.endsWith("\n")) && "\u200b"}
    </div>
  );
}
