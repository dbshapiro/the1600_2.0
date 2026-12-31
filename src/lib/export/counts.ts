/** { article: 2, edition: 1 } → "2 articles, 1 edition" (safe to use in the browser) */
export function describeCounts(counts: Record<string, number>): string {
  return Object.entries(counts).map(([kind, n]) => `${n} ${kind}${n === 1 ? "" : "s"}`).join(", ") || "nothing";
}
