"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { findDuplicateGroups } from "@/lib/articles/names";
import { byArticles } from "@/lib/merge/plan";
import { MergeBar } from "./MergeBar";
import { MergeDialog } from "./MergeDialog";
import { NewWriterForm } from "./NewWriterForm";
import { Flash, btnSecondary, card, inputCls } from "./ui";

export type WriterRow = { id: string; name: string; slug: string; photoUrl: string | null; count: number };

/**
 * The writers table, with search and merging. Searching happens in the browser
 * (every writer is already here), so ticks survive from one search to the next.
 */
export function WritersList({ writers, initialQuery, initialTicked }: { writers: WriterRow[]; initialQuery: string; initialTicked: string[] }) {
  const router = useRouter();
  const [q, setQ] = useState(initialQuery);
  const [tickedIds, setTickedIds] = useState(initialTicked);
  const [merging, setMerging] = useState<string[] | null>(null); // the dialog is open for these
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const shown = writers.filter((w) => w.name.toLowerCase().includes(q.trim().toLowerCase()));
  const ticked = writers.filter((w) => tickedIds.includes(w.id)); // drops any that no longer exist
  // Names that only differ by class year, case or spacing, e.g. "Tillie Solomon ‘27" and "Tillie Solomon".
  const dupes = findDuplicateGroups(writers);
  const toggle = (id: string) => setTickedIds((t) => (t.includes(id) ? t.filter((x) => x !== id) : [...t, id]));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start gap-3">
        <input
          type="search"
          aria-label="Search writers"
          placeholder="Search writers…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className={`${inputCls} max-w-sm flex-1 basis-48`}
        />
        <NewWriterForm />
      </div>

      <Flash msg={msg} />

      {dupes.length > 0 && !q && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm">
          <h2 className="mb-2 font-medium text-amber-900">Possible duplicates</h2>
          <ul className="space-y-2">
            {dupes.map((g) => (
              <li key={g[0].id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {byArticles(g).map((w) => (
                  <span key={w.id}>
                    <Link href={`/admin/writers/${w.id}`} className="underline">
                      {w.name}
                    </Link>{" "}
                    <span className="text-amber-800">({w.count})</span>
                  </span>
                ))}
                <button type="button" className={btnSecondary} aria-label={`Merge these ${g.length}: ${g.map((w) => w.name).join(", ")}`} onClick={() => setMerging(g.map((w) => w.id))}>
                  Merge these {g.length}…
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <MergeBar
        plural="writers"
        hint="Is someone listed twice? Tick each copy, then merge them into one."
        ticked={ticked}
        onMerge={() => setMerging(ticked.map((w) => w.id))}
        onClear={() => setTickedIds([])}
      />

      <div className={`${card} overflow-x-auto`}>
        <table className="w-full min-w-[440px] text-sm">
          <thead className="border-b bg-neutral-50 text-left text-xs uppercase tracking-wide text-neutral-500">
            <tr>
              <th className="w-10 px-3 py-2">
                <span className="sr-only">Tick to merge</span>
              </th>
              <th className="px-3 py-2">Name</th>
              <th className="px-3 py-2">Slug</th>
              <th className="px-3 py-2">Articles</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {shown.map((w) => (
              <tr key={w.id} className={`border-b last:border-0 ${tickedIds.includes(w.id) ? "bg-neutral-100" : "hover:bg-neutral-50"}`}>
                <td>
                  <label className="block cursor-pointer px-3 py-3">
                    <input type="checkbox" className="block" aria-label={`Tick ${w.name} to merge`} checked={tickedIds.includes(w.id)} onChange={() => toggle(w.id)} />
                  </label>
                </td>
                <td className="px-3 py-2">
                  <Link href={`/admin/writers/${w.id}`} className="flex items-center gap-2 font-medium hover:underline">
                    {w.photoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={w.photoUrl} alt="" className="h-7 w-7 shrink-0 rounded-full object-cover" />
                    ) : (
                      <span className="h-7 w-7 shrink-0 rounded-full bg-neutral-200" />
                    )}
                    {w.name}
                  </Link>
                </td>
                <td className="px-3 py-2 text-neutral-500">{w.slug}</td>
                <td className="px-3 py-2">
                  <Link href={`/admin/articles?writer=${w.id}`} className="hover:underline">
                    {w.count}
                  </Link>
                </td>
                <td className="px-3 py-2 text-right whitespace-nowrap">
                  <a href={`/writer/${w.slug}`} target="_blank" className="text-neutral-500 hover:underline">
                    View page ↗
                  </a>
                </td>
              </tr>
            ))}
            {!shown.length && (
              <tr>
                <td colSpan={5} className="px-3 py-10 text-center text-neutral-500">
                  No writers found.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="text-sm text-neutral-500">
        {shown.length} writer{shown.length === 1 ? "" : "s"}
      </p>

      {merging && (
        <MergeDialog
          kind="writer"
          ids={merging}
          onClose={(stale) => {
            setMerging(null);
            if (stale) router.refresh();
          }}
          onMerged={(text) => {
            setMsg({ ok: true, text });
            setTickedIds([]);
            router.refresh();
            window.scrollTo({ top: 0 }); // the message is at the top
          }}
        />
      )}
    </div>
  );
}
