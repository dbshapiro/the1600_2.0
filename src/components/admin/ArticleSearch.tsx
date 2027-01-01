"use client";
import { useState } from "react";

export type SearchableArticle = { id: string; title: string; detail: string };

const SHOWN = 8;
/** Lower-case and strip accents, so "nunez" finds "Núñez". */
export const plain = (s: string) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[’‘]/g, "'").toLowerCase();

/** Find one article by typing any words from its title, writers or edition. */
export function ArticleSearch({ articles, chosen, onChoose }: { articles: SearchableArticle[]; chosen: SearchableArticle | null; onChoose: (a: SearchableArticle | null) => void }) {
  const [query, setQuery] = useState("");
  if (chosen) {
    return (
      <div className="flex items-center gap-3 rounded border bg-neutral-50 px-3 py-2">
        <span className="min-w-0">
          <span className="block font-medium">{chosen.title}</span>
          <span className="block text-neutral-500">{chosen.detail}</span>
        </span>
        <button type="button" onClick={() => onChoose(null)} className="ml-auto text-blue-700 hover:underline">
          Change
        </button>
      </div>
    );
  }
  const words = plain(query).split(/\s+/).filter(Boolean);
  const found = articles.filter((a) => {
    const text = plain(`${a.title} ${a.detail}`);
    return words.every((w) => text.includes(w));
  });
  return (
    <div className="space-y-2">
      <input
        type="search"
        autoFocus
        aria-label="Search articles"
        placeholder="Search by title, writer or edition…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && found.length > 0 && onChoose(found[0])}
        className="w-full rounded border bg-white px-3 py-2"
      />
      <ul aria-label="Matching articles" className="divide-y rounded border">
        {found.slice(0, SHOWN).map((a) => (
          <li key={a.id}>
            <button type="button" onClick={() => onChoose(a)} className="block w-full px-3 py-2 text-left hover:bg-neutral-50">
              <span className="block font-medium">{a.title}</span>
              <span className="block text-neutral-500">{a.detail}</span>
            </button>
          </li>
        ))}
        {!found.length && <li className="px-3 py-4 text-center text-neutral-500">No articles match.</li>}
      </ul>
      <p role="status" className="text-xs text-neutral-500">
        {found.length > SHOWN ? `Showing ${SHOWN} of ${found.length}. Keep typing to narrow it down.` : `${found.length} article${found.length === 1 ? "" : "s"}`}
      </p>
    </div>
  );
}
