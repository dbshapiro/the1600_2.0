/**
 * The rules for merging writers and merging categories, with no database code.
 * The confirmation dialog uses them to say what will happen and the server
 * uses them to do it, so the two can't disagree.
 */
import { z } from "zod";

/** Plenty for real use, and it keeps one click from merging a whole site away. */
export const MAX_MERGE = 20;

/** What the browser sends: everything ticked, and which of them to keep. */
export const mergeSchema = z
  .object({
    ids: z
      .array(z.string().min(1).max(64))
      .max(MAX_MERGE, `Merge at most ${MAX_MERGE} at a time.`)
      .refine((ids) => new Set(ids).size === ids.length, "The same one was chosen twice.")
      .refine((ids) => ids.length >= 2, "Choose at least two to merge."),
    keepId: z.string().min(1).max(64),
  })
  .refine((m) => m.ids.includes(m.keepId), "Choose which one to keep.");

export type MergeInput = z.infer<typeof mergeSchema>;

/**
 * One article's writer or category ids, in order, after a merge. The kept one
 * takes the earliest place any merged one had, and appears only once:
 * merging b and c into a:  [x, b, a, y, c]  →  [x, a, y]
 */
export function mergeOrder(ids: string[], merged: ReadonlySet<string>, keepId: string): string[] {
  return [...new Set(ids.map((id) => (merged.has(id) ? keepId : id)))];
}

/** One article's link to one writer or category. */
export type Link = { articleId: string; id: string; position: number };

/** New links for these articles, with positions renumbered 0, 1, 2… */
export function mergeLinks(links: Link[], merged: ReadonlySet<string>, keepId: string): Link[] {
  const byArticle = new Map<string, Link[]>();
  for (const l of links) byArticle.set(l.articleId, [...(byArticle.get(l.articleId) ?? []), l]);
  return [...byArticle].flatMap(([articleId, ls]) => {
    const inOrder = ls.sort((a, b) => a.position - b.position).map((l) => l.id);
    return mergeOrder(inOrder, merged, keepId).map((id, position) => ({ articleId, id, position }));
  });
}

export type MergeCounts = {
  /** Different articles across everything chosen; one linked to several counts once. */
  total: number;
  /** Of those, how many are linked to more than one of the chosen. */
  shared: number;
  /** For each choice of which to keep: how many different articles would change. */
  changed: Record<string, number>;
};

export function countArticles(links: { articleId: string; id: string }[], ids: string[]): MergeCounts {
  const byArticle = new Map<string, Set<string>>();
  for (const l of links) byArticle.set(l.articleId, (byArticle.get(l.articleId) ?? new Set()).add(l.id));
  const sets = [...byArticle.values()];
  return {
    total: sets.length,
    shared: sets.filter((s) => s.size > 1).length,
    // An article changes unless the kept one is the only one it has.
    changed: Object.fromEntries(ids.map((id) => [id, sets.filter((s) => s.size > 1 || !s.has(id)).length])),
  };
}

/** Most articles first, so the first is the best one to keep. Ties go by name. */
export function byArticles<T extends { id: string; name: string; count: number }>(items: T[]): T[] {
  return [...items].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

/**
 * Text the kept one should end up with, and what would be lost. The kept
 * one's own text always wins; otherwise the merged one with most articles
 * gives its text. Repeating the same words isn't a loss.
 */
function carryText<T extends { id: string; name: string; count: number }>(items: T[], keepId: string, text: (t: T) => string) {
  const keep = items.find((i) => i.id === keepId)!;
  const others = byArticles(items.filter((i) => i.id !== keepId && text(i).trim()));
  const from = text(keep).trim() ? null : (others[0] ?? null);
  const final = text(from ?? keep);
  return { from, final, lost: others.filter((o) => text(o).trim() !== final.trim()) };
}

// ---------- Writers ----------

export type MergeWriter = { id: string; name: string; slug: string; bio: string; photoId: string | null; photoUrl: string | null; count: number };

export function planWriters(writers: MergeWriter[], keepId: string) {
  return {
    bio: carryText(writers, keepId, (w) => w.bio),
    photo: carryText(writers, keepId, (w) => w.photoId ?? ""),
  };
}

// ---------- Categories (the paper's sections) ----------

export type TreeCategory = { id: string; name: string; parentId: string | null; sortOrder: number };
export type MergeCategory = TreeCategory & {
  slug: string;
  description: string;
  type: "STANDARD" | "GAMES";
  showInNav: boolean;
  count: number;
};

/**
 * Games and standard categories don't mix. The type decides an article's web
 * address (/game/… or /article/…) and whether its game shows in lists, so
 * merging them would quietly change every moved article.
 */
export function mixesTypes(chosen: { type: string }[]) {
  return new Set(chosen.map((c) => c.type)).size > 1;
}

export const MIXED_TYPES =
  "A Games category can't be merged with a standard one, because articles in Games look different and have different web addresses. If you really want this, use Edit to give them the same type first.";

/**
 * Where categories go after a merge. The menu has two levels, so:
 * - subcategories of a removed category go under the kept one, or to the end
 *   of the top level if the kept one is itself a subcategory;
 * - if the kept one's own parent is being removed, it takes its parent's place
 *   at the top level (and its former siblings go under it).
 * Returns every remaining category's parent and place, plus the ones that moved.
 */
export function planTree(all: TreeCategory[], merged: ReadonlySet<string>, keepId: string) {
  const sorted = [...all].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  const keep = sorted.find((c) => c.id === keepId)!;
  const gone = (id: string | null) => id !== null && id !== keepId && merged.has(id);
  const promoted = gone(keep.parentId);
  const keepIsTop = promoted || !keep.parentId;

  const moving = sorted.filter((c) => gone(c.parentId) && !gone(c.id) && c.id !== keepId);
  const top = sorted.filter((c) => !c.parentId).flatMap((c) => (promoted && c.id === keep.parentId ? [keep] : gone(c.id) ? [] : [c]));
  if (!keepIsTop) top.push(...moving);

  const tree = top.flatMap((t, sortOrder) => {
    const kids = sorted.filter((c) => c.parentId === t.id && !gone(c.id));
    if (keepIsTop && t.id === keepId) kids.push(...moving);
    return [
      { id: t.id, parentId: null as string | null, sortOrder },
      ...kids.map((k, i) => ({ id: k.id, parentId: t.id as string | null, sortOrder: i })),
    ];
  });
  return { tree, moving, promoted, keepIsTop };
}

export function planCategories(chosen: MergeCategory[], all: TreeCategory[], keepId: string) {
  return {
    ...planTree(all, new Set(chosen.map((c) => c.id)), keepId),
    description: carryText(chosen, keepId, (c) => c.description),
  };
}
