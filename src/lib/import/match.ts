/**
 * Matching parsed text against existing records: writer names, categories,
 * editions; plus small text helpers shared by both parsers (bylines, captions).
 * Pure functions with no server imports, so the review screen (a client
 * component) can use them too, e.g. to show "existing" vs "new" writer badges.
 */
import { parseEdition } from "@/lib/editions";

/** Class years as printed: ‘27  '27  ’27  `27 (with or without a space). */
const CLASS_YEAR = /\s*[‘’'`]\s?\d{2}\b/g;

export function stripAccents(s: string) {
  return s.normalize("NFKD").replace(/[̀-ͯ]/g, "");
}

/**
 * Split a printed byline into individual writers.
 * "Katie Liang ‘27 and Leslie Rosoff ‘27"  → ["Katie Liang ‘27", "Leslie Rosoff ‘27"]
 * "A ‘27, B ‘28 & C ‘26"                   → three names
 * "Jason LaBau, MA History Teacher"        → one name (the comma introduces a title)
 */
export function splitWriters(byline: string): string[] {
  const cleaned = byline
    .replace(/\s+/g, " ")
    .replace(/^\s*(by|written by)\s+/i, "")
    .trim();
  if (!cleaned) return [];
  const parts = cleaned.split(/\s+(?:and|&)\s+|\s*;\s*|\s*\n\s*/i);
  const out: string[] = [];
  for (const part of parts) {
    // Commas separate names only when what precedes the comma ends in a class
    // year ("A ‘27, B ‘28"); otherwise the comma introduces a title.
    const pieces = part.split(/(?<=(?:[‘’'`]\s?|\s["“”*´.]?)\d{2})\s*,\s*/);
    for (const p of pieces) {
      // "A, B" with no years and no title words: two short names
      const sub = p.split(/\s*,\s*/);
      if (sub.length > 1 && sub.every((s) => looksLikeName(s)) && !sub.some((s) => TITLE_WORDS.test(s))) {
        out.push(...sub);
      } else out.push(p);
    }
  }
  return out.map((s) => s.trim().replace(/^(and|&)\s+/i, "")).filter(Boolean);
}

const TITLE_WORDS = /\b(teacher|editor|staff|faculty|director|head|chair|dean|counselor|coach|contributor|writer|reporter|photographer|ma|marin academy|class of)\b/i;

function looksLikeName(s: string) {
  const words = s.trim().split(/\s+/);
  return words.length >= 2 && words.length <= 4 && words.every((w) => /^[A-ZÀ-ɏ][\w’'.-]*$/u.test(w));
}

/**
 * Turn a printed writer into the name stored on the Writer row, plus any title.
 * "Katie Liang ‘27"                  → { name: "Katie Liang", title: "" }
 * "Jason LaBau, MA History Teacher"  → { name: "Jason LaBau", title: "MA History Teacher" }
 */
export function cleanWriterName(raw: string): { name: string; title: string } {
  let s = raw.replace(/\s+/g, " ").trim().replace(/^(by|written by)\s+/i, "");
  s = s.replace(/\s*\(?class of \d{2,4}\)?/i, "");
  s = s.replace(CLASS_YEAR, "");
  // OCR often misreads or drops the apostrophe: "Amara David 29", "Eli Portnoy "27".
  s = s.replace(/\s+["“”*´.]?\s?\d{2}(?=\s*(,|$))/g, "");
  let title = "";
  const comma = s.indexOf(",");
  if (comma > 0) {
    title = s.slice(comma + 1).trim();
    s = s.slice(0, comma);
  }
  return { name: s.replace(/\s+/g, " ").trim(), title };
}

/** Lowercased, accent-free, class-year-free key used to compare writer names. */
export function normalizeWriterName(raw: string): string {
  return stripAccents(cleanWriterName(raw).name)
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

export type WriterLike = { id: string; name: string };
export type WriterMatch = {
  raw: string;
  /** Name to store if a new writer is created (class year / title removed). */
  name: string;
  title: string;
  writer: WriterLike | null;
  how: "exact" | "fuzzy" | null;
};

/** Match one printed name: exact normalized match first, else Levenshtein ≤ 2. */
export function matchWriter(raw: string, writers: WriterLike[]): WriterMatch {
  const { name, title } = cleanWriterName(raw);
  const key = normalizeWriterName(raw);
  const base = { raw, name, title };
  if (!key) return { ...base, writer: null, how: null };
  const exact = writers.find((w) => normalizeWriterName(w.name) === key);
  if (exact) return { ...base, writer: exact, how: "exact" };
  let best: WriterLike | null = null;
  let bestD = Infinity;
  for (const w of writers) {
    const d = levenshtein(key, normalizeWriterName(w.name));
    if (d < bestD) {
      bestD = d;
      best = w;
    }
  }
  // Short names ("Al Li") would fuzzy-match too eagerly; require some length.
  if (best && bestD <= 2 && key.length >= 6) return { ...base, writer: best, how: "fuzzy" };
  return { ...base, writer: null, how: null };
}

export function matchWriters(raws: string[], writers: WriterLike[]): WriterMatch[] {
  return raws.map((r) => matchWriter(r, writers));
}

export type CategoryLike = { id: string; name: string; slug?: string };

function normCat(s: string) {
  return stripAccents(s)
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/s$/, ""); // "Opinions" ≈ "Opinion"
}

/** Map suggested category names to existing category ids (exact-ish, then fuzzy ≤ 2). */
export function matchCategories(suggested: string[], categories: CategoryLike[]): { ids: string[]; unmatched: string[] } {
  const ids: string[] = [];
  const unmatched: string[] = [];
  for (const s of suggested) {
    const key = normCat(s);
    if (!key) continue;
    let hit = categories.find((c) => normCat(c.name) === key || (c.slug && normCat(c.slug.replace(/-/g, " ")) === key));
    if (!hit && key.length >= 5) {
      hit = categories.find((c) => levenshtein(normCat(c.name), key) <= 2);
    }
    if (hit) {
      if (!ids.includes(hit.id)) ids.push(hit.id);
    } else if (!unmatched.some((u) => normCat(u) === key)) unmatched.push(s.trim());
  }
  return { ids, unmatched };
}

export type EditionLike = { id: string; season: string; year: number; label?: string };

/** Find the existing edition named in text like "2025 Winter Edition". */
export function matchEdition(text: string, editions: EditionLike[]) {
  const parsed = parseEdition(text);
  if (!parsed) return { parsed: null, edition: null };
  const edition = editions.find((e) => e.season === parsed.season && e.year === parsed.year) ?? null;
  return { parsed, edition };
}

/**
 * Split a photo caption from its trailing credit:
 * "Left to right: … in the front row of Trump’s inauguration, The Intercept"
 *   → caption "Left to right: … inauguration", attribution "The Intercept"
 * Only splits when the tail after the last comma is short (≤ 6 words) and isn't
 * a sentence on its own.
 */
export function splitCaption(text: string): { caption: string; attribution: string } {
  const t = text.replace(/\s+/g, " ").trim();
  const m = t.match(/^(.*\S)\s*,\s*([^,]+?)\s*$/);
  if (!m) return { caption: t, attribution: "" };
  const tail = m[2].trim();
  const words = tail.split(/\s+/);
  const looksLikeCredit =
    words.length <= 6 &&
    !/[.!?]$/.test(tail.replace(/\b[A-Z]\.$/, "")) &&
    /^[A-Z0-9@“"]/.test(tail) &&
    !/^(and|or|but|which|who|while|as)\b/i.test(tail);
  if (!looksLikeCredit) return { caption: t, attribution: "" };
  return { caption: m[1].trim(), attribution: tail };
}

/** Does this short line read like a byline? */
export function looksLikeByline(text: string): boolean {
  const t = text.replace(/\s+/g, " ").trim();
  if (!t || t.length > 90 || /^[“"]/.test(t)) return false;
  if (/[‘’'`]\s?\d{2}\b/.test(t)) return true;
  if (/^by\s+[A-Z]/i.test(t) && t.split(" ").length <= 10) return true;
  // "Jason LaBau, MA History Teacher" / "Jane Doe, Editor-in-Chief": a name, a comma, a title
  const NAME = String.raw`(?:[A-Z][\p{L}’'.-]+\s+){1,3}[A-Z][\p{L}’'.-]+`;
  if (new RegExp(`^${NAME},\\s*(MA|Marin Academy)\\b`, "u").test(t)) return true;
  if (new RegExp(`^${NAME},\\s*.*\\b(Teacher|Editor|Faculty|Staff|Contributor|Class of)`, "u").test(t) && t.split(" ").length <= 10) return true;
  return false;
}
