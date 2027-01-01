import type { ReactNode } from "react";
import { pageBlockLabel, type FieldOption, type PageKind } from "@/lib/homepage/designs";
import { PageText } from "./PageText";
import type { CardSize, HomepageBlock, PageBlock } from "@/lib/homepage/types";

/**
 * What each part of a page shows, by partKey(). Drawn on the server (see
 * page-parts.tsx) from a real article, section… and handed to the page or to
 * the site editor, so both show exactly the same thing. Empty parts are left out.
 */
export type PageParts = Record<string, ReactNode>;

export const partKey = (b: Pick<PageBlock, "type" | "field">) => (b.type === "pageField" ? `pageField:${b.field}` : b.type);

/** "All other fields" is every custom field that the design doesn't already have a place for. */
export function withMoreFields(parts: PageParts, blocks: readonly HomepageBlock[]): PageParts {
  const placed = new Set(blocks.flatMap((b) => (b.type === "pageField" ? [partKey(b)] : [])));
  const rest = Object.keys(parts).filter((key) => key.startsWith("pageField:") && !placed.has(key));
  if (!rest.length) return parts;
  return {
    ...parts,
    pageMoreFields: (
      <div className="space-y-6">
        {rest.map((key) => (
          <div key={key}>{parts[key]}</div>
        ))}
      </div>
    ),
  };
}

const TITLE: Record<CardSize, string> = {
  sm: "text-2xl sm:text-3xl",
  md: "text-3xl sm:text-4xl",
  lg: "text-4xl sm:text-5xl",
  xl: "text-4xl sm:text-6xl",
};
const SUMMARY: Record<CardSize, string> = { sm: "text-base", md: "text-lg", lg: "text-xl sm:text-2xl", xl: "text-2xl sm:text-3xl" };
const ALIGN = { left: "text-left", center: "text-center", right: "text-right" };
/** Parts that can be very long. The editor shows only the top of them. */
const LONG: PageBlock["type"][] = ["pageBody", "pageList", "pageCitations", "pageEmbed", "pageMoreFields"];

export function PageBlockContent({
  block,
  parts,
  editing = false,
  kind = null,
  fields,
  typing,
}: {
  block: PageBlock;
  parts: PageParts;
  editing?: boolean;
  /** These two are for the editor, to name a part that has nothing to show. */
  kind?: PageKind | null;
  fields?: readonly FieldOption[];
  /** The box its words are being typed in. */
  typing?: ReactNode;
}) {
  const own = typing ?? block.text;
  const part = own ? <PageText type={block.type} typing={!!typing}>{own}</PageText> : parts[partKey(block)];
  if (!part) {
    if (!editing) return null;
    return (
      <div className="flex min-h-10 items-center justify-center border border-dashed border-neutral-400 px-3 font-sans text-xs text-neutral-500">
        {pageBlockLabel(kind, block, fields)}: this example has none, so nothing shows
      </div>
    );
  }
  const size = block.type === "pageTitle" ? TITLE[block.size ?? "md"] : block.type === "pageSummary" ? SUMMARY[block.size ?? "md"] : "";
  const content = <div className={`py-2 break-words ${ALIGN[block.align ?? "left"]} ${size}`}>{part}</div>;
  if (!editing || !LONG.includes(block.type)) return content;
  return (
    <div className="relative max-h-[480px] overflow-hidden">
      {content}
      {/* Only reached by something taller than the limit. */}
      <div aria-hidden className="absolute inset-x-0 top-[400px] h-20 bg-linear-to-t from-site to-transparent" />
    </div>
  );
}
