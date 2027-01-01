"use client";
import { useEffect, useId, useRef, useState } from "react";
import type { ArticleFilter } from "@/lib/homepage/article-filter";
import type { CardArticle } from "@/lib/homepage/types";
import { findArticles, getFilterChoices, type FilterChoice, type FilterChoices } from "./picker-actions";
import { WriterFilter } from "./WriterFilter";

const btn = "rounded border border-neutral-300 bg-white px-3 py-1.5 text-sm hover:bg-neutral-50 disabled:opacity-50";
const primary = "rounded bg-neutral-900 px-3 py-1.5 text-sm text-white hover:bg-neutral-700 disabled:opacity-50";
const field = "w-full rounded border border-neutral-300 bg-white px-2 py-1.5";
const link = "text-blue-700 hover:underline";

const NO_FILTER: ArticleFilter = { query: "", editionId: "", writerId: "", categoryId: "" };
const LOAD_ERROR = "Couldn’t load the articles. Check your connection, then try again.";

/** "1 article", "3 articles" */
const count = (n: number) => `${n.toLocaleString("en-US")} article${n === 1 ? "" : "s"}`;

/** "Add article…": find published articles, then add one right away or tick several and add them together. */
export function ArticlePicker({
  onAdd,
  onPage,
  room,
}: {
  onAdd: (cards: CardArticle[]) => void;
  /** Ids of the articles already on the page. */
  onPage: Set<string>;
  /** How many more blocks the page can hold. */
  room: number;
}) {
  const ids = useId();
  const [filter, setFilter] = useState(NO_FILTER);
  const [choices, setChoices] = useState<FilterChoices | null>(null);
  const [choicesFailed, setChoicesFailed] = useState(false);
  const [found, setFound] = useState<{ cards: CardArticle[]; total: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tries, setTries] = useState(0); // "Try again" adds one, which runs the search again
  // Whole articles rather than ids, so ones the filters now hide can still be listed and added.
  const [ticked, setTicked] = useState<CardArticle[]>([]);
  const searchBox = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  // Goes up with every new search. An answer to an older one is thrown away.
  const searchNumber = useRef(0);

  useEffect(() => {
    getFilterChoices().then(setChoices, () => setChoicesFailed(true));
  }, []);

  async function load(skip: number) {
    const mine = searchNumber.current;
    setLoading(true);
    const r = await findArticles(filter, skip).catch(() => ({ ok: false as const, error: LOAD_ERROR }));
    if (mine !== searchNumber.current) return false;
    setLoading(false);
    setError(r.ok ? null : r.error);
    if (!r.ok) return false;
    setFound((prev) => {
      const before = skip && prev ? prev.cards : [];
      // If someone publishes a story in the meantime, the next page can repeat one.
      return { total: r.total, cards: [...before, ...r.cards.filter((c) => !before.some((b) => b.id === c.id))] };
    });
    return true;
  }

  // Search when the words or filters change, once typing pauses for 250ms.
  useEffect(() => {
    searchNumber.current++;
    const t = setTimeout(() => {
      load(0);
      list.current?.scrollTo({ top: 0 });
    }, 250);
    return () => clearTimeout(t);
    // `load` is a new function on every render; only these should start a search.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, tries]);

  function change(part: Partial<ArticleFilter>) {
    setLoading(true);
    setFilter((prev) => ({ ...prev, ...part }));
  }

  async function showMore() {
    const shownBefore = found?.cards.length ?? 0;
    // Carry on from the first new row; the button may be gone by now.
    if (await load(shownBefore)) requestAnimationFrame(() => rows()[shownBefore]?.focus({ preventScroll: true }));
  }

  /** Each row's tick box, or its "Add again" button if the article is on the page. */
  const rows = () => [...(list.current?.querySelectorAll<HTMLElement>("[data-row]") ?? [])];

  const isTicked = (c: CardArticle) => ticked.some((t) => t.id === c.id);
  const toggle = (c: CardArticle) =>
    setTicked((prev) => (prev.some((t) => t.id === c.id) ? prev.filter((t) => t.id !== c.id) : [...prev, c]));

  /** For buttons that disappear when used: without this the keyboard would be left nowhere. */
  const backToSearch = () => searchBox.current?.focus();

  function add(cards: CardArticle[]) {
    if (cards.length > 0 && cards.length <= room) onAdd(cards);
  }

  function onListKeyDown(e: React.KeyboardEvent, card?: CardArticle) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const all = rows();
      const at = all.findIndex((el) => el === document.activeElement);
      e.preventDefault(); // or the list would scroll as well
      if (e.key === "ArrowUp" && at <= 0) backToSearch();
      else all[at + (e.key === "ArrowDown" ? 1 : -1)]?.focus();
    } else if (e.key === "Enter" && card) {
      // On a tick box: add what's ticked, or this one if nothing is.
      e.preventDefault();
      add(ticked.length ? ticked : [card]);
    }
  }

  const filtered = Object.values(filter).some((v) => v.trim());
  const shown = found?.cards ?? [];
  const hidden = ticked.filter((t) => !shown.some((c) => c.id === t.id)).length;
  const again = ticked.filter((t) => onPage.has(t.id)).length;
  const full = room <= 0 || ticked.length > room;

  const dropdown = (label: string, all: string, key: "editionId" | "categoryId", options: FilterChoice[] | undefined) => (
    <label className="block min-w-0">
      <span className="mb-1 block text-xs text-neutral-600">{label}</span>
      <select value={filter[key]} disabled={!options} onChange={(e) => change({ [key]: e.target.value })} className={field}>
        <option value="">{all}</option>
        {options?.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <div className="space-y-2 text-sm">
      <input
        ref={searchBox}
        autoFocus
        aria-label="Search published articles"
        value={filter.query}
        maxLength={200}
        onChange={(e) => change({ query: e.target.value })}
        onKeyDown={(e) => {
          if (e.key !== "ArrowDown") return;
          e.preventDefault();
          rows()[0]?.focus();
        }}
        placeholder="Search published articles by title or writer…"
        className={field}
      />
      <div className="grid grid-cols-3 gap-2">
        {dropdown("Edition", "All editions", "editionId", choices?.editions)}
        <div className="min-w-0">
          <label htmlFor={`${ids}-writer`} className="mb-1 block text-xs text-neutral-600">
            Writer
          </label>
          <WriterFilter
            id={`${ids}-writer`}
            writers={choices?.writers ?? []}
            value={filter.writerId}
            onChange={(writerId) => change({ writerId })}
            className={field}
          />
        </div>
        {dropdown("Category", "All categories", "categoryId", choices?.categories)}
      </div>
      {choicesFailed && <p className="text-red-600">Couldn’t load the filters. Close this box and open it again to retry.</p>}

      <div className="flex min-h-5 items-center justify-between gap-2 text-xs text-neutral-600">
        <p role="status">
          {loading && "Searching…"}
          {!loading && !error && found && (
            <>
              {count(found.total)} {filtered ? (found.total === 1 ? "matches" : "match") : "published"}
              {shown.length < found.total && `, showing the first ${shown.length}`}
            </>
          )}
        </p>
        {filtered && (
          <button
            type="button"
            className={link}
            onClick={() => {
              change(NO_FILTER);
              backToSearch();
            }}
          >
            Clear search and filters
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-red-600">
          {error}{" "}
          <button
            type="button"
            className="underline"
            onClick={() => {
              setLoading(true);
              setError(null);
              setTries((n) => n + 1);
              backToSearch();
            }}
          >
            Try again
          </button>
        </p>
      )}

      {/* Always the same height, so the buttons below don't jump around while searching. */}
      <ul
        ref={list}
        aria-label="Articles"
        aria-busy={loading}
        className={`h-[34vh] min-h-40 divide-y divide-neutral-200 overflow-y-auto rounded border border-neutral-200 bg-white ${loading && found ? "opacity-60" : ""}`}
      >
        {!found && loading && <li className="p-3 text-neutral-500">Loading…</li>}
        {found && !loading && shown.length === 0 && (
          <li className="p-3 text-neutral-500">{filtered ? "No published articles match." : "No articles are published yet."}</li>
        )}
        {shown.map((c) => {
          const used = onPage.has(c.id);
          return (
            <li key={c.id} className={`flex items-center gap-3 pr-2 ${isTicked(c) ? "bg-blue-50" : "hover:bg-neutral-50"}`}>
              {/* A label makes the whole row work the tick box inside it. */}
              <label className={`flex min-w-0 flex-1 items-center gap-3 p-2 ${used ? "" : "cursor-pointer"}`}>
                <input
                  type="checkbox"
                  data-row={used ? undefined : true}
                  disabled={used} // "Add again" ticks these, so a story isn't added twice by accident
                  checked={isTicked(c)}
                  onChange={() => toggle(c)}
                  onKeyDown={(e) => onListKeyDown(e, c)}
                  className="h-4 w-4 shrink-0"
                />
                {c.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={c.image.url} alt="" loading="lazy" className="h-10 w-14 shrink-0 rounded object-cover" />
                ) : (
                  <span className="h-10 w-14 shrink-0 rounded bg-neutral-100" />
                )}
                <span className={`min-w-0 flex-1 ${used && !isTicked(c) ? "opacity-60" : ""}`}>
                  <span className="block truncate font-medium">{c.title}</span>
                  <span className="block truncate text-xs text-neutral-600">
                    {[c.edition?.label, c.writers.map((w) => w.name).join(", ")].filter(Boolean).join(" · ")}
                  </span>
                </span>
              </label>
              {used && (
                <>
                  <span className="shrink-0 text-xs text-neutral-600">On page</span>
                  <button
                    type="button"
                    data-row
                    aria-label={`${isTicked(c) ? "Don’t add again" : "Add again"}: ${c.title}`}
                    onClick={() => toggle(c)}
                    onKeyDown={(e) => onListKeyDown(e)}
                    className={`shrink-0 text-xs ${link}`}
                  >
                    {isTicked(c) ? "Don’t add again" : "Add again"}
                  </button>
                </>
              )}
              {/* The quick way to add just one. Once something is ticked, the button below adds instead. */}
              {!used && ticked.length === 0 && (
                <button type="button" aria-label={`Add ${c.title}`} disabled={full} onClick={() => add([c])} className={`shrink-0 ${btn}`}>
                  Add
                </button>
              )}
            </li>
          );
        })}
        {found && shown.length < found.total && (
          <li className="p-2 text-center">
            <button type="button" onClick={() => !loading && showMore()} className={btn}>
              Show more ({(found.total - shown.length).toLocaleString("en-US")} left)
            </button>
          </li>
        )}
      </ul>

      {/* Sticks to the bottom of the box, so it's in reach on a short screen too. */}
      <div className="sticky -bottom-3 -mb-3 space-y-2 bg-neutral-50 pb-3 pt-1">
        {ticked.length > 0 && (
          <ul aria-label="Ticked articles" className="flex max-h-20 flex-wrap gap-1 overflow-y-auto">
            {ticked.map((c) => (
              <li key={c.id} className="flex max-w-56 items-center rounded bg-blue-100 pl-2 text-xs" title={c.title}>
                <span className="truncate">{c.title}</span>
                <button
                  type="button"
                  aria-label={`Untick ${c.title}`}
                  onClick={() => {
                    toggle(c);
                    backToSearch();
                  }}
                  className="rounded px-1.5 py-1 hover:bg-blue-200"
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
        )}
        {full && (
          <p role="alert" className="text-red-600">
            {room <= 0
              ? "This page is full. Remove something from it before adding more."
              : `Only ${room} more ${room === 1 ? "item fits" : "items fit"} on this page. Untick ${ticked.length - room} to add the rest.`}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" disabled={ticked.length === 0 || full} onClick={() => add(ticked)} className={primary}>
            {ticked.length ? `Add ${count(ticked.length)}` : "Add articles"}
          </button>
          {ticked.length === 0 ? (
            <span className="text-xs text-neutral-600">Tick the articles you want, or press Add on just one.</span>
          ) : (
            <>
              <button
                type="button"
                className={link}
                onClick={() => {
                  setTicked([]);
                  backToSearch();
                }}
              >
                Untick all
              </button>
              <span role="status" className="text-xs text-neutral-600">
                {[
                  hidden > 0 && `${hidden} of the ticked ${hidden === 1 ? "articles isn’t" : "articles aren’t"} in the list above.`,
                  again > 0 && `${again} ${again === 1 ? "is" : "are"} already on the page.`,
                ]
                  .filter(Boolean)
                  .join(" ")}
              </span>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
