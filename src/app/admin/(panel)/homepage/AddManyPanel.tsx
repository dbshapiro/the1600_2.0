"use client";
import { useEffect, useState } from "react";
import { fillPopout, PopoutButtons } from "@/components/admin/Popout";
import { btnPrimary, btnSecondary } from "@/components/admin/ui";
import { planAdd } from "@/lib/homepage/add-many";
import { MAX_BLOCKS, type CardArticle } from "@/lib/homepage/types";
import { getMatchingArticles } from "./actions";

export type EditionOption = { id: string; label: string; count: number };
/** In tree order: each parent is followed by its subcategories. */
export type CategoryOption = { id: string; name: string; parentId: string | null };

const select = "w-full rounded border border-neutral-300 bg-white px-2 py-1.5";

const stories = (n: number) => `${n} ${n === 1 ? "story" : "stories"}`;

/**
 * Add many articles at once: a whole edition, a whole category, or a category
 * within one edition. Both "Add all articles from…" menu items open this box;
 * `startWith` decides which choice is already made.
 */
export function AddManyPanel({
  startWith,
  editions,
  categories,
  blockCount,
  onPage,
  onAdd,
  onClose,
}: {
  startWith: "edition" | "category";
  editions: EditionOption[];
  categories: CategoryOption[];
  blockCount: number;
  onPage: Set<string>;
  onAdd: (cards: CardArticle[], replace: boolean) => void;
  onClose: () => void;
}) {
  // "" means all of them.
  const [editionId, setEditionId] = useState(() =>
    startWith === "edition" ? ((editions.find((e) => e.count > 0) ?? editions[0])?.id ?? "") : "",
  );
  const [categoryId, setCategoryId] = useState(() => (startWith === "category" ? (categories[0]?.id ?? "") : ""));
  // Until someone chooses, replace only an empty page. Blocks can be added while this box is open.
  const [chosen, setReplace] = useState<boolean | null>(null);
  const replace = chosen ?? blockCount === 0;
  const [skipExisting, setSkipExisting] = useState(true);

  // The latest answer from the server, and the choices it was for. If those
  // aren't the choices showing now, it's out of date and a new one is coming.
  const choices = `${editionId}|${categoryId}`;
  const [answer, setAnswer] = useState<{
    choices: string;
    result: Awaited<ReturnType<typeof getMatchingArticles>>;
  } | null>(null);
  const result = answer?.choices === choices ? answer.result : null;

  // Wait for a short pause first, so holding an arrow key to run through a
  // list doesn't ask the server about every line.
  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(async () => {
      const r = await getMatchingArticles({ editionId: editionId || null, categoryId: categoryId || null }).catch(
        () => ({ ok: false as const, error: "Couldn’t check the articles. Close this box and try again." }),
      );
      if (!cancelled) setAnswer({ choices: `${editionId}|${categoryId}`, result: r });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [editionId, categoryId]);

  const edition = editions.find((e) => e.id === editionId);
  const category = categories.find((c) => c.id === categoryId);
  const subcategories = category ? categories.filter((c) => c.parentId === category.id) : [];
  const where =
    [category && `in ${category.name}`, edition && `from ${edition.label}`].filter(Boolean).join(" ") || "on the site";

  const plan = result?.ok ? planAdd(result.cards, { blockCount, onPage }, { replace, skipExisting }) : null;
  const total = result?.ok ? result.total : 0;
  // Past the limit the server sends only the total, not the articles.
  const tooMany = total > MAX_BLOCKS || !!plan?.tooMany;
  const canAdd = !!plan && !tooMany && plan.toAdd.length > 0;

  function summary() {
    if (total === 0) return `There are no published articles ${where} yet.`;
    const found = `${total} published ${total === 1 ? "article" : "articles"} ${where}.`;
    if (!plan?.skipped) return found;
    if (plan.toAdd.length === 0) return `${found} Every one is already on the page.`;
    return `${found} ${plan.skipped} already on the page will be skipped.`;
  }

  return (
    <div className={`${fillPopout} space-y-3`}>
      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="mb-1 block font-medium">Edition</span>
          <select
            data-focus={startWith === "edition" || undefined}
            value={editionId}
            onChange={(e) => setEditionId(e.target.value)}
            className={select}
          >
            <option value="">All editions</option>
            {editions.map((e) => (
              <option key={e.id} value={e.id}>
                {e.label} ({e.count} published)
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block font-medium">Category</span>
          <select
            data-focus={startWith === "category" || undefined}
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            className={select}
          >
            <option value="">All categories</option>
            {categories.map((c) => (
              // Browsers drop ordinary spaces at the start of an option, so indent with "no-break" ones.
              <option key={c.id} value={c.id}>
                {c.parentId ? "\u00a0\u00a0\u00a0\u00a0" : ""}
                {c.name}
              </option>
            ))}
          </select>
          {subcategories.length > 0 && (
            <span className="mt-1 block text-xs text-neutral-500">
              Includes its subcategories: {subcategories.map((c) => c.name).join(", ")}.
            </span>
          )}
        </label>
      </div>

      {/* role="status": screen readers read the new count out when it changes. */}
      <p role="status" className={result && !result.ok ? "text-red-600" : "text-neutral-700"}>
        {!result ? "Counting articles…" : result.ok ? summary() : result.error}
      </p>

      <fieldset className="space-y-1">
        <label className="flex items-center gap-2">
          <input type="radio" name="add-many-mode" checked={!replace} onChange={() => setReplace(false)} />
          Append below the current layout
        </label>
        {!replace && (
          <label className="ml-6 flex items-center gap-2 text-neutral-600">
            <input type="checkbox" checked={skipExisting} onChange={(e) => setSkipExisting(e.target.checked)} />
            Skip stories already on the page
          </label>
        )}
        <label className="flex items-center gap-2">
          <input type="radio" name="add-many-mode" checked={replace} onChange={() => setReplace(true)} />
          Replace the whole layout
        </label>
        {replace && blockCount > 0 && (
          <p className="ml-6 text-xs text-amber-700">
            Removes everything currently on the canvas. To undo it before saving, use File → Discard changes.
          </p>
        )}
      </fieldset>
      {tooMany ? (
        <p className="text-amber-700">
          That’s too many: the homepage can hold {MAX_BLOCKS} items
          {!replace && blockCount > 0 && ` and already has ${blockCount}`}. Pick one edition or a smaller category.
        </p>
      ) : (
        <p className="text-xs text-neutral-500">
          Newest first, arranged automatically: the first story with a photo leads (8 columns), the next two stack
          beside it, and the rest fill a 3-across grid. Rearrange freely afterwards.
        </p>
      )}
      <PopoutButtons>
        <button type="button" onClick={onClose} className={btnSecondary}>
          Cancel
        </button>
        <button type="button" onClick={() => plan && onAdd(plan.toAdd, replace)} disabled={!canAdd} className={btnPrimary}>
          {canAdd ? `Add ${stories(plan.toAdd.length)}` : "Add stories"}
        </button>
      </PopoutButtons>
    </div>
  );
}
