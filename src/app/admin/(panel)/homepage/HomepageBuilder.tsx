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
import { useKeysFor, useShortcuts } from "@/components/admin/Shortcuts";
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

type Panel = "edition" | "category" | "article" | "snapshot" | "snapshots" | "clear" | "discard" | "publish" | null;
type Status = { kind: "ok" | "error"; text: string } | null;

const serialize = (blocks: HomepageBlock[]) => JSON.stringify({ blocks });
const btn = "rounded border border-neutral-300 bg-white px-3 py-1.5 text-sm hover:bg-neutral-50 disabled:opacity-50";
const primary = "rounded bg-neutral-900 px-3 py-1.5 text-sm text-white hover:bg-neutral-700 disabled:opacity-50";

export function HomepageBuilder({
  initialLayout,
  initialCards,
  initialSnapshots,
  editions,
  categories,
  publishedAt: initialPublishedAt,
  draftIsLive,
}: {
  initialLayout: HomepageLayoutData;
  initialCards: CardMap;
  initialSnapshots: SnapshotSummary[];
  editions: EditionOption[];
  categories: CategoryOption[];
  publishedAt: string | null;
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
  const [panel, setPanel] = useState<Panel>(null);
  const [status, setStatus] = useState<Status>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // Set by "Clear homepage" so it can be undone. `empty` is the exact array the
  // clear put on the canvas: any later change (add, load, restore, discard)
  // swaps in a different array, which withdraws the Undo without extra tracking.
  const [cleared, setCleared] = useState<{ removed: HomepageBlock[]; empty: HomepageBlock[] } | null>(null);
  const keysFor = useKeysFor();
  const scrollTo = useRef<string | null>(null);
  const toolbar = useRef<HTMLDivElement>(null);
  const panelBox = useRef<HTMLDivElement>(null);

  const currentJson = serialize(blocks);
  const dirty = currentJson !== savedJson;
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
      if (e.metaKey || e.ctrlKey || e.altKey) return;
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

  // Move the keyboard into a box when it opens, unless one of its fields already took it.
  useEffect(() => {
    if (panel && !panelBox.current?.contains(document.activeElement)) panelBox.current?.focus();
  }, [panel]);

  function openPanel(next: Exclude<Panel, null>) {
    setPanel(next);
    // Already open, so the effect above won't run: bring the keyboard back to it.
    const box = panelBox.current;
    if (next === panel && box && !box.contains(document.activeElement)) (box.querySelector<HTMLElement>("input, select") ?? box).focus();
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
    setPanel(null);
    if (!r) return;
    if (!r.ok) return setStatus({ kind: "error", text: r.error });
    setSavedJson(json);
    setLiveJson(json);
    setPublishedAt(r.publishedAt);
    setSnapshots(r.snapshots);
    setStatus({ kind: "ok", text: "Published! The live homepage is updated (a snapshot was saved too)." });
  }

  async function discard() {
    const r = await run("discard", () => loadDraft());
    setPanel(null);
    if (!r) return;
    mergeCards(r.cards);
    setBlocks(r.layout.blocks);
    setSavedJson(serialize(r.layout.blocks));
    setSelectedId(null);
    setStatus({ kind: "ok", text: "Changes discarded. Showing the last saved draft." });
  }

  async function saveSnapshot(name: string) {
    const r = await run("snapshot", () => createSnapshot(name, layout));
    if (!r) return "Could not save the snapshot";
    if (!r.ok) return r.error;
    setSnapshots(r.snapshots);
    setPanel("snapshots");
    setStatus({ kind: "ok", text: `Snapshot “${name.trim()}” saved.` });
    return null;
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
    if (r?.ok) setSnapshots(r.snapshots);
    else if (r) setStatus({ kind: "error", text: r.error });
  }

  async function remove(id: string) {
    const r = await run("delete", () => deleteSnapshot(id));
    if (r?.ok) setSnapshots(r.snapshots);
    else if (r) setStatus({ kind: "error", text: r.error });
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
        { id: "homepage.theme", label: "Theme editor ↗", href: "/admin/appearance" },
      ],
    },
  ];
  const publishItem: MenuItem = { id: "homepage.publish", label: "Publish", disabled: !!busy, onSelect: () => openPanel("publish") };
  const publishKeys = keysFor("homepage.publish");
  const clearKeys = keysFor("homepage.clear");
  // In a narrow window the editor is hidden, so its keys shouldn't change a page nobody can see.
  const isShown = () => !!toolbar.current?.offsetParent;
  useShortcuts(itemHandlers([...menus.flatMap((m) => m.items), publishItem], isShown));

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

        {/* Sticky so the menus stay reachable while scrolling a long page. */}
        <div ref={toolbar} className="sticky top-0 z-40 rounded-lg border bg-white/95 p-1.5 shadow-sm backdrop-blur">
          <div className="flex items-center justify-between">
            <MenuBar label="Homepage menu" menus={menus} />
            <div className="flex gap-4">
              <button
                type="button"
                className={btn}
                title={clearKeys || undefined}
                disabled={clearItem.disabled}
                onClick={() => (panel === "clear" ? setPanel(null) : openPanel("clear"))}
              >
                Clear homepage
              </button>
              <button
                type="button"
                className={primary}
                title={publishKeys || undefined}
                disabled={!!busy}
                onClick={() => (panel === "publish" ? setPanel(null) : openPanel("publish"))}
              >
                {busy === "publish" ? "Publishing…" : "Publish"}
              </button>
            </div>
          </div>

          {panel && (
            <div
              ref={panelBox}
              tabIndex={-1}
              className={`relative mt-2 max-h-[70vh] overflow-y-auto rounded-md border border-neutral-200 bg-neutral-50 p-3 pr-10 outline-none ${panel === "snapshots" || panel === "article" ? "max-w-3xl" : "max-w-xl"}`}
              onKeyDown={(e) => {
                if (e.metaKey || e.ctrlKey) return; // let shortcuts through
                e.stopPropagation(); // Delete and the arrows would change the selected block
                if (e.key === "Escape") setPanel(null);
              }}
            >
              <button
                type="button"
                aria-label="Close"
                className="absolute right-2 top-2 rounded px-2 py-0.5 text-neutral-500 hover:bg-neutral-200"
                onClick={() => setPanel(null)}
              >
                ✕
              </button>
              {(panel === "edition" || panel === "category") && (
                <AddManyPanel
                  key={panel} // a fresh box when switching between the two menu items
                  startWith={panel}
                  editions={editions}
                  categories={categories}
                  blockCount={blocks.length}
                  onPage={onPage}
                  onAdd={addMany}
                  onClose={() => setPanel(null)}
                />
              )}
              {panel === "article" && <ArticlePicker onAdd={addArticles} onPage={onPage} room={MAX_BLOCKS - blocks.length} />}
              {panel === "snapshot" && (
                <SnapshotNamePanel
                  defaultName={defaultSnapshotName}
                  onSave={saveSnapshot}
                  onClose={() => setPanel(null)}
                />
              )}
              {panel === "snapshots" && (
                <div className="space-y-2">
                  <h2 className="text-sm font-semibold text-neutral-700">Snapshots</h2>
                  <SnapshotsPanel snapshots={snapshots} dirty={dirty} onRestore={restore} onRename={rename} onDelete={remove} />
                </div>
              )}
              {panel === "discard" && (
                <div className="space-y-2 text-sm">
                  <p>Go back to the last saved draft? Everything you’ve changed since then will be lost.</p>
                  <div className="flex gap-2">
                    <button type="button" className={primary} disabled={!dirty || !!busy} onClick={discard}>
                      Discard changes
                    </button>
                    <button type="button" className={btn} onClick={() => setPanel(null)}>
                      Cancel
                    </button>
                  </div>
                </div>
              )}
              {panel === "clear" && (
                <div className="space-y-2 text-sm">
                  <p>
                    Remove {blocks.length === 1 ? "the 1 item" : `all ${blocks.length} items`} from this page? Your
                    articles aren’t deleted, and the live homepage won’t change until you publish.
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      className={primary}
                      disabled={blocks.length === 0 || !!busy}
                      onClick={clearPage}
                    >
                      Clear homepage
                    </button>
                    <button type="button" className={btn} onClick={() => setPanel(null)}>
                      Cancel
                    </button>
                  </div>
                </div>
              )}
              {panel === "publish" && (
                <div className="space-y-2 text-sm">
                  {!hasLiveStory && (
                    <p className="text-amber-700">
                      There are no published stories on this page, so visitors will see an automatic layout of the
                      newest edition instead.
                    </p>
                  )}
                  <p>
                    Make this layout the live homepage? It will be saved as the draft too, and a “Published” snapshot
                    is recorded so you can roll back.
                  </p>
                  <div className="flex gap-2">
                    <button type="button" className={primary} disabled={!!busy} onClick={publish}>
                      {busy === "publish" ? "Publishing…" : "Publish now"}
                    </button>
                    <button type="button" className={btn} onClick={() => setPanel(null)}>
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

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
    </>
  );
}
