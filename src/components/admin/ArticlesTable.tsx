"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { bulkArticlesAction, type BulkInput } from "@/app/admin/(panel)/articles/actions";
import { ConfirmButton } from "./ConfirmButton";
import { Flash, StatusPill, card } from "./ui";

export type ArticleRow = {
  id: string;
  title: string;
  slug: string;
  status: "DRAFT" | "PUBLISHED";
  updatedAt: string;
  edition: string | null;
  writers: string[];
  categories: string[];
  /** Unresolved review flags from the import. */
  openFlags: number;
};

type Opt = { id: string; label: string };
type Mode = "addCategory" | "removeCategory" | "setEdition" | null;

export function ArticlesTable({ rows, editions, categories }: { rows: ArticleRow[]; editions: Opt[]; categories: Opt[] }) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [mode, setMode] = useState<Mode>(null);
  const [target, setTarget] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  // useTransition gives us an `isPending` flag while the server action runs.
  const [pending, start] = useTransition();

  const ids = [...selected].filter((id) => rows.some((r) => r.id === id));
  const allChecked = rows.length > 0 && ids.length === rows.length;

  function toggle(id: string) {
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  function run(input: BulkInput) {
    start(async () => {
      const r = await bulkArticlesAction(input);
      setMsg({ ok: r.ok, text: r.ok ? (r.message ?? "Done") : r.message });
      if (r.ok) {
        if (input.op === "delete") setSelected(new Set());
        setMode(null);
        setTarget("");
        router.refresh(); // re-run the server component to show fresh data
      }
    });
  }

  function applyMode() {
    if (!mode) return;
    if (mode === "setEdition") run({ op: "setEdition", ids, editionId: target === "none" ? null : target });
    else if (target) run({ op: mode, ids, categoryId: target });
  }

  return (
    <div className="space-y-3">
      <Flash msg={msg} />
      {ids.length > 0 && (
        <div className={`${card} sticky top-2 z-10 flex flex-wrap items-center gap-2 p-3 text-sm shadow-sm`}>
          <span className="font-medium">{ids.length} selected</span>
          <span className="mx-1 h-5 w-px bg-neutral-200" />
          <button disabled={pending} onClick={() => run({ op: "publish", ids })} className="rounded border px-2 py-1 hover:bg-neutral-50">
            Publish
          </button>
          <button disabled={pending} onClick={() => run({ op: "unpublish", ids })} className="rounded border px-2 py-1 hover:bg-neutral-50">
            Unpublish
          </button>
          <button onClick={() => { setMode("addCategory"); setTarget(""); }} className="rounded border px-2 py-1 hover:bg-neutral-50">
            Add category…
          </button>
          <button onClick={() => { setMode("removeCategory"); setTarget(""); }} className="rounded border px-2 py-1 hover:bg-neutral-50">
            Remove category…
          </button>
          <button onClick={() => { setMode("setEdition"); setTarget(""); }} className="rounded border px-2 py-1 hover:bg-neutral-50">
            Set edition…
          </button>
          <Link href={`/admin/export?articles=${ids.join(",")}`} className="rounded border px-2 py-1 hover:bg-neutral-50">
            Export…
          </Link>
          <ConfirmButton
            pending={pending}
            question={`Delete ${ids.length} article${ids.length === 1 ? "" : "s"}? This can't be undone.`}
            onConfirm={() => run({ op: "delete", ids })}
            className="rounded border border-red-200 px-2 py-1 text-red-600 hover:bg-red-50"
          >
            Delete
          </ConfirmButton>
          <button onClick={() => setSelected(new Set())} className="ml-auto text-neutral-500 hover:underline">
            Clear selection
          </button>
          {mode && (
            <div className="flex w-full flex-wrap items-center gap-2 border-t pt-2">
              <span>{mode === "addCategory" ? "Add category" : mode === "removeCategory" ? "Remove category" : "Set edition to"}</span>
              <select value={target} onChange={(e) => setTarget(e.target.value)} className="rounded border px-2 py-1">
                <option value="">Choose…</option>
                {mode === "setEdition" && <option value="none">(No edition)</option>}
                {(mode === "setEdition" ? editions : categories).map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
              <button disabled={!target || pending} onClick={applyMode} className="rounded bg-neutral-900 px-3 py-1 text-white disabled:opacity-50">
                {pending ? "Applying…" : "Apply"}
              </button>
              <button onClick={() => setMode(null)} className="text-neutral-500 hover:underline">
                Cancel
              </button>
            </div>
          )}
        </div>
      )}

      <div className={`${card} overflow-x-auto`}>
        <table className="w-full min-w-[760px] text-sm">
          <thead className="border-b bg-neutral-50 text-left text-xs uppercase tracking-wide text-neutral-500">
            <tr>
              <th className="w-10 px-3 py-2">
                <input
                  type="checkbox"
                  aria-label="Select all on this page"
                  checked={allChecked}
                  onChange={() => setSelected(allChecked ? new Set() : new Set(rows.map((r) => r.id)))}
                />
              </th>
              <th className="px-3 py-2">Title</th>
              <th className="px-3 py-2">Writers</th>
              <th className="px-3 py-2">Categories</th>
              <th className="px-3 py-2">Edition</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2">Updated</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className={`border-b last:border-0 ${selected.has(r.id) ? "bg-neutral-50" : "hover:bg-neutral-50"}`}>
                <td className="px-3 py-2">
                  <input type="checkbox" aria-label={`Select ${r.title}`} checked={selected.has(r.id)} onChange={() => toggle(r.id)} />
                </td>
                <td className="max-w-xs px-3 py-2">
                  <Link href={`/admin/articles/${r.id}`} className="font-medium hover:underline">
                    {r.title}
                  </Link>
                  {r.openFlags > 0 && (
                    <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-900" title="Unresolved review flags">
                      ⚑ {r.openFlags}
                    </span>
                  )}
                </td>
                <td className="px-3 py-2 text-neutral-600">{r.writers.join(", ") || "—"}</td>
                <td className="px-3 py-2 text-neutral-600">
                  {r.categories.map((c, i) => (
                    <span key={c} className={i === 0 ? "font-medium text-neutral-800" : ""}>
                      {i > 0 && ", "}
                      {c}
                    </span>
                  ))}
                  {!r.categories.length && "—"}
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-neutral-600">{r.edition ?? "—"}</td>
                <td className="px-3 py-2">
                  <StatusPill status={r.status} />
                </td>
                {/* the server and browser may format dates differently; suppress that harmless mismatch */}
                <td suppressHydrationWarning className="whitespace-nowrap px-3 py-2 text-neutral-500">
                  {new Date(r.updatedAt).toLocaleDateString()}
                </td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={7} className="px-3 py-10 text-center text-neutral-500">
                  No articles match.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
