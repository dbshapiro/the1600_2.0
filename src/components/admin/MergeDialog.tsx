"use client";
import { unstable_rethrow } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { mergeCategoriesAction, previewCategoryMergeAction } from "@/app/admin/(panel)/categories/actions";
import { mergeWritersAction, previewWriterMergeAction } from "@/app/admin/(panel)/writers/actions";
import type { ActionResult } from "@/lib/articles/result";
import { matchWriter } from "@/lib/import/match";
import { byArticles, MIXED_TYPES, mixesTypes, planCategories, planWriters, type MergeCounts } from "@/lib/merge/plan";
import { btnSecondary } from "./ui";

const articles = (n: number) => `${n} article${n === 1 ? "" : "s"}`;
const quote = (name: string) => `“${name}”`;
/** “A”, “B” and “C” */
const list = (words: string[]) => new Intl.ListFormat("en-US", { type: "conjunction" }).format(words);
const names = (items: { name: string }[]) => list(items.map((i) => quote(i.name)));

/** What the dialog needs to know, whichever kind is being merged. */
type View = {
  items: { id: string; name: string; slug: string; label: string; count: number; extra: string }[];
  counts: MergeCounts;
  /** Set when these can't be merged at all. */
  blocked?: string;
  /** Kind-specific consequences of keeping this one. */
  explain: (keepId: string) => { points: string[]; warnings: string[] };
};

async function loadWriters(ids: string[]): Promise<ActionResult<View>> {
  const r = await previewWriterMergeAction(ids);
  if (!r.ok) return r;
  const { writers, counts } = r.data!;
  return {
    ok: true,
    data: {
      counts,
      items: writers.map((w) => ({ ...w, label: w.name, extra: [w.bio.trim() && "bio", w.photoId && "photo"].filter(Boolean).join(" and ") })),
      explain(keepId) {
        const keep = writers.find((w) => w.id === keepId)!;
        const { bio, photo } = planWriters(writers, keepId);
        const points: string[] = [];
        const warnings: string[] = [];
        if (bio.from) points.push(`${quote(keep.name)} has no bio, so it gets the one from ${quote(bio.from.name)}.`);
        if (photo.from) points.push(`${quote(keep.name)} has no photo, so it gets the one from ${quote(photo.from.name)}.`);
        if (bio.lost.length) warnings.push(`A different bio will be lost: ${names(bio.lost)}. Copy anything you need from it first.`);
        if (photo.lost.length) warnings.push(`A different photo will no longer be used: ${names(photo.lost)}.`);
        // Imports find writers by printed name, so a spelling that isn't close to the kept one could come back.
        const comeBack = writers.filter((w) => w.id !== keepId && !matchWriter(w.name, [keep]).writer);
        if (comeBack.length) points.push(`If a later import prints ${list(comeBack.map((w) => quote(w.name)))}, that writer may be created again.`);
        return { points, warnings };
      },
    },
  };
}

async function loadCategories(ids: string[]): Promise<ActionResult<View>> {
  const r = await previewCategoryMergeAction(ids);
  if (!r.ok) return r;
  const { chosen, all, counts } = r.data!;
  const parentName = (id: string | null) => all.find((c) => c.id === id)?.name;
  return {
    ok: true,
    data: {
      counts,
      blocked: mixesTypes(chosen) ? MIXED_TYPES : undefined,
      items: chosen.map((c) => ({ ...c, label: c.parentId ? `${parentName(c.parentId)} › ${c.name}` : c.name, extra: c.type === "GAMES" ? "Games" : "" })),
      explain(keepId) {
        const keep = chosen.find((c) => c.id === keepId)!;
        const { moving, promoted, keepIsTop, description } = planCategories(chosen, all, keepId);
        const points: string[] = [];
        const warnings: string[] = [];
        if (promoted) points.push(`${quote(keep.name)} moves up to the top level, taking the place of ${quote(parentName(keep.parentId)!)}.`);
        if (moving.length) {
          const [verb, become] = moving.length === 1 ? ["moves", "becomes a top-level category"] : ["move", "become top-level categories"];
          points.push(keepIsTop ? `${names(moving)} ${verb} under ${quote(keep.name)}.` : `${names(moving)} ${become}.`);
        }
        if (description.from) points.push(`${quote(keep.name)} has no description, so it gets the one from ${quote(description.from.name)}.`);
        if (description.lost.length) warnings.push(`A different description will be lost: ${names(description.lost)}.`);
        if (!keep.showInNav && chosen.some((c) => c.showInNav)) warnings.push(`${quote(keep.name)} isn't shown in the site menu. Use Edit to show it.`);
        return { points, warnings };
      },
    },
  };
}

const KINDS = {
  writer: { plural: "writers", path: "/writer/", load: loadWriters, merge: mergeWritersAction },
  category: { plural: "categories", path: "/category/", load: loadCategories, merge: mergeCategoriesAction },
};

/**
 * "Which one do you want to keep?", what will happen, and the final button.
 * Render it to open it. <dialog> is the browser's own modal: it traps focus,
 * closes on Escape and gives focus back to the button that opened it.
 */
export function MergeDialog({
  kind,
  ids,
  onClose,
  onMerged,
}: {
  kind: keyof typeof KINDS;
  ids: string[];
  /** Always called as it closes. `stale` = the page's list may be out of date. */
  onClose: (stale: boolean) => void;
  onMerged: (message: string) => void;
}) {
  const { plural, path, load, merge } = KINDS[kind];
  const dialog = useRef<HTMLDialogElement>(null);
  const [view, setView] = useState<View | null>(null); // null = still checking
  const [keepId, setKeepId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const merging = pending && !!view;

  // Counts are fetched on opening, so they're right even if the page has been open a while.
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    start(async () => {
      try {
        const r = await load(ids);
        if (!r.ok) return setError(r.message);
        const items = byArticles(r.data!.items);
        setView({ ...r.data!, items });
        setKeepId(items[0].id);
      } catch (e) {
        unstable_rethrow(e); // redirect() (when signed out) travels as an error; let Next.js handle it
        setError("Couldn't check these. Close this and try again.");
      }
    });
    // The dialog is made fresh each time it opens, so this runs once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function confirm() {
    setError(null);
    start(async () => {
      try {
        const r = await merge({ ids, keepId });
        if (!r.ok) return setError(r.message);
        dialog.current?.close();
        onMerged(r.message ?? "Merged.");
      } catch (e) {
        unstable_rethrow(e);
        setError("Something went wrong, so these may not have been merged. Reload the page to check.");
      }
    });
  }

  const keep = view?.items.find((i) => i.id === keepId);
  const removed = view?.items.filter((i) => i.id !== keepId) ?? [];
  const extra = keep && view!.explain(keepId);

  return (
    <dialog
      ref={dialog}
      aria-labelledby="merge-title"
      onCancel={(e) => merging && e.preventDefault()}
      onClose={() => onClose(!!error)}
      className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-lg border bg-white text-left text-sm text-neutral-800 shadow-lg backdrop:bg-black/40"
    >
      <div className="flex max-h-[calc(100dvh-4rem)] flex-col">
        <div className="space-y-4 overflow-y-auto p-5 pb-3">
          <h2 id="merge-title" className="text-lg font-semibold">
            Merge {ids.length} {plural}
          </h2>
          {!view && !error && <p className="text-neutral-500">Checking their articles…</p>}
          {view?.blocked && <p className="rounded border border-amber-200 bg-amber-50 p-3 text-amber-900">{view.blocked}</p>}
          {view && keep && extra && !view.blocked && (
            <>
              <fieldset disabled={merging}>
                <legend className="mb-2 font-medium">Which one do you want to keep?</legend>
                <div className="space-y-1.5">
                  {view.items.map((i) => (
                    <label key={i.id} className={`flex cursor-pointer items-start gap-2 rounded border p-2.5 ${i.id === keepId ? "border-neutral-900 bg-neutral-50" : "hover:bg-neutral-50"}`}>
                      <input type="radio" name="keep" className="mt-0.5" checked={i.id === keepId} onChange={() => setKeepId(i.id)} />
                      <span className="min-w-0 break-words">
                        <span className="font-medium">{i.label}</span>
                        <span className="block text-xs text-neutral-500">{[articles(i.count), i.extra, path + i.slug].filter(Boolean).join(" · ")}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <div aria-live="polite" className="space-y-2">
                <h3 className="font-medium">What will happen</h3>
                <ul className="list-disc space-y-1 pl-5 break-words">
                  <li>
                    {view.counts.changed[keepId] ? articles(view.counts.changed[keepId]) : "No articles"} will change. {quote(keep.name)} will then have {articles(view.counts.total)}.
                    {view.counts.shared > 0 &&
                      ` ${view.counts.shared === 1 ? "1 article has" : `${view.counts.shared} articles have`} more than one of these ${plural}; ${view.counts.shared === 1 ? "it's" : "each is"} counted once and will list ${quote(keep.name)} once.`}
                  </li>
                  <li>Articles are never copied or deleted.</li>
                  <li>
                    {names(removed)} will be removed, and {list(removed.map((i) => path + i.slug))} will stop working.
                    {kind === "category" && " Update any links to it, such as headings on the homepage."}
                  </li>
                  {extra.points.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
                {extra.warnings.map((w) => (
                  <p key={w} className="rounded border border-amber-200 bg-amber-50 p-2.5 break-words text-amber-900">
                    {w}
                  </p>
                ))}
              </div>
            </>
          )}
          {error && (
            <p role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-red-800">
              {error}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 border-t p-4">
          {keep && !view?.blocked && <p className="mr-auto font-medium">This can&apos;t be undone.</p>}
          <button type="button" autoFocus className={btnSecondary} disabled={merging} onClick={() => dialog.current?.close()}>
            {view?.blocked ? "Close" : "Cancel"}
          </button>
          {!view?.blocked && (
            <button type="button" className="rounded bg-red-700 px-4 py-2 text-sm break-words text-white hover:bg-red-800 disabled:opacity-40" disabled={pending || !keep} onClick={confirm}>
              {merging ? "Merging…" : keep ? `Merge into ${quote(keep.name)}` : "Merge"}
            </button>
          )}
        </div>
      </div>
    </dialog>
  );
}
