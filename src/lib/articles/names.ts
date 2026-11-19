/**
 * Pure helpers for matching writer names. Printed bylines often carry a class
 * year ("Tillie Solomon ‘27"), so imports can create near-duplicates of an
 * existing writer. `writerNameKey` gives a comparison key that ignores that.
 */

/** Strip a trailing class year like ‘27, '27, ’27, "27" or (2027). */
export function stripClassYear(name: string): string {
  return name
    .replace(/\s*\(?\s*(?:[‘’'`]\s?\d{2}|(?:19|20)\d{2})\s*\)?\s*$/u, "")
    .trim();
}

/** Case/spacing/accent-insensitive key used to spot duplicate writers. */
export function writerNameKey(name: string): string {
  return stripClassYear(name)
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Group items whose names share a writerNameKey; returns only groups of 2+. */
export function findDuplicateGroups<T extends { name: string }>(items: T[]): T[][] {
  const groups = new Map<string, T[]>();
  for (const it of items) {
    const k = writerNameKey(it.name);
    if (!k) continue;
    groups.set(k, [...(groups.get(k) ?? []), it]);
  }
  return [...groups.values()].filter((g) => g.length > 1);
}
