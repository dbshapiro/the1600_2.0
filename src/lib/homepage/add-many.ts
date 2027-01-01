import { MAX_BLOCKS, type CardArticle } from "./types";

/**
 * Work out what "add all articles from…" will do with the articles it found:
 * which ones go on the page, how many are skipped because they're already
 * there, and whether the page would then hold more than can be saved.
 */
export function planAdd(
  found: readonly CardArticle[],
  page: { blockCount: number; onPage: ReadonlySet<string> },
  { replace, skipExisting }: { replace: boolean; skipExisting: boolean },
) {
  // Replacing empties the page first, so nothing counts as already there.
  const toAdd = replace || !skipExisting ? [...found] : found.filter((c) => !page.onPage.has(c.id));
  const blocksAfter = (replace ? 0 : page.blockCount) + toAdd.length;
  return { toAdd, skipped: found.length - toAdd.length, tooMany: blocksAfter > MAX_BLOCKS };
}
