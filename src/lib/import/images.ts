/**
 * Pick each article's photo from the images extracted from its PDF.
 * Pure, so it can be unit-tested.
 *
 * 1. If the layout heuristic placed a photo under an article with (nearly) the
 *    same title, trust that — it knows where things sit on the page.
 * 2. Otherwise, if the article's first page has exactly one photo nobody else
 *    claimed, use it.
 * 3. Otherwise leave it empty with a warning so the manager picks one.
 */
import type { ExtractedImage, ParsedArticle } from "./types";
import { levenshtein } from "./match";

const key = (t: string) =>
  t
    .toLowerCase()
    .replace(/\((cont(inued)?\.?)\)/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export function titlesMatch(a: string, b: string) {
  const x = key(a);
  const y = key(b);
  if (!x || !y) return false;
  if (x === y) return true;
  if (x.length >= 8 && y.length >= 8 && (x.includes(y) || y.includes(x))) return true;
  return levenshtein(x, y) <= Math.max(2, Math.floor(Math.min(x.length, y.length) * 0.15));
}

/**
 * The AI sometimes glues the subtitle onto the headline ("Scaling Up MA’s
 * Rounding Policy"). The layout pass knows which line was which (font sizes),
 * so split them back apart when the text lines up exactly.
 */
export function splitGluedSubtitles<T extends ParsedArticle>(articles: T[], layout: { title: string; subtitle: string }[]): T[] {
  for (const a of articles) {
    if (a.subtitle) continue;
    const hit = layout.find((h) => h.subtitle && key(`${h.title} ${h.subtitle}`) === key(a.title));
    if (hit) {
      a.title = hit.title;
      a.subtitle = hit.subtitle;
    }
  }
  return articles;
}

export function assignImages<T extends ParsedArticle & { hasImage?: boolean }>(
  articles: T[],
  images: ExtractedImage[],
  layoutHints: { title: string; imageId: string | null; caption?: string }[] = [],
): T[] {
  const claimed = new Set<string>();
  // pass 1: layout hints
  for (const a of articles) {
    if (a.imageId) {
      claimed.add(a.imageId);
      continue;
    }
    const hint = layoutHints.find((h) => h.imageId && !claimed.has(h.imageId) && titlesMatch(h.title, a.title));
    if (hint?.imageId) {
      a.imageId = hint.imageId;
      claimed.add(hint.imageId);
    }
  }
  // pass 2: the only unclaimed photo on the article's first page
  for (const a of articles) {
    if (a.imageId || a.hasImage === false) continue;
    const page = a.pages[0];
    if (!page) continue;
    const onPage = images.filter((im) => im.page === page && !claimed.has(im.id));
    const allOnPage = images.filter((im) => im.page === page);
    if (onPage.length === 1 && allOnPage.length === 1) {
      a.imageId = onPage[0].id;
      claimed.add(onPage[0].id);
    } else if (onPage.length > 0 && (a.hasImage || a.imageCaption)) {
      a.warnings = [...a.warnings, "Several photos are on this page — pick the right one."];
    }
  }
  return articles;
}
