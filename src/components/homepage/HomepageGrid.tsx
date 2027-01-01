import type { CSSProperties } from "react";
import { computeRules, layoutBottom, readingOrder, type BlockRules } from "@/lib/homepage/arrange";
import { GRID_GAP_X, GRID_GAP_Y, ROW_HEIGHT, type CardMap, type HomepageBlock } from "@/lib/homepage/types";
import type { SiteData } from "@/components/site/SiteHeaderView";
import { BlockContent } from "./BlockContent";

/**
 * Hairline column/row rules between stories. Drawn as absolutely positioned
 * lines in the middle of the column gap so they don't take up layout space.
 */
export function RuleLines({ rules }: { rules: BlockRules }) {
  return (
    <>
      {rules.left && (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-y-3 border-l border-rule"
          style={{ left: -GRID_GAP_X / 2 }}
        />
      )}
      {rules.top && <span aria-hidden className="pointer-events-none absolute inset-x-0 top-0 border-t border-rule" />}
    </>
  );
}

/**
 * Public homepage renderer.
 *
 * Desktop (≥768px): a 12-column CSS grid. Each block is placed on explicit
 * grid lines from its x/y/w/h, the same coordinates the builder uses. Rows are `minmax(ROW_HEIGHT, auto)`: exactly ROW_HEIGHT tall
 * (matching the builder) unless content needs more, in which case the row
 * grows instead of clipping text.
 *
 * Mobile (<768px): the grid turns into a single column in reading order
 * (top-to-bottom, then left-to-right), with a rule between stories.
 */
export function HomepageGrid({
  blocks,
  cards = {},
  site,
}: {
  blocks: HomepageBlock[];
  cards?: CardMap;
  /** For the header and footer, which also have no lines between blocks. */
  site?: SiteData;
}) {
  const ordered = readingOrder(blocks);
  const rules = site ? null : computeRules(blocks);
  // A menu along the bottom of the header is rounded up to whole rows. Let its last row be only as tall as it
  // needs, or the header's background would show as a strip between the menu and the page.
  const bottom = layoutBottom(blocks);
  const last = blocks.filter((b) => b.y + b.h === bottom);
  const endsWithMenu = !!site && bottom > 1 && last.every((b) => b.type === "menu" && b.h <= 2);
  const gridStyle = {
    ...(endsWithMenu && { gridTemplateRows: `repeat(${bottom - 1}, minmax(var(--hp-row), auto)) auto` }),
    "--hp-row": `${ROW_HEIGHT}px`,
    "--hp-gap-x": `${GRID_GAP_X}px`,
    "--hp-gap-y": `${GRID_GAP_Y}px`,
  } as CSSProperties;

  return (
    <div
      style={gridStyle}
      className="flex flex-col md:grid md:grid-cols-12 md:gap-x-[var(--hp-gap-x)] md:gap-y-[var(--hp-gap-y)] md:[grid-auto-rows:minmax(var(--hp-row),auto)]"
    >
      {ordered.map((b, i) => {
        const prev = ordered[i - 1];
        // On mobile, separate consecutive stories with a rule.
        const mobileRule =
          !site && !!prev && (b.type === "article" || b.type === "text") && (prev.type === "article" || prev.type === "text");
        const cellStyle = {
          "--gc": `${b.x + 1} / span ${b.w}`,
          "--gr": `${b.y + 1} / span ${b.h}`,
        } as CSSProperties;
        return (
          <div
            key={b.id}
            style={cellStyle}
            className={[
              "relative min-w-0 md:[grid-column:var(--gc)] md:[grid-row:var(--gr)]",
              b.type === "heading" ? "max-md:mt-6" : "",
              mobileRule ? "max-md:border-t max-md:border-rule" : "",
            ].join(" ")}
          >
            {rules && (
              <div className="hidden md:contents">
                <RuleLines rules={rules[b.id]} />
              </div>
            )}
            <BlockContent block={b} cards={cards} site={site} eager={b.y < 12} />
          </div>
        );
      })}
    </div>
  );
}
