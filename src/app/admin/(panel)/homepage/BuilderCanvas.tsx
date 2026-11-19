"use client";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import ReactGridLayout, { useContainerWidth, verticalCompactor, type Layout } from "react-grid-layout";
import { createScaledStrategy } from "react-grid-layout/core";
// react-grid-layout ships plain CSS for item positioning, the drag placeholder
// and the resize handles. App Router lets client components import global CSS.
import "react-grid-layout/css/styles.css";
import "react-resizable/css/styles.css";
import { BlockContent } from "@/components/homepage/BlockContent";
import { RuleLines } from "@/components/homepage/HomepageGrid";
import { computeRules, layoutBottom, type BlockRules } from "@/lib/homepage/arrange";
import {
  CANVAS_WIDTH,
  GRID_COLUMNS,
  GRID_GAP_X,
  GRID_GAP_Y,
  ROW_HEIGHT,
  type ArticleBlock,
  type CardMap,
  type HomepageBlock,
} from "@/lib/homepage/types";

/** Gutter around the canvas, matching the public page's px-4. */
const PAD_X = 16;
/** Room above the first row for the selected block's floating toolbar. */
const PAD_TOP = 52;

type Props = {
  blocks: HomepageBlock[];
  cards: CardMap;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onBlocksChange: (update: (prev: HomepageBlock[]) => HomepageBlock[]) => void;
  /** Ids of freshly added blocks that should grow to fit their content once measured. */
  pendingFit: React.RefObject<Set<string>>;
};

/**
 * The drag-and-drop canvas.
 *
 * It is drawn at the real desktop width (CANVAS_WIDTH) so headlines wrap the
 * same as on the live site, then shrunk with a CSS transform to fit the admin
 * screen. react-grid-layout v2's `createScaledStrategy(scale)` tells the grid
 * about that transform so mouse movements are converted back correctly.
 */
export function BuilderCanvas({ blocks, cards, selectedId, onSelect, onBlocksChange, pendingFit }: Props) {
  // v2 hook: measures the wrapper with a ResizeObserver. `mounted` is false
  // during server rendering, when there's no width yet.
  const { width, containerRef, mounted } = useContainerWidth();
  const scale = Math.min(1, width / (CANVAS_WIDTH + PAD_X * 2)) || 1;
  const strategy = useMemo(() => createScaledStrategy(scale), [scale]);

  const layout: Layout = useMemo(
    () =>
      blocks.map((b) => ({
        i: b.id,
        x: b.x,
        y: b.y,
        w: b.w,
        h: b.h,
        minW: b.type === "article" ? 2 : 1,
        minH: 1,
      })),
    [blocks],
  );
  const rules = useMemo(() => computeRules(blocks), [blocks]);

  // Copy positions back into our blocks after a drag/resize/compaction.
  // Returning `prev` unchanged when nothing moved avoids a re-render loop.
  const handleLayoutChange = useCallback(
    (next: Layout) => {
      onBlocksChange((prev) => {
        const byId = new Map(next.map((l) => [l.i, l]));
        let changed = false;
        const out = prev.map((b) => {
          const l = byId.get(b.id);
          if (!l || (l.x === b.x && l.y === b.y && l.w === b.w && l.h === b.h)) return b;
          changed = true;
          return { ...b, x: l.x, y: l.y, w: l.w, h: l.h };
        });
        return changed ? out : prev;
      });
    },
    [onBlocksChange],
  );

  const update = useCallback(
    (id: string, patch: Partial<HomepageBlock>) =>
      onBlocksChange((prev) => prev.map((b) => (b.id === id ? ({ ...b, ...patch } as HomepageBlock) : b))),
    [onBlocksChange],
  );
  const remove = useCallback(
    (id: string) => {
      onBlocksChange((prev) => prev.filter((b) => b.id !== id));
      onSelect(null);
    },
    [onBlocksChange, onSelect],
  );

  // Extra empty rows at the bottom give room to drag blocks downward.
  const rows = layoutBottom(blocks) + 6;
  const innerHeight = PAD_TOP + rows * ROW_HEIGHT + 24;

  return (
    <div
      ref={containerRef}
      className="relative rounded-lg border border-neutral-300 bg-white shadow-sm"
      style={{ height: innerHeight * scale }}
    >
      {mounted && (
        <div
          className="hp-theme absolute left-0 top-0 origin-top-left bg-site font-body text-ink"
          style={{
            width: CANVAS_WIDTH + PAD_X * 2,
            height: innerHeight,
            padding: `${PAD_TOP}px ${PAD_X}px 24px`,
            transform: `scale(${scale})`,
          }}
          onMouseDown={(e) => {
            // Clicking empty paper deselects.
            const t = e.target as HTMLElement;
            if (t === e.currentTarget || t.classList.contains("react-grid-layout")) onSelect(null);
          }}
        >
          {blocks.length === 0 && (
            <div className="pointer-events-none absolute inset-x-0 top-40 text-center font-sans text-neutral-400">
              <p className="text-2xl">Empty front page</p>
              <p className="mt-2 text-base">Use “Add all articles from edition” above to get started.</p>
            </div>
          )}
          <ReactGridLayout
            width={CANVAS_WIDTH}
            layout={layout}
            gridConfig={{
              cols: GRID_COLUMNS,
              rowHeight: ROW_HEIGHT,
              margin: [GRID_GAP_X, GRID_GAP_Y],
              containerPadding: [0, 0],
            }}
            dragConfig={{ enabled: true, handle: ".hp-drag", cancel: ".hp-nodrag" }}
            resizeConfig={{ enabled: true, handles: ["se", "e", "s"] }}
            compactor={verticalCompactor}
            positionStrategy={strategy}
            onLayoutChange={handleLayoutChange}
            style={{ minHeight: rows * ROW_HEIGHT }}
          >
            {blocks.map((b) => (
              <div
                key={b.id}
                data-block-id={b.id}
                className={`group ${b.id === selectedId ? "z-30" : "hover:z-20"}`}
                onMouseDownCapture={() => onSelect(b.id)}
              >
                <GridBlock
                  block={b}
                  cards={cards}
                  rules={rules[b.id]}
                  selected={b.id === selectedId}
                  scale={scale}
                  onChange={(patch) => update(b.id, patch)}
                  onRemove={() => remove(b.id)}
                  pendingFit={pendingFit}
                />
              </div>
            ))}
          </ReactGridLayout>
        </div>
      )}
    </div>
  );
}

function GridBlock({
  block,
  cards,
  rules,
  selected,
  scale,
  onChange,
  onRemove,
  pendingFit,
}: {
  block: HomepageBlock;
  cards: CardMap;
  rules: BlockRules;
  selected: boolean;
  scale: number;
  onChange: (patch: Partial<HomepageBlock>) => void;
  onRemove: () => void;
  pendingFit: React.RefObject<Set<string>>;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [neededRows, setNeededRows] = useState<number | null>(null);
  const card = block.type === "article" ? cards[block.articleId] : undefined;
  // Keep the latest onChange in a ref so `measure` doesn't change identity on
  // every render (which would re-run the effects below each time).
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  });

  // Detect clipped content: in the builder each block has a fixed height,
  // while the live site lets rows grow. Flag it so the manager can "Fit".
  const measure = useCallback((applyPendingFit = false) => {
    const el = box.current;
    if (!el) return;
    const overflow = el.scrollHeight > el.clientHeight + 2;
    const rows = Math.ceil(el.scrollHeight / ROW_HEIGHT);
    setNeededRows(overflow ? rows : null);
    if (applyPendingFit && pendingFit.current.has(block.id)) {
      pendingFit.current.delete(block.id);
      if (overflow) onChangeRef.current({ h: rows });
    }
  }, [block.id, pendingFit]);

  useLayoutEffect(() => {
    measure();
  }, [measure, block, card]);

  useEffect(() => {
    let alive = true;
    // Web fonts change text height once they load, so measure again then.
    document.fonts?.ready.then(() => alive && measure(true));
    const el = box.current;
    const ro = el ? new ResizeObserver(() => measure()) : null;
    if (el && ro) ro.observe(el);
    return () => {
      alive = false;
      ro?.disconnect();
    };
  }, [measure]);

  // Undo the canvas shrink so controls stay a readable size.
  const counterScale = { transform: `scale(${1 / scale})` };
  // Anchor the toolbar to whichever edge keeps it on screen.
  const alignRight = block.x + block.w / 2 > GRID_COLUMNS / 2;

  return (
    <>
      <div
        ref={box}
        className={[
          "hp-drag absolute inset-0 cursor-move overflow-hidden",
          selected
            ? "outline-2 outline-offset-2 outline-blue-600 outline"
            : "group-hover:outline group-hover:outline-1 group-hover:outline-offset-2 group-hover:outline-blue-300",
        ].join(" ")}
      >
        {selected && block.type === "heading" ? (
          <div className="flex h-full items-start border-t-2 border-primary pt-1.5">
            <input
              autoFocus
              value={block.text}
              maxLength={200}
              onChange={(e) => onChange({ text: e.target.value })}
              aria-label="Heading text"
              className="hp-nodrag w-full cursor-text bg-transparent font-heading text-xl font-bold leading-7 text-primary outline-none"
            />
          </div>
        ) : selected && block.type === "text" ? (
          <textarea
            autoFocus
            value={block.text}
            maxLength={5000}
            onChange={(e) => onChange({ text: e.target.value })}
            aria-label="Text"
            className="hp-nodrag h-full w-full cursor-text resize-none bg-transparent py-3 font-body text-base leading-relaxed text-ink outline-none"
          />
        ) : (
          <BlockContent block={block} cards={cards} editing />
        )}
      </div>
      <RuleLines rules={rules} />

      {neededRows && (
        <button
          type="button"
          onClick={() => onChange({ h: neededRows })}
          title="Some content is cut off in the builder. On the live site the row grows to fit, but sizing the block to fit keeps the layout predictable."
          className="absolute bottom-1 left-1 z-10 origin-bottom-left rounded bg-amber-500 px-2 py-0.5 font-sans text-xs font-medium text-white shadow hover:bg-amber-600"
          style={counterScale}
        >
          Content cut off · Fit height
        </button>
      )}

      {selected ? (
        <div
          className={`absolute bottom-full mb-2 ${alignRight ? "right-0 origin-bottom-right" : "left-0 origin-bottom-left"}`}
          style={counterScale}
        >
          <ControlBar block={block} onChange={onChange} onRemove={onRemove} slug={card?.slug} />
        </div>
      ) : (
        <span
          className="hp-drag absolute left-1 top-1 z-10 hidden origin-top-left cursor-move rounded bg-neutral-900/80 px-1.5 py-0.5 font-sans text-xs text-white group-hover:block"
          style={counterScale}
          title="Drag to move"
        >
          ⠿ Move
        </span>
      )}
    </>
  );
}

const SIZES: { value: NonNullable<ArticleBlock["size"]>; label: string }[] = [
  { value: "sm", label: "S" },
  { value: "md", label: "M" },
  { value: "lg", label: "L" },
  { value: "xl", label: "XL" },
];
const POSITIONS: { value: NonNullable<ArticleBlock["imagePosition"]>; label: string }[] = [
  { value: "top", label: "Top" },
  { value: "left", label: "Left" },
  { value: "right", label: "Right" },
];
const SHOW_KEYS: { key: keyof ArticleBlock["show"]; label: string }[] = [
  { key: "kicker", label: "Section" },
  { key: "title", label: "Title" },
  { key: "subtitle", label: "Subtitle" },
  { key: "byline", label: "Byline" },
  { key: "image", label: "Image" },
];

const seg = (active: boolean) =>
  `px-2 py-1 text-xs ${active ? "bg-neutral-900 text-white" : "bg-white text-neutral-700 hover:bg-neutral-100"}`;

/** Floating toolbar for the selected block. Not inside the drag handle, so its buttons stay clickable. */
function ControlBar({
  block,
  onChange,
  onRemove,
  slug,
}: {
  block: HomepageBlock;
  onChange: (patch: Partial<HomepageBlock>) => void;
  onRemove: () => void;
  slug?: string;
}) {
  return (
    <div className="flex items-center gap-2 whitespace-nowrap rounded-md border border-neutral-300 bg-white px-1.5 py-1 font-sans text-neutral-800 shadow-lg">
      <span className="hp-drag cursor-move rounded px-1.5 py-1 text-sm text-neutral-500 hover:bg-neutral-100" title="Drag to move">
        ⠿
      </span>

      {block.type === "article" && (
        <>
          <div className="flex overflow-hidden rounded border border-neutral-300" role="group" aria-label="Show">
            {SHOW_KEYS.map(({ key, label }) => {
              const on = block.show[key] ?? true;
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={on}
                  onClick={() => onChange({ show: { ...block.show, [key]: !on } })}
                  className={`${seg(on)} border-r border-neutral-300 last:border-r-0`}
                >
                  {on ? "✓ " : ""}
                  {label}
                </button>
              );
            })}
          </div>
          <Segmented
            label="Size"
            options={SIZES}
            value={block.size ?? "md"}
            onChange={(size) => onChange({ size })}
          />
          <Segmented
            label="Image"
            options={POSITIONS}
            value={block.imagePosition ?? "top"}
            onChange={(imagePosition) => onChange({ imagePosition })}
          />
          {slug && (
            <a
              href={`/article/${slug}`}
              target="_blank"
              rel="noreferrer"
              className="px-1 text-xs text-neutral-600 hover:underline"
            >
              Open ↗
            </a>
          )}
        </>
      )}

      {block.type === "heading" && (
        <label className="flex items-center gap-1 text-xs text-neutral-600">
          Link
          <input
            value={block.href ?? ""}
            onChange={(e) => onChange({ href: e.target.value || undefined })}
            placeholder="/category/news (optional)"
            className="w-48 rounded border border-neutral-300 px-1.5 py-0.5 text-xs"
          />
        </label>
      )}
      {(block.type === "heading" || block.type === "text") && (
        <span className="text-xs text-neutral-500">Type directly in the block to edit</span>
      )}

      {block.type === "divider" && (
        <Segmented
          label="Style"
          options={[
            { value: "thin", label: "Thin" },
            { value: "thick", label: "Thick" },
            { value: "double", label: "Double" },
          ]}
          value={block.style ?? "thin"}
          onChange={(style) => onChange({ style })}
        />
      )}

      <button
        type="button"
        onClick={onRemove}
        className="rounded px-2 py-1 text-xs text-red-600 hover:bg-red-50"
        title="Remove from the page (Delete key)"
      >
        Remove
      </button>
    </div>
  );
}

function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex items-center gap-1">
      <span className="text-xs text-neutral-500">{label}</span>
      <div className="flex overflow-hidden rounded border border-neutral-300" role="group" aria-label={label}>
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={o.value === value}
            onClick={() => onChange(o.value)}
            className={`${seg(o.value === value)} border-r border-neutral-300 last:border-r-0`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}
