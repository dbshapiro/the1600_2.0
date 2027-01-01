"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  autoArrange,
  frontPageOrder,
  layoutBottom,
  newArticleBlock,
  newDivider,
  newHeading,
  newText,
} from "@/lib/homepage/arrange";
import {
  designInfo,
  newPageBlock,
  newSiteBlock,
  ownerOf,
  PAGE_BLOCKS,
  SITE_BLOCK_TYPES,
  SITE_BLOCKS,
  type DesignId,
  type FieldOption,
} from "@/lib/homepage/designs";
import { colorSlots, PAGE_SLOTS, withColor, type ColorChoice, type ColorRole, type Colors, type ThemeColors } from "@/lib/homepage/colors";
import { fontsIn } from "@/lib/homepage/text-style";
import type { FontChoices } from "@/components/admin/FontOptions";
import { fontsHref } from "../appearance/theme";
import type { PageSample } from "@/components/site/page-sample";
import type { SiteData } from "@/components/site/SiteHeaderView";
import { closeGaps, place, removeBlock } from "@/lib/homepage/grid";
import { MenuBar } from "@/components/admin/MenuBar";
import { itemHandlers, type Menu, type MenuItem } from "@/components/admin/menu-items";
import { fillPopout, Popout, PopoutButtons, popoutIsActive } from "@/components/admin/Popout";
import { useKeysFor, useShortcuts } from "@/components/admin/Shortcuts";
import { btnPrimary, btnSecondary } from "@/components/admin/ui";
import { MAX_BLOCKS, type CardArticle, type CardMap, type GridPos, type HomepageBlock, type HomepageLayoutData } from "@/lib/homepage/types";
import {
  createSnapshot,
  deleteSnapshot,
  loadDraft,
  publishLayout,
  renameSnapshot,
  resetDesign,
  restoreSnapshot,
  saveDraft,
} from "./actions";
import { AddManyPanel, type CategoryOption, type EditionOption } from "./AddManyPanel";
import { SnapshotNamePanel } from "./AddPanels";
import { ArticlePicker } from "./ArticlePicker";
import { blockLabel, BuilderCanvas } from "./BuilderCanvas";
import { ColorsPanel, type ColorScope } from "./ColorsPanel";
import type { ExportFormat } from "./export-image";
import { SnapshotsPanel } from "./SnapshotsPanel";
import type { SnapshotSummary } from "./snapshots";
import type { ShortcutId } from "@/lib/shortcuts/list";

// The pop-outs. `id` is the menu item (and so the keyboard shortcut) that opens each one.
const PANELS = {
  article: { id: "homepage.addArticle", title: "Add articles", width: "max-w-3xl" },
  edition: { id: "homepage.addEdition", title: "Add all articles", width: "max-w-xl" },
  category: { id: "homepage.addCategory", title: "Add all articles", width: "max-w-xl" },
  snapshot: { id: "homepage.saveSnapshot", title: "Save snapshot", width: "max-w-md" },
  snapshots: { id: "homepage.manageSnapshots", title: "Snapshots", width: "max-w-3xl" },
  colors: { id: "homepage.colors", title: "Colors", width: "max-w-md" },
  clear: { id: "homepage.clear", title: "Clear homepage?", width: "max-w-md" },
  discard: { id: "homepage.discard", title: "Discard changes?", width: "max-w-md" },
  publish: { id: "homepage.publish", title: "Publish homepage?", width: "max-w-md" },
  reset: { title: "Go back to the original?", width: "max-w-md" },
} satisfies Record<string, { id?: ShortcutId; title: string; width: string }>;
type Panel = keyof typeof PANELS;
const opensPanel = (id: string) => Object.values(PANELS).some((p) => "id" in p && p.id === id);

type Status = { kind: "ok" | "error"; text: string } | null;

const serialize = ({ blocks, colors }: HomepageLayoutData) => JSON.stringify({ blocks, colors });

export function HomepageBuilder({
  design,
  designs,
  site,
  page,
  scopes,
  theme,
  fonts,
  initialLayout,
  initialCards,
  initialSnapshots,
  editions,
  categories,
  publishedAt: initialPublishedAt,
  canEditTheme,
  draftIsLive,
}: {
  design: DesignId;
  /** The ones this person may edit, for the "Designing" menu. */
  designs: DesignId[];
  site: SiteData;
  /** For article, section… pages: a real one to fill the design with, and the custom article fields. */
  page: (PageSample & { fields: FieldOption[] }) | null;
  /** Whether this design is for every article or section, or just one. */
  scopes: { id: DesignId; label: string }[];
  /** The live theme's colors, to choose from. */
  theme: ThemeColors;
  fonts: FontChoices;
  initialLayout: HomepageLayoutData;
  initialCards: CardMap;
  initialSnapshots: SnapshotSummary[];
  editions: EditionOption[];
  categories: CategoryOption[];
  publishedAt: string | null;
  /** Article editors can't open the theme editor, so it isn't offered to them. */
  canEditTheme: boolean;
  draftIsLive: boolean;
}) {
  const isHome = design === "home";
  const { label: designLabel, noun } = designInfo(design);
  const owner = ownerOf(design);
  const appliesTo = !page ? "on every page" : owner ? `for just this ${owner.kind}` : page.kind === "notFound" ? "" : `for every ${page.kind}`;
  const [blocks, setBlocks] = useState<HomepageBlock[]>(initialLayout.blocks);
  const [colors, setColors] = useState<Colors | undefined>(initialLayout.colors); // the whole page's
  const [colorScope, setColorScope] = useState<ColorScope>("block");
  const [cards, setCards] = useState<CardMap>(initialCards);
  // JSON of the layout as last saved to / loaded from the server. Comparing
  // against it tells us whether there are unsaved changes.
  const [savedJson, setSavedJson] = useState(() => serialize(initialLayout));
  const [liveJson, setLiveJson] = useState<string | null>(() =>
    draftIsLive ? serialize(initialLayout) : null,
  );
  const [publishedAt, setPublishedAt] = useState(initialPublishedAt);
  const [snapshots, setSnapshots] = useState(initialSnapshots);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [status, setStatus] = useState<Status>(null);
  // The page and the open pop-out take turns. True when it's the pop-out's.
  const [boxActive, setBoxActive] = useState(true);
  // The message already showing when the pop-out's turn began. Only newer ones are repeated inside it.
  const [oldStatus, setOldStatus] = useState<Status>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // Set by "Clear homepage" so it can be undone. `empty` is the exact array the
  // clear put on the canvas: any later change (add, load, restore, discard)
  // swaps in a different array, which withdraws the Undo without extra tracking.
  const [cleared, setCleared] = useState<{ removed: HomepageBlock[]; empty: HomepageBlock[] } | null>(null);
  const keysFor = useKeysFor();
  const scrollTo = useRef<string | null>(null);
  const toolbar = useRef<HTMLDivElement>(null);

  const currentJson = serialize({ blocks, colors });
  const dirty = currentJson !== savedJson;
  // Saving the draft and exporting start outside the pop-outs, so they don't hold one open.
  const panelBusy = !!busy && busy !== "save" && busy !== "export";
  const canUndoClear = cleared?.empty === blocks;
  const hasGaps = useMemo(() => closeGaps(blocks).some((b, i) => b !== blocks[i]), [blocks]);
  const layout = useMemo<HomepageLayoutData>(() => ({ blocks, colors }), [blocks, colors]);
  const onPage = useMemo(
    () => new Set(blocks.flatMap((b) => (b.type === "article" ? [b.articleId] : []))),
    [blocks],
  );

  // Warn before closing the tab / reloading with unsaved work.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // Delete removes the selected block; Escape deselects. Ignored while typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || popoutIsActive()) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))) return;
      if (e.key === "Escape") setSelectedId(null);
      if ((e.key === "Delete" || e.key === "Backspace") && selectedId) {
        e.preventDefault();
        setBlocks((prev) => removeBlock(prev, selectedId));
        setSelectedId(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedId]);

  /** Whose turn is it: the open pop-out's, or the page's? Never changes while the pop-out is saving something. */
  function switchTo(box: boolean) {
    if (panelBusy) return;
    setBoxActive(box);
    setOldStatus(status);
  }

  /** Also goes straight from one pop-out to another. If this one is already open, it keeps what's in it. */
  function openPanel(next: Panel) {
    if (panelBusy) return;
    setPanel(next);
    switchTo(true);
  }

  // After adding a block, scroll it into view.
  useEffect(() => {
    if (!scrollTo.current) return;
    const el = document.querySelector(`[data-block-id="${scrollTo.current}"]`);
    scrollTo.current = null;
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [blocks]);

  const onBlocksChange = useCallback((update: (prev: HomepageBlock[]) => HomepageBlock[]) => setBlocks(update), []);

  /** The canvas measured some blocks that aren't as tall as their content needs. */
  function onFit(fitted: HomepageBlock[]) {
    setBlocks(fitted);
    if (page) {
      // Visitors' pages stretch to fit by themselves, so a height here only reflects the example: not a change to save.
      if (!dirty) setSavedJson(serialize({ blocks: fitted, colors }));
      if (liveJson === currentJson) setLiveJson(serialize({ blocks: fitted, colors }));
      return;
    }
    // With no edits yet, this is a layout that was just opened, so say why it now has unsaved changes.
    if (!dirty) {
      const text = `${isHome ? "Stories were resized to fit their text." : "Some blocks were resized to fit what’s in them."} Save the draft to keep this.`;
      setStatus((prev) => ({ kind: "ok", text: prev?.kind === "ok" ? `${prev.text} ${text}` : text }));
    }
  }

  function mergeCards(list: CardArticle[] | CardMap) {
    const entries = Array.isArray(list) ? list.map((c) => [c.id, c] as const) : Object.entries(list);
    setCards((prev) => ({ ...prev, ...Object.fromEntries(entries) }));
  }

  function addBlocks(newBlocks: HomepageBlock[], { replace = false } = {}) {
    setBlocks((prev) => (replace ? newBlocks : [...prev, ...newBlocks]));
    if (newBlocks.length === 1) setSelectedId(newBlocks[0].id);
    scrollTo.current = newBlocks[0]?.id ?? null;
  }

  /** Text in an empty spot on the canvas, or at the bottom of the page. Its height is fitted once it's drawn. */
  function addText(room?: GridPos) {
    const block = { ...newText(layoutBottom(blocks)), ...room };
    setBlocks((prev) => (room ? place([...prev, block], block.id, block) : [...prev, block]));
    setSelectedId(block.id);
    if (!room) scrollTo.current = block.id;
  }

  /** From "Add all articles from…", which has already left out any stories to skip. */
  function addMany(list: CardArticle[], replace: boolean) {
    mergeCards(list);
    const items = frontPageOrder(list.map((c) => ({ articleId: c.id, hasImage: !!c.image })));
    addBlocks(autoArrange(items, replace ? 0 : layoutBottom(blocks)), { replace });
    setPanel(null);
    setStatus({ kind: "ok", text: `Added ${list.length} ${list.length === 1 ? "story" : "stories"}. Drag and resize to taste, then Save draft.` });
  }

  /** One story gets a small card, ready to drag into place. Several are arranged like a front page. */
  function addArticles(list: CardArticle[]) {
    mergeCards(list);
    const items = frontPageOrder(list.map((c) => ({ articleId: c.id, hasImage: !!c.image })));
    const y = layoutBottom(blocks);
    addBlocks(items.length === 1 ? [newArticleBlock(items[0], y)] : autoArrange(items, y));
    setPanel(null);
    const text = `Added ${items.length} articles at the bottom of the page. Drag and resize to taste, then Save draft.`;
    // One new card is easy to see (it's selected), so it only clears the last message.
    setStatus(items.length > 1 ? { kind: "ok", text } : null);
  }

  const selected = blocks.find((b) => b.id === selectedId);
  const scope: ColorScope = selected ? colorScope : "page";

  function openColors(of: ColorScope) {
    setColorScope(of);
    openPanel("colors");
  }

  function changeColor(role: ColorRole, choice: ColorChoice | undefined) {
    if (scope === "page") setColors((prev) => withColor(prev, role, choice));
    else setBlocks((prev) => prev.map((b) => (b.id === selectedId ? { ...b, colors: withColor(b.colors, role, choice) } : b)));
  }

  /** Empties the canvas only. Like any other edit, nothing is stored until Save draft or Publish. */
  function clearPage() {
    const empty: HomepageBlock[] = [];
    setCleared({ removed: blocks, empty });
    setBlocks(empty);
    setSelectedId(null);
    setPanel(null);
    setStatus({ kind: "ok", text: `${designLabel} cleared. This isn’t saved yet.` });
  }

  function undoClear() {
    if (!cleared || !canUndoClear) return;
    setBlocks(cleared.removed);
    setCleared(null);
    setStatus({ kind: "ok", text: "Everything is back on the page." });
  }

  async function run<T>(label: string, fn: () => Promise<T>) {
    setBusy(label);
    setStatus(null);
    try {
      return await fn();
    } catch (e) {
      setStatus({ kind: "error", text: e instanceof Error ? e.message : "Something went wrong" });
      return undefined;
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    const json = currentJson;
    const r = await run("save", () => saveDraft(design, layout));
    if (!r) return false;
    if (!r.ok) {
      setStatus({ kind: "error", text: r.error });
      return false;
    }
    setSavedJson(json);
    setStatus({ kind: "ok", text: "Draft saved." });
    return true;
  }

  async function preview() {
    // Open the tab synchronously (inside the click) so popup blockers allow it,
    // then point it at the preview once the draft is saved.
    const tab = window.open("about:blank", "_blank");
    if (dirty && !(await save())) {
      tab?.close();
      return;
    }
    const url = isHome ? "/preview/homepage" : `/preview/design/${design}`;
    if (tab) tab.location.href = url;
    else window.location.href = url;
  }

  async function publish() {
    const json = currentJson;
    const r = await run("publish", () => publishLayout(design, layout));
    if (!r) return;
    if (!r.ok) return setStatus({ kind: "error", text: r.error });
    setPanel(null);
    setSavedJson(json);
    setLiveJson(json);
    setPublishedAt(r.publishedAt);
    setSnapshots(r.snapshots);
    setStatus({ kind: "ok", text: `Published! The live ${noun} is updated (a snapshot was saved too).` });
  }

  async function discard() {
    const r = await run("discard", () => loadDraft(design));
    if (!r) return;
    if (!r.ok) return setStatus({ kind: "error", text: r.error });
    setPanel(null);
    mergeCards(r.cards);
    setBlocks(r.layout.blocks);
    setColors(r.layout.colors);
    setSavedJson(serialize(r.layout));
    setSelectedId(null);
    setStatus({ kind: "ok", text: "Changes discarded. Showing the last saved draft." });
  }

  async function saveSnapshot(name: string) {
    const r = await run("snapshot", () => createSnapshot(design, name, layout));
    if (!r) return;
    if (!r.ok) return setStatus({ kind: "error", text: r.error });
    setSnapshots(r.snapshots);
    setPanel("snapshots");
    setStatus({ kind: "ok", text: `Snapshot “${name.trim()}” saved.` });
  }

  async function restore(id: string) {
    const r = await run("restore", () => restoreSnapshot(id));
    if (!r) return;
    if (!r.ok) return setStatus({ kind: "error", text: r.error });
    mergeCards(r.cards);
    setBlocks(r.layout.blocks);
    setColors(r.layout.colors);
    setSavedJson(serialize(r.layout));
    setSelectedId(null);
    setPanel(null);
    setStatus({ kind: "ok", text: "Snapshot restored to the draft. Publish to make it live." });
  }

  async function rename(id: string, name: string) {
    const r = await run("rename", () => renameSnapshot(id, name));
    if (!r) return false;
    if (r.ok) setSnapshots(r.snapshots);
    setStatus(r.ok ? { kind: "ok", text: "Snapshot renamed." } : { kind: "error", text: r.error });
    return r.ok;
  }

  async function remove(id: string) {
    const r = await run("delete", () => deleteSnapshot(id));
    if (!r) return;
    if (r.ok) setSnapshots(r.snapshots);
    setStatus(r.ok ? { kind: "ok", text: "Snapshot deleted." } : { kind: "error", text: r.error });
  }

  /** Saves the page as it is on the canvas now, whether or not it's saved or published. */
  async function exportAs(format: ExportFormat) {
    const r = await run("export", async () => {
      // Loaded only when used, so the editor itself opens faster.
      const { exportHomepage } = await import("./export-image");
      return exportHomepage(format, layout, cards);
    });
    if (!r) return;
    const missing = r.missingPhotos === 1 ? " 1 photo couldn’t be loaded and is blank." : ` ${r.missingPhotos} photos couldn’t be loaded and are blank.`;
    setStatus({ kind: "ok", text: `Homepage exported as ${format.toUpperCase()}. Check your downloads.${r.missingPhotos ? missing : ""}` });
  }

  async function reset() {
    const r = await run("reset", () => resetDesign(design));
    if (!r) return;
    if (!r.ok) return setStatus({ kind: "error", text: r.error });
    setPanel(null);
    setBlocks(r.layout.blocks);
    setColors(r.layout.colors);
    setSavedJson(serialize(r.layout));
    setLiveJson(null);
    setPublishedAt(null);
    setSnapshots(r.snapshots);
    setSelectedId(null);
    setStatus({ kind: "ok", text: `Visitors see the ${owner ? `same design as every other ${owner.kind}` : `original ${noun}`} again. Your design is in File → Manage snapshots.` });
  }

  const latestEdition = editions[0]?.label;
  const defaultSnapshotName = `${!isHome ? designLabel : latestEdition ? `${latestEdition} front page` : "Front page"} — ${new Date().toLocaleDateString(
    undefined,
    { dateStyle: "medium" },
  )}`;
  // Unpublished or deleted articles have no card. With no live story at all, the
  // public page falls back to an automatic layout (see getPublicHomepage).
  const hasLiveStory = [...onPage].some((id) => cards[id]);
  const isLive = liveJson !== null && liveJson === currentJson;

  const nothing = blocks.length === 0;
  /** Parts a page is hard to use without. Said before publishing. */
  const missing = (() => {
    if (!page || nothing) return null;
    const needed = { pageTitle: "title", pageBody: "article text", pageEmbed: "game", pageList: "list of articles" };
    const gone = PAGE_BLOCKS[page.kind].flatMap(([type]) => {
      if (!(type in needed) || blocks.some((b) => b.type === type)) return [];
      if ((type === "pageEmbed" && page.kind !== "game") || (type === "pageBody" && page.kind === "game")) return [];
      return [needed[type as keyof typeof needed]];
    });
    return gone.length ? `There’s no ${gone.join(" or ")} on this page, so visitors won’t see ${gone.length > 1 ? "them" : "it"}${appliesTo && ` ${appliesTo}`}.` : null;
  })();
  // Each item's `id` gives it its keyboard shortcut (see src/lib/shortcuts/list.ts).
  // Clear is in the File menu and is also a button beside Publish.
  const clearItem: MenuItem = { id: "homepage.clear", label: `Clear ${noun}…`, disabled: nothing || !!busy, onSelect: () => openPanel("clear") };
  /** A page needs only one of each part, so those already on it are ticked and can't be added again. */
  const addPart = (label: string, onPage: boolean, make: () => HomepageBlock): MenuItem => ({
    label: onPage ? `✓ ${label}` : label,
    disabled: onPage,
    onSelect: () => addBlocks([make()]),
  });
  const menus: Menu[] = [
    {
      label: "File",
      items: [
        { id: "homepage.save", label: "Save draft", disabled: !dirty || !!busy, onSelect: save },
        { id: "homepage.preview", label: "Preview ↗", disabled: !!busy, onSelect: preview },
        "separator",
        { id: "homepage.saveSnapshot", label: "Save snapshot…", disabled: !!busy, onSelect: () => openPanel("snapshot") },
        { id: "homepage.manageSnapshots", label: `Manage snapshots (${snapshots.length})…`, onSelect: () => openPanel("snapshots") },
        "separator",
        ...(isHome
          ? ([
              { id: "homepage.exportPdf", label: "Export as PDF", disabled: nothing || !!busy, onSelect: () => exportAs("pdf") },
              { id: "homepage.exportPng", label: "Export as PNG", disabled: nothing || !!busy, onSelect: () => exportAs("png") },
              { id: "homepage.exportJpg", label: "Export as JPG", disabled: nothing || !!busy, onSelect: () => exportAs("jpg") },
              "separator",
            ] satisfies MenuItem[])
          : []),
        { id: "homepage.discard", label: "Discard changes…", disabled: !dirty || !!busy, onSelect: () => openPanel("discard") },
        clearItem,
        ...(isHome ? [] : [{ label: owner ? `Use the same design as every other ${owner.kind}…` : `Reset to the original ${noun}…`, disabled: !!busy, onSelect: () => openPanel("reset") }]),
      ],
    },
    isHome ? {
      label: "Articles",
      items: [
        { id: "homepage.addArticle", label: "Add article…", onSelect: () => openPanel("article") },
        { id: "homepage.addEdition", label: "Add all articles from edition…", onSelect: () => openPanel("edition") },
        { id: "homepage.addCategory", label: "Add all articles from category…", onSelect: () => openPanel("category") },
      ],
    } : page ? {
      label: "Add",
      items: [
        ...PAGE_BLOCKS[page.kind].map(([type, label]) =>
          addPart(label, blocks.some((b) => b.type === type), () => newPageBlock(type, layoutBottom(blocks))),
        ),
        ...(page.fields.length ? (["separator"] as const) : []),
        ...page.fields.map(({ key, label }) =>
          addPart(label, blocks.some((b) => b.type === "pageField" && b.field === key), () =>
            newPageBlock("pageField", layoutBottom(blocks), { field: key }),
          ),
        ),
      ],
    } : {
      label: "Add",
      items: SITE_BLOCK_TYPES.map((type) => ({
        label: SITE_BLOCKS[type].label,
        onSelect: () => addBlocks([newSiteBlock(type, layoutBottom(blocks))]),
      })),
    },
    {
      label: "Cosmetic",
      items: [
        { id: "homepage.addHeading", label: "Add section heading", onSelect: () => addBlocks([newHeading(layoutBottom(blocks))]) },
        { id: "homepage.addDivider", label: "Add divider", onSelect: () => addBlocks([newDivider(layoutBottom(blocks))]) },
        { id: "homepage.addText", label: "Add text", onSelect: () => addText() },
        "separator",
        { id: "homepage.colors", label: "Colors…", onSelect: () => openColors(selected ? "block" : "page") },
        { id: "homepage.closeGaps", label: "Close gaps", disabled: !hasGaps, onSelect: () => setBlocks((prev) => closeGaps(prev)) },
        "separator",
        // In a new tab, so unsaved changes here aren't lost.
        ...(canEditTheme ? [{ id: "homepage.theme", label: "Theme editor ↗", href: "/admin/appearance" } as const] : []),
      ],
    },
  ];
  const publishItem: MenuItem = { id: "homepage.publish", label: "Publish", disabled: !!busy, onSelect: () => openPanel("publish") };
  const publishKeys = keysFor("homepage.publish");
  const clearKeys = keysFor("homepage.clear");
  // In a narrow window the editor is hidden, so its keys shouldn't change a page nobody can see.
  const isShown = () => !!toolbar.current?.offsetParent;
  // On the pop-out's turn, only the keys that open one work. The rest would change or save a page that's locked.
  const keyItems = [...menus.flatMap((m) => m.items), publishItem].map((item) =>
    panel && boxActive && item !== "separator" && item.id && !opensPanel(item.id) ? { ...item, disabled: true } : item,
  );
  useShortcuts({ ...itemHandlers(keyItems, isShown), "homepage.switchBox": !!panel && (() => switchTo(!boxActive)) });
  const closePanel = () => setPanel(null);
  /** The selected block, or the box its text is typed in. */
  const selectedElement = () => {
    const block = document.querySelector<HTMLElement>(`[data-block-id="${selectedId}"]`);
    return block?.querySelector<HTMLElement>("input, textarea, [contenteditable]") ?? block;
  };

  return (
    <>
      <div className="rounded-lg border bg-white p-6 text-sm text-neutral-700 lg:hidden">
        <h1 className="mb-2 text-xl font-semibold">Site editor</h1>
        The site editor needs a wider screen (at least 1024px). Open this page on a laptop or desktop computer.
      </div>

      {/* One each, so choosing a font doesn't reload the others. */}
      {fontsIn(layout).map((f) => (
        <link key={f} rel="stylesheet" href={fontsHref([f])} />
      ))}

      <div className="hidden space-y-4 lg:block">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <div className="flex items-center gap-3">
              <h1 className="shrink-0 text-2xl font-semibold">{designLabel}</h1>
              {designs.length > 1 && (
                <nav aria-label="What to design" className="flex overflow-hidden rounded border border-neutral-300 text-sm">
                  {designs.map((d) => (
                    // Plain links: a full page load makes the browser ask first if there are unsaved changes.
                    <a
                      key={d}
                      href={d === "home" ? "/admin/homepage" : `/admin/homepage?design=${d}`}
                      aria-current={d === (owner?.kind ?? design) ? "page" : undefined}
                      className={`border-r border-neutral-300 px-3 py-1 last:border-r-0 ${d === (owner?.kind ?? design) ? "bg-neutral-900 text-white" : "bg-white hover:bg-neutral-100"}`}
                    >
                      {designInfo(d).label}
                    </a>
                  ))}
                </nav>
              )}
            </div>
            {scopes.length > 1 && (
              <label className="my-2 flex items-center gap-2 text-sm">
                This design is for
                <select
                  value={design}
                  // Also a full page load, for the same reason.
                  onChange={(e) => window.location.assign(`/admin/homepage?design=${e.target.value}`)}
                  className="max-w-md rounded border border-neutral-300 bg-white px-2 py-1"
                >
                  {scopes.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <p className="text-sm text-neutral-500">
              Drag a block to move it. Click it to resize it or change its options. Everything snaps to the grid, and blocks in the way move down. Double-click an empty spot to add text.{" "}
              {isHome
                ? "Stories without a photo fit their text."
                : !page
                  ? `This ${noun} is on every page. Click its text to change it.`
                  : page.kind === "notFound"
                    ? "Visitors see this when a web address doesn’t exist. Click its text to change it."
                    : owner
                      ? `Changes here affect only this ${owner.kind}.`
                      : page.name
                        ? `Shown with “${page.name}” as an example. On the site, each part fits whatever that ${page.kind} has.`
                        : `There’s no published ${page.kind} to show as an example yet.`}
            </p>
          </div>
          <div className="flex items-center gap-3 text-sm">
            {dirty ? (
              <span className="flex items-center gap-1.5 text-amber-700">
                <span className="h-2 w-2 rounded-full bg-amber-500" /> Unsaved changes
              </span>
            ) : (
              <span className="text-neutral-500">Draft saved</span>
            )}
            <span className="text-neutral-400">|</span>
            <span className={isLive ? "text-green-700" : "text-neutral-500"}>
              {publishedAt
                ? `${isLive ? "Live" : "Draft differs from live"} · published ${new Date(publishedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}`
                : isHome
                  ? "Never published (the site shows an automatic layout)"
                  : owner ? `Not published (visitors see the same design as every other ${owner.kind})` : `Not published (visitors see the original ${noun})`}
            </span>
          </div>
        </div>

        {/* Sticky so the menus stay reachable while scrolling a long page. An open menu goes over a pop-out (z-50) that's in its way. */}
        <div ref={toolbar} className="sticky top-0 z-40 has-aria-expanded:z-60 rounded-lg border bg-white/95 p-1.5 shadow-sm backdrop-blur">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <MenuBar label="Editor menu" menus={menus} />
              <button
                type="button"
                className="rounded border border-neutral-300 bg-white px-3 py-1.5 text-sm hover:bg-neutral-50"
                title={["Add text", keysFor("homepage.addText")].filter(Boolean).join("  ")}
                onClick={() => addText()}
              >
                + Text
              </button>
            </div>
            <div className="flex gap-4">
              <button
                type="button"
                className="rounded border border-neutral-300 bg-white px-3 py-1.5 text-sm hover:bg-neutral-50 disabled:opacity-50"
                title={clearKeys || undefined}
                disabled={clearItem.disabled}
                onClick={() => openPanel("clear")}
              >
                Clear {noun}
              </button>
              <button
                type="button"
                className="rounded bg-neutral-900 px-3 py-1.5 text-sm text-white hover:bg-neutral-700 disabled:opacity-50"
                title={publishKeys || undefined}
                // Not while a pop-out is busy: it's out of reach then, and couldn't be given focus back.
                disabled={!!busy && !panelBusy}
                onClick={() => openPanel("publish")}
              >
                Publish
              </button>
            </div>
          </div>

          {(busy === "save" || busy === "export") && (
            <p className="mt-1.5 px-2 text-sm text-neutral-500" role="status">
              {busy === "save" ? "Saving…" : "Making the file…"}
            </p>
          )}
          {(status || canUndoClear) && (
            <p className={`mt-1.5 px-2 text-sm ${status?.kind === "error" ? "text-red-600" : "text-green-700"}`} role="status">
              {status?.text}{" "}
              {canUndoClear && (
                <button type="button" className="underline disabled:opacity-50" disabled={!!busy} onClick={undoClear}>
                  Undo clear
                </button>
              )}
            </p>
          )}
        </div>

        <BuilderCanvas
          design={design}
          blocks={blocks}
          colors={colors}
          cards={cards}
          site={site}
          fonts={fonts}
          page={page}
          ruled={isHome}
          empty={isHome ? ["Empty front page", "Use Articles → Add all articles from edition… above to get started."] : [`Empty ${noun}`, "Use the Add menu above to put something here."]}
          selectedId={selectedId}
          onSelect={(id) => {
            setSelectedId(id);
            if (id) setColorScope("block"); // with the Colors box open, it moves to what was just clicked
          }}
          onColors={() => openColors("block")}
          onAddText={addText}
          onBlocksChange={onBlocksChange}
          onFit={onFit}
        />
      </div>

      {panel && (
        <Popout
          key={panel} // a fresh one when switching between them
          title={PANELS[panel].title.replace("homepage", noun)}
          width={PANELS[panel].width}
          aside={panel === "colors"}
          busy={panelBusy}
          message={!boxActive || status === oldStatus ? null : status}
          active={boxActive}
          onActiveChange={switchTo}
          switchKeys={keysFor("homepage.switchBox")}
          selected={selectedElement}
          onClose={closePanel}
        >
          {(panel === "edition" || panel === "category") && (
            <AddManyPanel
              startWith={panel}
              editions={editions}
              categories={categories}
              blockCount={blocks.length}
              onPage={onPage}
              onAdd={addMany}
              onClose={closePanel}
            />
          )}
          {panel === "article" && <ArticlePicker onAdd={addArticles} onPage={onPage} room={MAX_BLOCKS - blocks.length} />}
          {panel === "colors" && (
            <ColorsPanel
              scope={scope}
              onScope={setColorScope}
              blockName={selected ? blockLabel(selected, cards, page) : null}
              pageName={noun}
              slots={scope === "page" ? PAGE_SLOTS : colorSlots(selected!)}
              colors={scope === "page" ? colors : selected!.colors}
              inherited={scope === "page" ? undefined : colors}
              theme={theme}
              onChange={changeColor}
            />
          )}
          {panel === "snapshot" && (
            <SnapshotNamePanel defaultName={defaultSnapshotName} busy={!!busy} onSave={saveSnapshot} onClose={closePanel} />
          )}
          {panel === "snapshots" && (
            <SnapshotsPanel snapshots={snapshots} dirty={dirty} busy={!!busy} onRestore={restore} onRename={rename} onDelete={remove} />
          )}
          {panel === "discard" && (
            <Confirm
              action={busy === "discard" ? "Discarding…" : "Discard changes"}
              danger
              disabled={!dirty || !!busy}
              busy={panelBusy}
              onConfirm={discard}
              onCancel={closePanel}
            >
              <p>
                {dirty
                  ? "This goes back to the last saved draft. Everything you’ve changed since then will be lost."
                  : "There’s nothing to discard. The page is the same as the last saved draft."}
              </p>
            </Confirm>
          )}
          {panel === "clear" && (
            <Confirm action={`Clear ${noun}`} disabled={nothing || !!busy} busy={panelBusy} onConfirm={clearPage} onCancel={closePanel}>
              {nothing ? (
                <p>There’s nothing to clear. The page is already empty.</p>
              ) : (
                <p>
                  This removes {blocks.length === 1 ? "the 1 item" : `all ${blocks.length} items`} from the page. {isHome && "Your articles aren’t deleted. "}
                  The live {noun} won’t change until you publish.
                </p>
              )}
            </Confirm>
          )}
          {panel === "reset" && (
            <Confirm action={busy === "reset" ? "Resetting…" : "Use the original"} danger disabled={!!busy} busy={panelBusy} onConfirm={reset} onCancel={closePanel}>
              <p>
                Visitors will see {owner ? `the same design as every other ${owner.kind}` : `the ${noun} the site came with`}, right away. Your last saved draft is kept as a snapshot, so you can
                bring it back.{dirty && " Changes you haven’t saved will be lost."}
              </p>
            </Confirm>
          )}
          {panel === "publish" && (
            <Confirm
              action={busy === "publish" ? "Publishing…" : "Publish now"}
              disabled={!!busy}
              busy={panelBusy}
              onConfirm={publish}
              onCancel={closePanel}
            >
              {!isHome && nothing && <p className="text-amber-700">{page ? "This is empty, so visitors will see a blank page." : `This is empty, so the site will have no ${noun} at all.`}</p>}
              {missing && <p className="text-amber-700">{missing}</p>}
              {!isHome && design === "header" && !nothing && !blocks.some((b) => b.type === "menu") && (
                <p className="text-amber-700">There’s no section menu, so visitors will have a harder time finding sections.</p>
              )}
              {isHome && !hasLiveStory && (
                <p className="text-amber-700">
                  There are no published stories on this page, so visitors will see an automatic layout of the newest edition
                  instead.
                </p>
              )}
              <p>
                Visitors will see this {isHome ? "layout" : `${noun} ${appliesTo}`.trim()} right away. It will be saved as the draft too, and a “Published” snapshot is
                recorded so you can roll back.
              </p>
            </Confirm>
          )}
        </Popout>
      )}
    </>
  );
}

/** What's inside a pop-out that asks "are you sure?". The keyboard starts on Cancel. */
function Confirm({
  children,
  action,
  danger = false,
  disabled,
  busy,
  onConfirm,
  onCancel,
}: {
  children: React.ReactNode;
  action: string;
  /** Red, for something that can't be undone. */
  danger?: boolean;
  disabled: boolean;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div className={`${fillPopout} space-y-2`}>
      {children}
      <PopoutButtons>
        <button type="button" data-focus className={btnSecondary} disabled={busy} onClick={onCancel}>
          Cancel
        </button>
        <button
          type="button"
          className={danger ? "rounded bg-red-700 px-4 py-2 text-sm text-white hover:bg-red-800 disabled:opacity-50" : btnPrimary}
          disabled={disabled}
          onClick={onConfirm}
        >
          {action}
        </button>
      </PopoutButtons>
    </div>
  );
}
