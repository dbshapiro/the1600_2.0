"use client";
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Editor } from "@tiptap/react";
import { BlockContent } from "@/components/homepage/BlockContent";
import { RichWords } from "@/components/homepage/RichWords";
import type { FontChoices } from "@/components/admin/FontOptions";
import { popoutIsActive } from "@/components/admin/Popout";
import { EditableText } from "./EditableText";
import { TextStyleBar } from "./TextStyleBar";
import { RuleLines } from "@/components/homepage/HomepageGrid";
import { pageStyle } from "@/components/site/PageColors";
import type { Colors } from "@/lib/homepage/colors";
import { computeRules, layoutBottom, SAMPLE_HEADING, type BlockRules } from "@/lib/homepage/arrange";
import { isPageBlock, isSiteBlock, pageBlockLabel, SITE_BLOCKS, type DesignId, type FieldOption, type PageKind } from "@/lib/homepage/designs";
import { withMoreFields, type PageParts } from "@/components/site/PageBlockContent";
import type { SiteData } from "@/components/site/SiteHeaderView";
import { fitsText, heightWithPhoto } from "@/lib/homepage/fit";
import { textSlots, withStyle } from "@/lib/homepage/text-style";
import { isMultiline, usualWords, wordsFrom, type WordingInfo } from "@/lib/homepage/wording";
import { columnStep, drop, fitHeights, place, removeBlock, roomAt, snapMove, snapResize, type Edge } from "@/lib/homepage/grid";
import {
  CANVAS_WIDTH,
  GRID_GAP_X,
  MAX_BLOCK_ROWS,
  MAX_HEADING,
  ROW_HEIGHT,
  type Align,
  type ArticleBlock,
  type CardMap,
  type GridPos,
  type HomepageBlock,
} from "@/lib/homepage/types";

const loadTextEditor = () => import("./TextEditor");
const TextEditor = lazy(loadTextEditor);

/** Gutter around the canvas, matching the public page's px-4. */
const PAD_X = 16;
/** Room above the first row for the selected block's floating toolbar. */
const PAD_TOP = 92;
/** How far the mouse must move before a click counts as a drag, in px. */
const DRAG_THRESHOLD = 4;
const STEP = columnStep(CANVAS_WIDTH);

const minWidth = (b: HomepageBlock) => (b.type === "article" ? 2 : 1);
/** Grid cells → px on the canvas. */
const toPx = (p: GridPos) => ({ left: p.x * STEP, top: p.y * ROW_HEIGHT, width: p.w * STEP - GRID_GAP_X, height: p.h * ROW_HEIGHT });

export type PageFill = { kind: PageKind; parts: PageParts; fields: FieldOption[]; words?: WordingInfo["words"] };

type Props = {
  design: DesignId;
  blocks: HomepageBlock[];
  /** The whole page's own colors. */
  colors: Colors | undefined;
  cards: CardMap;
  site: SiteData;
  /** The fonts to choose from. */
  fonts: FontChoices;
  /** What fills the parts of an article, section… page. Null for the other designs. */
  page: PageFill | null;
  /** Draw thin lines between stories, as the homepage does. */
  ruled: boolean;
  /** What to say on an empty page: a headline and what to do about it. */
  empty: [string, string];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  /** Open the Colors box for the selected block. */
  onColors: () => void;
  /** An empty spot was double-clicked: put text there. */
  onAddText: (room: GridPos) => void;
  onBlocksChange: (update: (prev: HomepageBlock[]) => HomepageBlock[]) => void;
  /** Called with the corrected page when some blocks were too short or too tall for their content. */
  onFit: (blocks: HomepageBlock[]) => void;
};

/** A drag in progress. `preview` is the whole page as it would be if the mouse were released now. */
type Drag = { id: string; edge: Edge | null; dx: number; dy: number; from: GridPos; preview: HomepageBlock[] };

/**
 * The drag-and-drop canvas.
 *
 * It is drawn at the real desktop width (CANVAS_WIDTH) so headlines wrap the
 * same as on the live site, then shrunk with a CSS transform to fit the admin
 * screen. Mouse distances are divided by that scale to get canvas px.
 *
 * Where things land is decided in src/lib/homepage/grid.ts; this file only
 * draws it and listens to the mouse and keyboard.
 */
export function BuilderCanvas({ design, blocks, colors, cards, site, fonts: fontChoices, page: pageFill, ruled, empty, selectedId, onSelect, onColors, onAddText, onBlocksChange, onFit }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const paper = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0); // 0 until measured in the browser
  const [drag, setDrag] = useState<Drag | null>(null);
  const cancelDrag = useRef<(() => void) | null>(null);
  const scale = Math.min(1, width / (CANVAS_WIDTH + PAD_X * 2));

  useLayoutEffect(() => {
    const el = container.current!;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => () => cancelDrag.current?.(), []);
  useEffect(() => void loadTextEditor(), []); // in the background, so it's there by the time it's needed

  const shown = drag?.preview ?? blocks;
  const page = useMemo(() => pageFill && { ...pageFill, parts: withMoreFields(pageFill.parts, blocks) }, [pageFill, blocks]);
  const rules = useMemo(() => computeRules(shown), [shown]);

  // Keep blocks as tall as their content: exactly for text, at least for the
  // rest. A block's own height doesn't affect what's measured, so once heights
  // are corrected this finds nothing more to do. Being a layout effect, it runs
  // before the browser paints, so the wrong height is never seen.
  const fonts = useFontsLoaded(paper, width > 0);
  const dragging = !!drag;
  const onFitRef = useRef(onFit);
  useLayoutEffect(() => {
    onFitRef.current = onFit;
  });
  useLayoutEffect(() => {
    if (!paper.current || !fonts || dragging) return;
    const needed = measureRows(paper.current);
    const heights: Record<string, number> = {};
    // A photo story made too short grows back into the space it just left, and
    // only pushes if that's taken, so its height is set before the rest closes up.
    const grown = blocks.map((b) => {
      if (fitsText(b, cards)) heights[b.id] = needed[b.id];
      else if (b.h < needed[b.id] && (b.type !== "article" || cards[b.articleId])) return { ...b, h: needed[b.id] };
      return b;
    });
    const fitted = fitHeights(grown, heights);
    if (fitted.some((b, i) => b !== blocks[i])) onFitRef.current(fitted);
  }, [blocks, cards, fonts, dragging]);

  function changeBlock(id: string, patch: Partial<HomepageBlock>) {
    onBlocksChange((prev) => {
      const old = prev.find((b) => b.id === id);
      if (!old) return prev;
      const changed = { ...old, ...patch } as HomepageBlock;
      const next = prev.map((b) => (b.id === id ? changed : b));
      // Image switched on: the block was only as tall as its text, so make room for the photo.
      const photoAdded = changed.type === "article" && fitsText(old, cards) && !fitsText(changed, cards);
      return photoAdded ? fitHeights(next, { [id]: heightWithPhoto(changed) }) : next;
    });
  }

  function startDrag(e: React.PointerEvent, block: HomepageBlock, edge: Edge | null) {
    if (e.button !== 0) return;
    const from: GridPos = { x: block.x, y: block.y, w: block.w, h: block.h };
    const pointer = { x: e.clientX, y: e.clientY };
    // Measured from the paper, not the window, so scrolling mid-drag counts as movement.
    const onPaper = () => {
      const r = paper.current!.getBoundingClientRect();
      return { x: (pointer.x - r.left) / scale, y: (pointer.y - r.top) / scale };
    };
    const origin = onPaper();
    const fitted = new Set(blocks.filter((b) => fitsText(b, cards)).map((b) => b.id));
    let result: HomepageBlock[] | null = null;
    let frame = 0;

    const update = () => {
      const now = onPaper();
      const dx = now.x - origin.x;
      const dy = now.y - origin.y;
      if (!result && Math.hypot(dx, dy) * scale < DRAG_THRESHOLD) return;
      result = edge
        ? place(blocks, block.id, snapResize(from, edge, dx, dy, CANVAS_WIDTH, minWidth(block)))
        : drop(blocks, block.id, snapMove(from, dx, dy, CANVAS_WIDTH), fitted);
      setDrag({ id: block.id, edge, dx, dy, from, preview: result });
    };
    // Scroll the page when the mouse is held near the top or bottom.
    let last = performance.now();
    const autoScroll = (now: number) => {
      frame = requestAnimationFrame(autoScroll);
      const ms = Math.min(50, now - last);
      last = now;
      if (!result) return;
      const past = Math.min(0, pointer.y - 140) + Math.max(0, pointer.y - (window.innerHeight - 70));
      if (!past) return;
      window.scrollBy(0, Math.max(-1, Math.min(1, past / 80)) * ms); // up to 1000 px a second
      update();
    };
    const move = (ev: PointerEvent) => {
      if (!ev.buttons) return stop(); // the button was let go where we couldn't see it, such as over a right-click menu
      pointer.x = ev.clientX;
      pointer.y = ev.clientY;
      update();
    };
    const stop = () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", stop);
      window.removeEventListener("keydown", onKey, true);
      cancelDrag.current = null;
      setDrag(null);
    };
    const finish = () => {
      const final = result;
      stop();
      onSelect(block.id);
      if (!final) return;
      const same = final.every((b, i) => b.x === blocks[i].x && b.y === blocks[i].y && b.w === blocks[i].w && b.h === blocks[i].h);
      if (!same) onBlocksChange(() => final);
    };
    // Escape cancels. Other keys do nothing until the block is dropped, because
    // dropping puts back the page as it was, plus the move, and would lose their change.
    const onKey = (ev: KeyboardEvent) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (ev.key === "Escape") stop();
    };
    cancelDrag.current?.();
    cancelDrag.current = stop;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", stop);
    window.addEventListener("keydown", onKey, true);
    frame = requestAnimationFrame(autoScroll);
  }

  // Arrow keys move the selected block one cell; with Shift they resize it.
  useEffect(() => {
    if (!selectedId) return;
    const onKey = (e: KeyboardEvent) => {
      if (popoutIsActive()) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))) return;
      const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!dir || e.metaKey || e.ctrlKey || e.altKey) return;
      e.preventDefault();
      const [dx, dy] = [dir[0] * STEP, dir[1] * ROW_HEIGHT];
      onBlocksChange((prev) => {
        const b = prev.find((x) => x.id === selectedId);
        if (!b || (e.shiftKey && dir[1] && fitsText(b, cards))) return prev;
        const to = e.shiftKey ? snapResize(b, "se", dx, dy, CANVAS_WIDTH, minWidth(b)) : snapMove(b, dx, dy, CANVAS_WIDTH);
        if (to.x === b.x && to.y === b.y && to.w === b.w && to.h === b.h) return prev;
        return place(prev, selectedId, to);
      });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedId, cards, onBlocksChange]);

  // Extra empty rows at the bottom give room to drag blocks downward.
  const rows = Math.max(layoutBottom(shown), layoutBottom(blocks)) + 6;
  const innerHeight = PAD_TOP + rows * ROW_HEIGHT + 24;
  const target = drag && !drag.edge ? drag.preview.find((b) => b.id === drag.id) : undefined;

  return (
    <div
      ref={container}
      className="relative rounded-lg border border-neutral-300 bg-white shadow-sm"
      style={{ height: innerHeight * (scale || 1) }}
    >
      {width > 0 && (
        <div
          className={`hp-theme absolute left-0 top-0 origin-top-left select-none bg-site font-body text-ink ${drag ? (drag.edge ? "" : "cursor-grabbing") : ""}`}
          style={{
            ...pageStyle(colors),
            width: CANVAS_WIDTH + PAD_X * 2,
            height: innerHeight,
            padding: `${PAD_TOP}px ${PAD_X}px 24px`,
            transform: `scale(${scale})`,
          }}
          onPointerDown={(e) => {
            // Clicking empty paper deselects.
            if (!(e.target as HTMLElement).closest("[data-block-id]")) onSelect(null);
          }}
          onDoubleClick={(e) => {
            if ((e.target as HTMLElement).closest("[data-block-id]")) return;
            const r = paper.current!.getBoundingClientRect();
            const [x, y] = [Math.floor((e.clientX - r.left) / scale / STEP), Math.floor((e.clientY - r.top) / scale / ROW_HEIGHT)];
            const room = y >= 0 && y < rows ? roomAt(blocks, x, y, 4) : null;
            if (room) onAddText(room);
          }}
        >
          <div ref={paper} className="relative" style={{ height: rows * ROW_HEIGHT }}>
            <GridOverlay strong={!!drag} scale={scale} />
            {blocks.length === 0 && (
              <div className="pointer-events-none absolute inset-x-0 top-28 text-center font-sans text-neutral-500">
                <p className="text-2xl">{empty[0]}</p>
                <p className="mt-2 text-base">{empty[1]}</p>
              </div>
            )}
            {target && (
              <div aria-hidden className="absolute rounded-sm bg-blue-500/15 outline-2 outline-blue-600 outline" style={toPx(target)} />
            )}
            {shown.map((b) => {
              const moving = !!target && b.id === drag!.id;
              const selected = b.id === selectedId;
              const px = toPx(moving ? drag!.from : b);
              return (
                <div
                  key={b.id}
                  data-block-id={b.id}
                  tabIndex={0}
                  role="group"
                  aria-label={blockLabel(b, cards, page)}
                  onKeyDown={(e) => {
                    // Stop typing, so the arrow and Delete keys work on the block itself.
                    if (e.key === "Escape" && e.target !== e.currentTarget) e.currentTarget.focus({ preventScroll: true });
                    if (e.key === "Enter" && !e.metaKey && !e.ctrlKey && e.target === e.currentTarget) onSelect(b.id);
                  }}
                  onPointerDown={(e) => {
                    const t = e.target as HTMLElement;
                    const edge = t.closest<HTMLElement>("[data-edge]")?.dataset.edge as Edge | undefined;
                    if (!edge && !t.closest("[data-grip]") && t.closest("button, a, input, textarea, [data-nodrag]")) return;
                    startDrag(e, b, edge ?? null);
                  }}
                  className={[
                    "group absolute focus:outline-none",
                    moving
                      ? "z-30 cursor-grabbing bg-site opacity-80 shadow-2xl"
                      : drag?.id === b.id
                        ? "z-30"
                        : `${selected ? "z-30" : "hover:z-20"} motion-safe:transition-[left,top] motion-safe:duration-150`,
                  ].join(" ")}
                  style={moving ? { ...px, left: px.left + drag!.dx, top: px.top + drag!.dy } : px}
                >
                  <GridBlock
                    design={design}
                    block={b}
                    cards={cards}
                    site={site}
                    fonts={fontChoices}
                    page={page}
                    rules={moving || !ruled ? NO_RULES : rules[b.id]}
                    selected={selected}
                    dragging={!!drag}
                    resizing={!!drag?.edge && drag.id === b.id}
                    scale={scale}
                    onChange={(patch) => changeBlock(b.id, patch)}
                    onColors={onColors}
                    onRemove={() => {
                      onBlocksChange((prev) => removeBlock(prev, b.id));
                      onSelect(null);
                    }}
                  />
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

/** Counts up each time web fonts finish loading, since text changes height then. 0 = not ready to measure. */
function useFontsLoaded(paper: React.RefObject<HTMLDivElement | null>, drawn: boolean) {
  const [loads, setLoads] = useState(0);
  useEffect(() => {
    if (!drawn) return;
    let alive = true;
    const done = () => alive && setLoads((n) => n + 1);
    const start = () => {
      // The font stylesheet has arrived; laying the text out is what makes the browser request the fonts.
      void paper.current?.offsetHeight;
      document.fonts.ready.then(done);
      document.fonts.addEventListener("loadingdone", done);
    };
    if (document.readyState === "complete") start();
    else window.addEventListener("load", start, { once: true });
    return () => {
      alive = false;
      window.removeEventListener("load", start);
      document.fonts.removeEventListener("loadingdone", done);
    };
  }, [paper, drawn]);
  return loads;
}

/**
 * How many rows each block's content needs. Blocks are briefly set to
 * `height: auto`, because an element never reports less than its set height.
 */
function measureRows(paper: HTMLElement): Record<string, number> {
  const boxes = [...paper.querySelectorAll<HTMLElement>("[data-fit]")];
  // All writes, then all reads, so the browser only lays the page out once.
  for (const el of boxes) el.style.cssText = "height: auto; bottom: auto";
  const rows = boxes.map((el) => [el.dataset.fit!, Math.max(1, Math.min(MAX_BLOCK_ROWS, Math.ceil(el.offsetHeight / ROW_HEIGHT)))]);
  for (const el of boxes) el.style.cssText = "";
  return Object.fromEntries(rows);
}

const NO_RULES: BlockRules = { left: false, top: false };

export function blockLabel(b: HomepageBlock, cards: CardMap, page: PageFill | null) {
  if (b.type === "article") return `Story: ${cards[b.articleId]?.title ?? "unavailable"}`;
  if (b.type === "divider") return "Divider";
  if (isSiteBlock(b)) return SITE_BLOCKS[b.type].label;
  if (isPageBlock(b)) return pageBlockLabel(page?.kind ?? null, b, page?.fields);
  return `${b.type === "heading" ? "Heading" : "Text"}: ${b.text.slice(0, 60)}`;
}

/** The 12 columns and the rows blocks snap to. Faint at rest, clearer while dragging. */
function GridOverlay({ strong, scale }: { strong: boolean; scale: number }) {
  const line = 1 / scale; // one real screen pixel, whatever the canvas is shrunk to
  return (
    <div
      aria-hidden
      data-grid-overlay
      className={`pointer-events-none absolute inset-0 transition-opacity ${strong ? "opacity-100" : "opacity-60"}`}
      style={{
        backgroundImage: [
          `repeating-linear-gradient(to bottom, rgb(37 99 235 / 0.2) 0 ${line}px, transparent ${line}px ${ROW_HEIGHT}px)`,
          `repeating-linear-gradient(to right, rgb(37 99 235 / 0.1) 0 ${STEP - GRID_GAP_X}px, transparent ${STEP - GRID_GAP_X}px ${STEP}px)`,
        ].join(", "),
      }}
    />
  );
}

/** Handle positions, as percentages of the block. */
const HANDLES: { edge: Edge; x: number; y: number; cursor: string }[] = [
  { edge: "n", x: 50, y: 0, cursor: "ns-resize" },
  { edge: "s", x: 50, y: 100, cursor: "ns-resize" },
  { edge: "w", x: 0, y: 50, cursor: "ew-resize" },
  { edge: "e", x: 100, y: 50, cursor: "ew-resize" },
  { edge: "nw", x: 0, y: 0, cursor: "nwse-resize" },
  { edge: "se", x: 100, y: 100, cursor: "nwse-resize" },
  { edge: "ne", x: 100, y: 0, cursor: "nesw-resize" },
  { edge: "sw", x: 0, y: 100, cursor: "nesw-resize" },
];

/** Dots on the edges and corners of the selected block. Each edge can be grabbed along its whole length. */
function ResizeHandles({ scale, sidesOnly }: { scale: number; sidesOnly: boolean }) {
  const grab = 14 / scale;
  const handles = sidesOnly ? HANDLES.filter((h) => h.edge === "e" || h.edge === "w") : HANDLES;
  return handles.map(({ edge, x, y, cursor }) => (
    <div
      key={edge}
      data-edge={edge}
      className="absolute z-10 flex -translate-x-1/2 -translate-y-1/2 touch-none items-center justify-center"
      style={{
        left: `${x}%`,
        top: `${y}%`,
        width: edge === "n" || edge === "s" ? "100%" : grab,
        height: edge === "e" || edge === "w" ? "100%" : grab,
        cursor,
      }}
    >
      <span className="rounded-full border-2 border-blue-600 bg-white" style={{ width: 10 / scale, height: 10 / scale }} />
    </div>
  ));
}

function GridBlock({
  design,
  block,
  cards,
  site,
  fonts,
  page,
  rules,
  selected,
  dragging,
  resizing,
  scale,
  onChange,
  onColors,
  onRemove,
}: {
  design: DesignId;
  block: HomepageBlock;
  cards: CardMap;
  site: SiteData;
  fonts: FontChoices;
  page: PageFill | null;
  rules: BlockRules;
  selected: boolean;
  /** Something on the page is being dragged, so controls stay out of the way. */
  dragging: boolean;
  resizing: boolean;
  scale: number;
  onChange: (patch: Partial<HomepageBlock>) => void;
  onColors: () => void;
  onRemove: () => void;
}) {
  const card = block.type === "article" ? cards[block.articleId] : undefined;
  const builtIn = isSiteBlock(block) || isPageBlock(block);
  const usual = builtIn ? usualWords(design, block, { settings: site.settings, words: page?.words }) : null;
  const picture = block.type === "logo" && !!site.settings.logo;
  const box = useRef<HTMLDivElement>(null);
  const [editor, setEditor] = useState<Editor | null>(null); // a text block's, while it's being typed in
  const typing = !selected ? null : builtIn && usual !== null ? (
    <EditableText text={block.text} usual={usual} label={blockLabel(block, cards, page)} multiline={isMultiline(block)} onChange={(text) => onChange({ text })} />
  ) : block.type === "heading" ? (
    <EditableText text={block.text} usual="" label="Heading text" multiline={false} max={MAX_HEADING} sample={SAMPLE_HEADING} onChange={(text) => onChange({ text: text ?? "" })} />
  ) : block.type === "text" ? (
    <Suspense fallback={<RichWords text={block.text} marks={block.marks} />}>
      <TextEditor block={block} onChange={onChange} onEditor={setEditor} />
    </Suspense>
  ) : null;

  // Undo the canvas shrink so controls stay a readable size.
  const counterScale = { transform: `scale(${1 / scale})` };
  // Line the toolbar up with the block, but slide it left if it would run off the page.
  const bar = useRef<HTMLDivElement>(null);
  const [barLeft, setBarLeft] = useState(0);
  const blockLeft = toPx(block).left;
  useLayoutEffect(() => {
    const el = bar.current;
    if (!el) return;
    const place = () => setBarLeft(Math.max(-blockLeft, Math.min(0, CANVAS_WIDTH - blockLeft - el.offsetWidth / scale)));
    place();
    const watch = new ResizeObserver(place); // its width changes as options appear
    watch.observe(el);
    return () => watch.disconnect();
  }, [selected, dragging, blockLeft, scale]);

  return (
    <>
      <div
        ref={box}
        data-fit={block.id}
        className={[
          "absolute inset-0 overflow-hidden",
          dragging ? "" : "cursor-move",
          (selected && !dragging) || resizing
            ? "outline-2 outline-blue-600 outline"
            : dragging
              ? ""
              : "group-hover:outline group-hover:outline-1 group-hover:outline-blue-400 group-focus-visible:outline-2 group-focus-visible:outline group-focus-visible:outline-blue-400",
        ].join(" ")}
      >
        {builtIn && usual === "" && !block.text && !typing ? (
          <div className="flex h-full min-h-10 items-center justify-center border border-dashed border-neutral-400 px-3 font-sans text-xs text-neutral-500">
            {blockLabel(block, cards, page)}: click to write one
          </div>
        ) : (
          // Links and menus are for visitors. `inert` passes clicks through to the block itself.
          <div className="h-full" inert={(builtIn || block.type === "text") && !typing}>
            <BlockContent block={block} cards={cards} site={site} {...page} editing typing={typing || undefined} />
          </div>
        )}
      </div>
      <RuleLines rules={rules} />

      {selected && !dragging && (
        <>
          <ResizeHandles scale={scale} sidesOnly={fitsText(block, cards)} />
          <div ref={bar} className="absolute bottom-full z-20 mb-3 origin-bottom-left" style={{ ...counterScale, left: barLeft, width: "max-content", maxWidth: CANVAS_WIDTH * scale }}>
            <div data-nodrag className="cursor-default space-y-1 rounded-md border border-neutral-300 bg-white px-1.5 py-1 font-sans text-neutral-800 shadow-lg">
              <ControlBar name={isPageBlock(block) ? blockLabel(block, cards, page) : undefined} block={block} picture={picture} canType={usual !== null} from={usual === null ? wordsFrom(design, block) : null} onChange={onChange} onColors={onColors} onRemove={onRemove} href={card?.href} />
              {textSlots(block).fonts.length > 0 && !picture && (
                <TextStyleBar block={block} box={box} editor={editor} fonts={fonts} onChange={(textStyle) => onChange({ textStyle })} />
              )}
            </div>
          </div>
        </>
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
const ALIGNS: { value: Align; label: string }[] = [
  { value: "left", label: "Left" },
  { value: "center", label: "Center" },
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

/** Floating toolbar for the selected block. Only its ⠿ grip drags the block. */
function ControlBar({
  name,
  block,
  picture,
  canType,
  from,
  onChange,
  onColors,
  onRemove,
  href,
}: {
  /** What the block is, where that isn't obvious from looking at it. */
  name?: string;
  block: HomepageBlock;
  /** A logo that's a picture, so it has a size but no text to style. */
  picture: boolean;
  /** A built-in part whose words can be typed over. */
  canType: boolean;
  /** Where its words come from, if they can't be. */
  from: { label: string; href?: string } | null;
  onChange: (patch: Partial<HomepageBlock>) => void;
  onColors: () => void;
  onRemove: () => void;
  href?: string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 whitespace-nowrap">
      <span data-grip className="cursor-move rounded px-1.5 py-1 text-sm text-neutral-500 hover:bg-neutral-100" title="Drag to move">
        ⠿
      </span>
      {name && <span className="text-xs font-semibold">{name}</span>}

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
            // A quick size replaces an exact one, or nothing would seem to happen.
            onChange={(size) => onChange({ size, textStyle: withStyle(block.textStyle, { size: undefined }) })}
          />
          <Segmented
            label="Image"
            options={POSITIONS}
            value={block.imagePosition ?? "top"}
            onChange={(imagePosition) => onChange({ imagePosition })}
          />
          {href && (
            <a
              href={href}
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
      {(canType || block.type === "heading" || block.type === "text") && (
        <span className="text-xs text-neutral-500">Type directly in the block to edit</span>
      )}
      {canType && "text" in block && block.text !== undefined && (
        <button type="button" onClick={() => onChange({ text: undefined })} className="text-xs text-neutral-700 underline" title="Go back to the words it came with">
          Use the usual text
        </button>
      )}
      {from &&
        (from.href ? (
          <a href={from.href} target="_blank" rel="noreferrer" className="text-xs text-neutral-700 underline">
            {from.label} ↗
          </a>
        ) : (
          <span className="text-xs text-neutral-500">{from.label}</span>
        ))}

      {picture && (
        <Segmented label="Size" options={SIZES} value={(block.type === "logo" && block.size) || "md"} onChange={(size) => onChange({ size })} />
      )}
      {block.type !== "article" && block.type !== "divider" && (
        <Segmented
          label="Align"
          options={ALIGNS}
          value={block.align ?? (isSiteBlock(block) ? "center" : "left")}
          onChange={(align) => onChange({ align })}
        />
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

      <button type="button" onClick={onColors} className="rounded border border-neutral-300 px-2 py-1 text-xs text-neutral-700 hover:bg-neutral-100">
        Colors…
      </button>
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
