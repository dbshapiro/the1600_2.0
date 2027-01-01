import type { CSSProperties } from "react";
import { BlockContent } from "@/components/homepage/BlockContent";
import { isPageBlock } from "@/lib/homepage/designs";
import { flow, type Band, type Column } from "@/lib/homepage/flow";
import { removeBlock } from "@/lib/homepage/grid";
import { GRID_GAP_X, ROW_HEIGHT, type HomepageBlock, type HomepageLayoutData } from "@/lib/homepage/types";
import { DesignFonts } from "./DesignFonts";
import { PageColors } from "./PageColors";
import { partKey, withMoreFields, type PageParts } from "./PageBlockContent";

/** A page made in the site editor, filled with one article, section… See flow.ts for how it stretches. */
export function PageDesign({ design: { blocks, colors }, parts, as: Tag = "div" }: { design: HomepageLayoutData; parts: PageParts; as?: "div" | "article" }) {
  parts = withMoreFields(parts, blocks);
  // An article without, say, a subtitle has no hole where one would be.
  const shown = blocks.filter((b) => isPageBlock(b) && !b.text && !parts[partKey(b)]).reduce((rest, b) => removeBlock(rest, b.id), blocks);
  return (
    <PageColors colors={colors}>
      <DesignFonts designs={[{ blocks }]} />
      <Tag className="mx-auto w-full max-w-[1152px] px-4 pt-6 pb-12">
        <Bands bands={flow(shown)} x={0} w={12} parts={parts} />
      </Tag>
    </PageColors>
  );
}

type Inside = { x: number; w: number; parts: PageParts };

/** On a phone everything is one column, in reading order. */
function Bands({ bands, x, w, parts }: Inside & { bands: Band<HomepageBlock>[] }) {
  return bands.map((band, i) => (
    <div
      key={i}
      className="mt-[min(var(--gap),2rem)] md:mt-[var(--gap)] md:grid"
      style={{ "--gap": `${band.gap * ROW_HEIGHT}px`, ...columns(w) } as CSSProperties}
    >
      {band.columns.map((c) => (
        <div
          key={c.x}
          className="min-w-0 md:mt-[var(--top)] md:[grid-column:var(--gc)]"
          style={{ "--top": `${c.top * ROW_HEIGHT}px`, "--gc": `${c.x - x + 1} / span ${c.w}` } as CSSProperties}
        >
          <Inner column={c} parts={parts} />
        </div>
      ))}
    </div>
  ));
}

function Inner({ column: c, parts }: { column: Column<HomepageBlock>; parts: PageParts }) {
  if ("block" in c) return <BlockContent block={c.block} cards={{}} parts={parts} />;
  if ("bands" in c) return <Bands bands={c.bands} x={c.x} w={c.w} parts={parts} />;
  const top = Math.min(...c.tangled.map((b) => b.y));
  return (
    <div className="md:grid" style={{ ...columns(c.w), gridAutoRows: `minmax(${ROW_HEIGHT}px, auto)` }}>
      {c.tangled.map((b) => (
        <div
          key={b.id}
          className="min-w-0 md:[grid-column:var(--gc)] md:[grid-row:var(--gr)]"
          style={{ "--gc": `${b.x - c.x + 1} / span ${b.w}`, "--gr": `${b.y - top + 1} / span ${b.h}` } as CSSProperties}
        >
          <BlockContent block={b} cards={{}} parts={parts} />
        </div>
      ))}
    </div>
  );
}

const columns = (n: number): CSSProperties => ({ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))`, columnGap: GRID_GAP_X });
