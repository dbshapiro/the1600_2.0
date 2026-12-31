"use client";
import { useEffect, useState, useTransition } from "react";
import type { CardArticle } from "@/lib/homepage/types";
import { getEditionArticles, searchArticles } from "./actions";

export type EditionOption = { id: string; label: string; count: number };

const btn = "rounded border border-neutral-300 bg-white px-3 py-1.5 text-sm hover:bg-neutral-50 disabled:opacity-50";
const primary = "rounded bg-neutral-900 px-3 py-1.5 text-sm text-white hover:bg-neutral-700 disabled:opacity-50";

/** "Add all articles from edition": pick an edition, then append or replace. */
export function EditionPanel({
  editions,
  hasBlocks,
  onAdd,
  onClose,
}: {
  editions: EditionOption[];
  hasBlocks: boolean;
  onAdd: (cards: CardArticle[], mode: "append" | "replace", skipExisting: boolean) => void;
  onClose: () => void;
}) {
  const firstWithStories = editions.find((e) => e.count > 0) ?? editions[0];
  const [editionId, setEditionId] = useState(firstWithStories?.id ?? "");
  const [mode, setMode] = useState<"append" | "replace">(hasBlocks ? "append" : "replace");
  const [skipExisting, setSkipExisting] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const selected = editions.find((e) => e.id === editionId);

  function add() {
    start(async () => {
      setError(null);
      const r = await getEditionArticles(editionId);
      if (!r.ok) return setError(r.error);
      if (r.cards.length === 0) return setError("That edition has no published articles yet.");
      onAdd(r.cards, mode, skipExisting);
    });
  }

  if (editions.length === 0) {
    return <p className="text-sm text-neutral-600">No editions yet. Create one under Editions first.</p>;
  }

  return (
    <div className="space-y-3 text-sm">
      <label className="block">
        <span className="mb-1 block font-medium">Edition</span>
        <select
          value={editionId}
          onChange={(e) => setEditionId(e.target.value)}
          className="w-full rounded border border-neutral-300 bg-white px-2 py-1.5"
        >
          {editions.map((e) => (
            <option key={e.id} value={e.id}>
              {e.label} ({e.count} published)
            </option>
          ))}
        </select>
      </label>
      <fieldset className="space-y-1">
        <label className="flex items-center gap-2">
          <input type="radio" checked={mode === "append"} onChange={() => setMode("append")} />
          Append below the current layout
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" checked={mode === "replace"} onChange={() => setMode("replace")} />
          Replace the whole layout
        </label>
        {mode === "append" && (
          <label className="ml-6 flex items-center gap-2 text-neutral-600">
            <input type="checkbox" checked={skipExisting} onChange={(e) => setSkipExisting(e.target.checked)} />
            Skip stories already on the page
          </label>
        )}
        {mode === "replace" && hasBlocks && (
          <p className="ml-6 text-xs text-amber-700">
            Removes everything currently on the canvas. To undo it before saving, use File → Discard changes.
          </p>
        )}
      </fieldset>
      <p className="text-xs text-neutral-500">
        Arranged automatically: the first story with a photo leads (8 columns), the next two stack beside it, and
        the rest fill a 3-across grid. Rearrange freely afterwards.
      </p>
      {error && <p className="text-red-600">{error}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={add} disabled={pending || !selected?.count} className={primary}>
          {pending ? "Adding…" : `Add ${selected?.count ?? 0} stories`}
        </button>
        <button type="button" onClick={onClose} className={btn}>
          Cancel
        </button>
      </div>
    </div>
  );
}

/** Searchable list of published articles. */
export function ArticlePickerPanel({
  onPick,
  onPage,
}: {
  onPick: (card: CardArticle) => void;
  onPage: Set<string>;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CardArticle[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Debounce: wait until typing pauses for 250ms before searching.
  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(async () => {
      const r = await searchArticles(query);
      if (cancelled) return;
      if (r.ok) {
        setResults(r.cards);
        setError(null);
      } else setError(r.error);
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [query]);

  return (
    <div className="space-y-2 text-sm">
      <input
        autoFocus
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search published articles by title or writer…"
        className="w-full rounded border border-neutral-300 px-2 py-1.5"
      />
      {error && <p className="text-red-600">{error}</p>}
      <ul className="max-h-80 divide-y overflow-y-auto rounded border border-neutral-200">
        {results === null && <li className="p-3 text-neutral-500">Loading…</li>}
        {results?.length === 0 && <li className="p-3 text-neutral-500">No published articles match.</li>}
        {results?.map((c) => (
          <li key={c.id} className="flex items-center gap-3 p-2">
            {c.image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={c.image.url} alt="" className="h-10 w-14 shrink-0 rounded object-cover" />
            ) : (
              <div className="h-10 w-14 shrink-0 rounded bg-neutral-100" />
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{c.title}</p>
              <p className="truncate text-xs text-neutral-500">
                {[c.edition?.label, c.writers.map((w) => w.name).join(", ")].filter(Boolean).join(" · ")}
              </p>
            </div>
            {onPage.has(c.id) && <span className="text-xs text-neutral-500">On page</span>}
            <button type="button" onClick={() => onPick(c)} className={btn}>
              Add
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Name prompt for "Save snapshot…". */
export function SnapshotNamePanel({
  defaultName,
  onSave,
  onClose,
}: {
  defaultName: string;
  onSave: (name: string) => Promise<string | null>;
  onClose: () => void;
}) {
  const [name, setName] = useState(defaultName);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="space-y-2 text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => setError(await onSave(name)));
      }}
    >
      <label className="block">
        <span className="mb-1 block font-medium">Snapshot name</span>
        <input
          autoFocus
          value={name}
          maxLength={120}
          onChange={(e) => setName(e.target.value)}
          className="w-full rounded border border-neutral-300 px-2 py-1.5"
        />
      </label>
      <p className="text-xs text-neutral-500">Saves the layout currently on the canvas so you can restore it later.</p>
      {error && <p className="text-red-600">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={pending || !name.trim()} className={primary}>
          {pending ? "Saving…" : "Save snapshot"}
        </button>
        <button type="button" onClick={onClose} className={btn}>
          Cancel
        </button>
      </div>
    </form>
  );
}
