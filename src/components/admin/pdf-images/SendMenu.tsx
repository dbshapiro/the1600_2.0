"use client";
import { useEffect, useRef, useState } from "react";
import { searchArticlesAction } from "@/lib/pdf-images/actions";

/** An import item the job's images can be sent to. */
export type ItemTarget = {
  id: string;
  title: string;
  photoUrl: string | null;
  hasPhoto: boolean;
  articleId: string | null;
};

export type SendChoice = { target: { type: "item" | "article"; id: string }; title: string; mode: "main" | "inline"; hasArticle: boolean };

type ArticleHit = { id: string; title: string; status: string; imageUrl: string | null };

/**
 * "Send to article ▾" dropdown: this job's import items first (when there are
 * any), then a search over every article.
 */
export function SendMenu({ items, count, disabled, onPick }: { items: ItemTarget[]; count: number; disabled: boolean; onPick: (c: SendChoice) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<ArticleHit[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  // close on outside click / Escape
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // debounced article search (waits 250 ms after the last keystroke)
  useEffect(() => {
    if (!open) return;
    let alive = true;
    const t = setTimeout(async () => {
      const res = await searchArticlesAction(q);
      if (!alive) return;
      if (res.ok) {
        setHits(res.articles);
        setError(null);
      } else setError(res.error);
    }, 250);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [q, open]);

  const pick = (c: SendChoice) => {
    setOpen(false);
    onPick(c);
  };
  const btn = "rounded border bg-white px-2 py-1 text-xs hover:bg-neutral-50 disabled:opacity-40 disabled:hover:bg-white";
  const plural = count > 1 ? `first of ${count}` : "";

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        className="rounded bg-neutral-900 px-4 py-2 text-sm text-white hover:bg-neutral-700 disabled:opacity-40"
        aria-expanded={open}
      >
        Send to article ▾
      </button>
      {open && (
        <div className="absolute right-0 z-20 mt-1 w-[min(92vw,30rem)] rounded-lg border bg-white p-3 shadow-lg space-y-3">
          {items.length > 0 && (
            <div>
              <p className="mb-1 text-xs font-medium uppercase tracking-wide text-neutral-500">Articles in this import</p>
              <ul className="max-h-64 divide-y overflow-auto rounded border">
                {items.map((it) => (
                  <li key={it.id} className="flex items-center gap-2 px-2 py-1.5">
                    {it.photoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={it.photoUrl} alt="" className="h-8 w-8 flex-none rounded object-cover" />
                    ) : (
                      <span className="h-8 w-8 flex-none rounded bg-neutral-100" />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm">{it.title}</p>
                      <p className="text-xs text-neutral-500">
                        {it.hasPhoto ? "Has a photo" : "No photo yet"}
                        {it.articleId ? " · draft created" : ""}
                      </p>
                    </div>
                    <button type="button" className={btn} onClick={() => pick({ target: { type: "item", id: it.id }, title: it.title, mode: "main", hasArticle: !!it.articleId })}>
                      Main photo{plural && ` (${plural})`}
                    </button>
                    <button
                      type="button"
                      className={btn}
                      disabled={!it.articleId}
                      title={it.articleId ? undefined : "Create drafts first — the body only exists on a real article"}
                      onClick={() => pick({ target: { type: "item", id: it.id }, title: it.title, mode: "inline", hasArticle: true })}
                    >
                      Insert in body
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div>
            <p className="mb-1 text-xs font-medium uppercase tracking-wide text-neutral-500">{items.length ? "Any other article" : "Articles"}</p>
            <input
              autoFocus={!items.length}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search by title…"
              className="mb-1 w-full rounded border bg-white px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-neutral-300"
            />
            {error && <p className="text-xs text-red-600">{error}</p>}
            {hits === null ? (
              <p className="text-xs text-neutral-500">Loading…</p>
            ) : hits.length === 0 ? (
              <p className="text-xs text-neutral-500">No articles found.</p>
            ) : (
              <ul className="max-h-64 divide-y overflow-auto rounded border">
                {hits.map((a) => (
                  <li key={a.id} className="flex items-center gap-2 px-2 py-1.5">
                    {a.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={a.imageUrl} alt="" className="h-8 w-8 flex-none rounded object-cover" />
                    ) : (
                      <span className="h-8 w-8 flex-none rounded bg-neutral-100" />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm">{a.title}</p>
                      <p className="text-xs text-neutral-500">
                        {a.status === "PUBLISHED" ? "Published" : "Draft"}
                        {a.imageUrl ? " · has a photo" : ""}
                      </p>
                    </div>
                    <button type="button" className={btn} onClick={() => pick({ target: { type: "article", id: a.id }, title: a.title, mode: "main", hasArticle: true })}>
                      Main photo{plural && ` (${plural})`}
                    </button>
                    <button type="button" className={btn} onClick={() => pick({ target: { type: "article", id: a.id }, title: a.title, mode: "inline", hasArticle: true })}>
                      Insert in body
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
