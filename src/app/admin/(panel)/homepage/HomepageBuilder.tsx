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
import { closeGaps, removeBlock } from "@/lib/homepage/grid";
import { MenuBar } from "@/components/admin/MenuBar";
import { itemHandlers, type Menu, type MenuItem } from "@/components/admin/menu-items";
import { fillPopout, Popout, PopoutButtons, popoutIsActive } from "@/components/admin/Popout";
import { useKeysFor, useShortcuts } from "@/components/admin/Shortcuts";
import { btnPrimary, btnSecondary } from "@/components/admin/ui";
import { MAX_BLOCKS, type CardArticle, type CardMap, type HomepageBlock, type HomepageLayoutData } from "@/lib/homepage/types";
import {
  createSnapshot,
  deleteSnapshot,
  loadDraft,
  publishLayout,
  renameSnapshot,
  restoreSnapshot,
  saveDraft,
} from "./actions";
import { AddManyPanel, type CategoryOption, type EditionOption } from "./AddManyPanel";
import { SnapshotNamePanel } from "./AddPanels";
import { ArticlePicker } from "./ArticlePicker";
import { BuilderCanvas } from "./BuilderCanvas";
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
  clear: { id: "homepage.clear", title: "Clear homepage?", width: "max-w-md" },
  discard: { id: "homepage.discard", title: "Discard changes?", width: "max-w-md" },
  publish: { id: "homepage.publish", title: "Publish homepage?", width: "max-w-md" },
} satisfies Record<string, { id: ShortcutId; title: string; width: string }>;
type Panel = keyof typeof PANELS;
const opensPanel = (id: string) => Object.values(PANELS).some((p) => p.id === id);

type Status = { kind: "ok" | "error"; text: string } | null;

const serialize = (blocks: HomepageBlock[]) => JSON.stringify({ blocks });

export function HomepageBuilder({
  initialLayout,
  initialCards,
  initialSnapshots,
  editions,
  categories,
  publishedAt: initialPublishedAt,
  canEditTheme,
  draftIsLive,
}: {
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
  const [blocks, setBlocks] = useState<HomepageBlock[]>(initialLayout.blocks);
  const [cards, setCards] = useState<CardMap>(initialCards);
  // JSON of the layout as last saved to / loaded from the server. Comparing
  // against it tells us whether there are unsaved changes.
  const [savedJson, setSavedJson] = useState(() => serialize(initialLayout.blocks));
  const [liveJson, setLiveJson] = useState<string | null>(() =>
    draftIsLive ? serialize(initialLayout.blocks) : null,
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

  const currentJson = serialize(blocks);
  const dirty = currentJson !== savedJson;
  // Saving the draft and exporting start outside the pop-outs, so they don't hold one open.
  const panelBusy = !!busy && busy !== "save" && busy !== "export";
  const canUndoClear = cleared?.empty === blocks;
  const hasGaps = useMemo(() => closeGaps(blocks).some((b, i) => b !== blocks[i]), [blocks]);
  const layout = useMemo<HomepageLayoutData>(() => ({ blocks }), [blocks]);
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
    // With no edits yet, this is a layout that was just opened, so say why it now has unsaved changes.
    if (!dirty) {
      const text = "Stories were resized to fit their text. Save the draft to keep this.";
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

  /** Empties the canvas only. Like any other edit, nothing is stored until Save draft or Publish. */
  function clearPage() {
    const empty: HomepageBlock[] = [];
    setCleared({ removed: blocks, empty });
    setBlocks(empty);
    setSelectedId(null);
    setPanel(null);
    setStatus({ kind: "ok", text: "Homepage cleared. This isn’t saved yet." });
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
    const r = await run("save", () => saveDraft(layout));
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
    if (tab) tab.location.href = "/preview/homepage";
    else window.location.href = "/preview/homepage";
  }

  async function publish() {
    const json = currentJson;
    const r = await run("publish", () => publishLayout(layout));
    if (!r) return;
    if (!r.ok) return setStatus({ kind: "error", text: r.error });
    setPanel(null);
    setSavedJson(json);
    setLiveJson(json);
    setPublishedAt(r.publishedAt);
    setSnapshots(r.snapshots);
    setStatus({ kind: "ok", text: "Published! The live homepage is updated (a snapshot was saved too)." });
  }

  async function discard() {
    const r = await run("discard", () => loadDraft());
    if (!r) return;
    setPanel(null);
    mergeCards(r.cards);
    setBlocks(r.layout.blocks);
    setSavedJson(serialize(r.layout.blocks));
    setSelectedId(null);
    setStatus({ kind: "ok", text: "Changes discarded. Showing the last saved draft." });
  }

  async function saveSnapshot(name: string) {
    const r = await run("snapshot", () => createSnapshot(name, layout));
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
    setSavedJson(serialize(r.layout.blocks));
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
      return exportHomepage(format, blocks, cards);
    });
    if (!r) return;
    const missing = r.missingPhotos === 1 ? " 1 photo couldn’t be loaded and is blank." : ` ${r.missingPhotos} photos couldn’t be loaded and are blank.`;
    setStatus({ kind: "ok", text: `Homepage exported as ${format.toUpperCase()}. Check your downloads.${r.missingPhotos ? missing : ""}` });
  }

  const latestEdition = editions[0]?.label;
  const defaultSnapshotName = `${latestEdition ? `${latestEdition} front page` : "Front page"} — ${new Date().toLocaleDateString(
    undefined,
    { dateStyle: "medium" },
  )}`;
  // Unpublished or deleted articles have no card. With no live story at all, the
  // public page falls back to an automatic layout (see getPublicHomepage).
  const hasLiveStory = [...onPage].some((id) => cards[id]);
  const isLive = liveJson !== null && liveJson === currentJson;

  const nothing = blocks.length === 0;
  // Each item's `id` gives it its keyboard shortcut (see src/lib/shortcuts/list.ts).
  // Clear is in the File menu and is also a button beside Publish.
  const clearItem: MenuItem = { id: "homepage.clear", label: "Clear homepage…", disabled: nothing || !!busy, onSelect: () => openPanel("clear") };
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
        { id: "homepage.exportPdf", label: "Export as PDF", disabled: nothing || !!busy, onSelect: () => exportAs("pdf") },
        { id: "homepage.exportPng", label: "Export as PNG", disabled: nothing || !!busy, onSelect: () => exportAs("png") },
        { id: "homepage.exportJpg", label: "Export as JPG", disabled: nothing || !!busy, onSelect: () => exportAs("jpg") },
        "separator",
        { id: "homepage.discard", label: "Discard changes…", disabled: !dirty || !!busy, onSelect: () => openPanel("discard") },
        clearItem,
      ],
    },
    {
      label: "Articles",
      items: [
        { id: "homepage.addArticle", label: "Add article…", onSelect: () => openPanel("article") },
        { id: "homepage.addEdition", label: "Add all articles from edition…", onSelect: () => openPanel("edition") },
        { id: "homepage.addCategory", label: "Add all articles from category…", onSelect: () => openPanel("category") },
      ],
    },
    {
      label: "Cosmetic",
      items: [
        { id: "homepage.addHeading", label: "Add section heading", onSelect: () => addBlocks([newHeading(layoutBottom(blocks))]) },
        { id: "homepage.addDivider", label: "Add divider", onSelect: () => addBlocks([newDivider(layoutBottom(blocks))]) },
        { id: "homepage.addText", label: "Add text", onSelect: () => addBlocks([newText(layoutBottom(blocks))]) },
        "separator",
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
    return block?.querySelector<HTMLElement>("input, textarea") ?? block;
  };

  return (
    <>
      <div className="rounded-lg border bg-white p-6 text-sm text-neutral-700 lg:hidden">
        <h1 className="mb-2 text-xl font-semibold">Homepage</h1>
        The homepage builder needs a wider screen (at least 1024px). Open this page on a laptop or desktop computer.
      </div>

      <div className="hidden space-y-4 lg:block">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h1 className="text-2xl font-semibold">Homepage</h1>
            <p className="text-sm text-neutral-500">
              Drag a block to move it. Click it to resize it or change its options. Everything snaps to the grid, and blocks in the way move down. Stories without a photo fit their text.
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
                : "Never published (the site shows an automatic layout)"}
            </span>
          </div>
        </div>

        {/* Sticky so the menus stay reachable while scrolling a long page. An open menu goes over a pop-out (z-50) that's in its way. */}
        <div ref={toolbar} className="sticky top-0 z-40 has-aria-expanded:z-60 rounded-lg border bg-white/95 p-1.5 shadow-sm backdrop-blur">
          <div className="flex items-center justify-between">
            <MenuBar label="Homepage menu" menus={menus} />
            <div className="flex gap-4">
              <button
                type="button"
                className="rounded border border-neutral-300 bg-white px-3 py-1.5 text-sm hover:bg-neutral-50 disabled:opacity-50"
                title={clearKeys || undefined}
                disabled={clearItem.disabled}
                onClick={() => openPanel("clear")}
              >
                Clear homepage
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
          blocks={blocks}
          cards={cards}
          selectedId={selectedId}
          onSelect={setSelectedId}
          onBlocksChange={onBlocksChange}
          onFit={onFit}
        />
      </div>

      {panel && (
        <Popout
          key={panel} // a fresh one when switching between them
          title={PANELS[panel].title}
          width={PANELS[panel].width}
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
            <Confirm action="Clear homepage" disabled={nothing || !!busy} busy={panelBusy} onConfirm={clearPage} onCancel={closePanel}>
              {nothing ? (
                <p>There’s nothing to clear. The page is already empty.</p>
              ) : (
                <p>
                  This removes {blocks.length === 1 ? "the 1 item" : `all ${blocks.length} items`} from the page. Your articles
                  aren’t deleted, and the live homepage won’t change until you publish.
                </p>
              )}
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
              {!hasLiveStory && (
                <p className="text-amber-700">
                  There are no published stories on this page, so visitors will see an automatic layout of the newest edition
                  instead.
                </p>
              )}
              <p>
                Visitors will see this layout right away. It will be saved as the draft too, and a “Published” snapshot is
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
