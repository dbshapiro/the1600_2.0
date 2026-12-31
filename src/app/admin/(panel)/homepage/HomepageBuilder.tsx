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
import type { CardArticle, CardMap, HomepageBlock, HomepageLayoutData } from "@/lib/homepage/types";
import {
  createSnapshot,
  deleteSnapshot,
  loadDraft,
  publishLayout,
  renameSnapshot,
  restoreSnapshot,
  saveDraft,
} from "./actions";
import { ArticlePickerPanel, EditionPanel, SnapshotNamePanel, type EditionOption } from "./AddPanels";
import { BuilderCanvas } from "./BuilderCanvas";
import { SnapshotsPanel } from "./SnapshotsPanel";
import type { SnapshotSummary } from "./snapshots";

type Panel = "edition" | "article" | "snapshot" | "clear" | "publish" | null;
type Status = { kind: "ok" | "error"; text: string } | null;

const serialize = (blocks: HomepageBlock[]) => JSON.stringify({ blocks });
const btn = "rounded border border-neutral-300 bg-white px-3 py-1.5 text-sm hover:bg-neutral-50 disabled:opacity-50";
const primary = "rounded bg-neutral-900 px-3 py-1.5 text-sm text-white hover:bg-neutral-700 disabled:opacity-50";

export function HomepageBuilder({
  initialLayout,
  initialCards,
  initialSnapshots,
  editions,
  publishedAt: initialPublishedAt,
  draftIsLive,
}: {
  initialLayout: HomepageLayoutData;
  initialCards: CardMap;
  initialSnapshots: SnapshotSummary[];
  editions: EditionOption[];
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
  const [showSnapshots, setShowSnapshots] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // Set by "Clear homepage" so it can be undone. `empty` is the exact array the
  // clear put on the canvas: any later change (add, load, restore, discard)
  // swaps in a different array, which withdraws the Undo without extra tracking.
  const [cleared, setCleared] = useState<{ removed: HomepageBlock[]; empty: HomepageBlock[] } | null>(null);
  const scrollTo = useRef<string | null>(null);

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

  function addFromEdition(list: CardArticle[], mode: "append" | "replace", skipExisting: boolean) {
    mergeCards(list);
    const replace = mode === "replace";
    const chosen = replace || !skipExisting ? list : list.filter((c) => !onPage.has(c.id));
    if (chosen.length === 0) {
      setStatus({ kind: "error", text: "Every story in that edition is already on the page." });
      return;
    }
    const items = frontPageOrder(chosen.map((c) => ({ articleId: c.id, hasImage: !!c.image })));
    addBlocks(autoArrange(items, replace ? 0 : layoutBottom(blocks)), { replace });
    setPanel(null);
    setStatus({ kind: "ok", text: `Added ${chosen.length} stories. Drag and resize to taste, then Save draft.` });
  }

  function addArticle(card: CardArticle) {
    mergeCards([card]);
    addBlocks([newArticleBlock({ articleId: card.id, hasImage: !!card.image }, layoutBottom(blocks))]);
    setPanel(null);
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
    setPanel(null);
    setShowSnapshots(true);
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

  const latestEdition = editions[0]?.label;
  const defaultSnapshotName = `${latestEdition ? `${latestEdition} front page` : "Front page"} — ${new Date().toLocaleDateString(
    undefined,
    { dateStyle: "medium" },
  )}`;
  // Unpublished or deleted articles have no card. With no live story at all, the
  // public page falls back to an automatic layout (see getPublicHomepage).
  const hasLiveStory = [...onPage].some((id) => cards[id]);
  const isLive = liveJson !== null && liveJson === currentJson;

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

        {/* Toolbar — sticky so it stays reachable while scrolling a long page. */}
        <div className="sticky top-0 z-40 rounded-lg border bg-white/95 p-2 shadow-sm backdrop-blur">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={btn} onClick={() => setPanel(panel === "edition" ? null : "edition")}>
              Add all articles from edition ▾
            </button>
            <button type="button" className={btn} onClick={() => setPanel(panel === "article" ? null : "article")}>
              Add article…
            </button>
            <button type="button" className={btn} onClick={() => addBlocks([newHeading(layoutBottom(blocks))])}>
              + Section heading
            </button>
            <button type="button" className={btn} onClick={() => addBlocks([newDivider(layoutBottom(blocks))])}>
              + Divider
            </button>
            <button type="button" className={btn} onClick={() => addBlocks([newText(layoutBottom(blocks))])}>
              + Text
            </button>
            <button
              type="button"
              className={btn}
              disabled={!hasGaps}
              title="Move everything up to fill empty space"
              onClick={() => setBlocks((prev) => closeGaps(prev))}
            >
              Close gaps
            </button>

            <div className="ml-auto flex flex-wrap items-center gap-2">
              <button
                type="button"
                className={btn}
                disabled={blocks.length === 0 || !!busy}
                onClick={() => setPanel(panel === "clear" ? null : "clear")}
              >
                Clear homepage
              </button>
              <button type="button" className={btn} disabled={!dirty || !!busy} onClick={discard}>
                Discard changes
              </button>
              <button type="button" className={btn} disabled={!dirty || !!busy} onClick={save}>
                {busy === "save" ? "Saving…" : "Save draft"}
              </button>
              <button type="button" className={btn} disabled={!!busy} onClick={preview}>
                Preview ↗
              </button>
              <button type="button" className={btn} onClick={() => setPanel(panel === "snapshot" ? null : "snapshot")}>
                Save snapshot…
              </button>
              <button
                type="button"
                className={btn}
                aria-expanded={showSnapshots}
                onClick={() => setShowSnapshots((s) => !s)}
              >
                Snapshots ({snapshots.length}) {showSnapshots ? "▴" : "▾"}
              </button>
              <button
                type="button"
                className={primary}
                disabled={!!busy}
                onClick={() => setPanel(panel === "publish" ? null : "publish")}
              >
                {busy === "publish" ? "Publishing…" : "Publish"}
              </button>
            </div>
          </div>

          {panel && (
            <div className="mt-2 max-w-xl rounded-md border border-neutral-200 bg-neutral-50 p-3">
              {panel === "edition" && (
                <EditionPanel
                  editions={editions}
                  hasBlocks={blocks.length > 0}
                  onAdd={addFromEdition}
                  onClose={() => setPanel(null)}
                />
              )}
              {panel === "article" && <ArticlePickerPanel onPick={addArticle} onPage={onPage} />}
              {panel === "snapshot" && (
                <SnapshotNamePanel
                  defaultName={defaultSnapshotName}
                  onSave={saveSnapshot}
                  onClose={() => setPanel(null)}
                />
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

          {(status || canUndoClear) && (
            <p className={`mt-2 px-1 text-sm ${status?.kind === "error" ? "text-red-600" : "text-green-700"}`} role="status">
              {status?.text}{" "}
              {canUndoClear && (
                <button type="button" className="underline disabled:opacity-50" disabled={!!busy} onClick={undoClear}>
                  Undo clear
                </button>
              )}
            </p>
          )}
        </div>

        {showSnapshots && (
          <section className="space-y-2">
            <h2 className="text-sm font-semibold text-neutral-700">Snapshots</h2>
            <SnapshotsPanel
              snapshots={snapshots}
              dirty={dirty}
              onRestore={restore}
              onRename={rename}
              onDelete={remove}
            />
          </section>
        )}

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
