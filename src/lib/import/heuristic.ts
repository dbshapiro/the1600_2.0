/**
 * Layout heuristics: split a newspaper PDF into articles without AI.
 *
 * Input is MuPDF's text lines with font sizes and positions (see pdf.ts).
 * The PDF's own text order is scrambled across columns, so instead we:
 *  1. find the body font size (the most common size, weighted by characters);
 *  2. classify the bigger "display" text: masthead, running headers,
 *     headlines, subtitles, bylines, pull quotes;
 *  3. cut body text into "runs" (a stretch of lines in one column);
 *  4. give each run to an article: the headline above it in the same column,
 *     else the article continuing from the column to its left;
 *  5. attach photos + captions, citations ("Sources:"), and rebuild paragraphs.
 *
 * It's tuned on Canva-style layouts but has no hard-coded titles. Every item is
 * flagged for review because column-flow guesses can be wrong.
 */
import { emptyParsedArticle, type ParsedArticle } from "./types";
import type { Box, PageLayout, TextLine } from "./pdf";
import { looksLikeByline, splitCaption, splitWriters } from "./match";

export const HEURISTIC_WARNING = "Parsed without AI — check that paragraphs are complete and in order.";

type Kind = "masthead" | "header" | "headline" | "subtitle" | "byline" | "pullquote" | "display";

type Group = Box & { page: number; size: number; text: string; lines: TextLine[]; kind: Kind };

type Run = Box & {
  page: number;
  lines: TextLine[];
  size: number;
  kind: "body" | "caption" | "citation";
  article?: Article;
};

type Article = {
  page: number;
  title: Group;
  subtitle?: Group;
  bylines: Group[];
  runs: Run[];
  images: { page: number; imageIndex: number; caption?: Run }[];
  extraPages: Set<number>;
};

export type HeuristicResult = {
  articles: (ParsedArticle & { imageIndex: number | null })[];
  editionText: string;
};

// ---------- geometry helpers ----------
const width = (b: Box) => b.x1 - b.x0;
const overlapX = (a: Box, b: Box) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0));
const overlapY = (a: Box, b: Box) => Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
const union = (boxes: Box[]): Box => ({
  x0: Math.min(...boxes.map((b) => b.x0)),
  y0: Math.min(...boxes.map((b) => b.y0)),
  x1: Math.max(...boxes.map((b) => b.x1)),
  y1: Math.max(...boxes.map((b) => b.y1)),
});
/** Do two boxes share most of the narrower one's width? */
const sameColumn = (a: Box, b: Box, ratio = 0.5) => overlapX(a, b) >= ratio * Math.min(width(a), width(b));

const norm = (s: string) => s.replace(/\s+/g, " ").trim();
const SOURCES_RE = /^(sources|works cited|citations|references|bibliography)\b\s*:?/i;
const JUMP_RE = /^(read|continue[sd]?|see)\b.{0,60}\bpage\s+\d+\.?$/i;

/** Most common font size, weighted by number of characters. */
export function bodyFontSize(pages: PageLayout[]): number {
  const counts = new Map<number, number>();
  for (const p of pages)
    for (const l of p.lines) {
      const k = Math.round(l.size * 2) / 2;
      counts.set(k, (counts.get(k) ?? 0) + l.text.length);
    }
  let best = 10;
  let n = -1;
  for (const [k, c] of counts) if (c > n) [best, n] = [k, c];
  return best;
}

export function parseLayout(pages: PageLayout[]): HeuristicResult {
  const body = bodyFontSize(pages);
  const displayMin = Math.max(body * 1.15, body + 1.5);
  const headlineMin = Math.max(body * 1.6, 14);

  // ---------- 1. masthead + running headers ----------
  const mastheadTexts = new Set<string>();
  const mastheadBoxes: (Box & { page: number; size: number })[] = [];
  for (const p of pages)
    for (const l of p.lines)
      if (l.size >= 60) {
        mastheadTexts.add(norm(l.text).toLowerCase());
        mastheadBoxes.push({ ...l, page: p.page });
      }
  // Lines near the top of the page that repeat on several pages ("2025 Winter Edition").
  const topCounts = new Map<string, number>();
  for (const p of pages) {
    const seen = new Set<string>();
    for (const l of p.lines)
      if (l.y0 < p.height * 0.08) seen.add(norm(l.text).toLowerCase());
    for (const t of seen) topCounts.set(t, (topCounts.get(t) ?? 0) + 1);
  }
  let editionText = "";
  const isHeaderLine = (p: PageLayout, l: TextLine) => {
    const t = norm(l.text).toLowerCase();
    if (mastheadTexts.has(t)) return true;
    if (l.y0 < p.height * 0.08 && (topCounts.get(t) ?? 0) >= 2 && pages.length >= 2) return true;
    if (l.y0 < p.height * 0.1 && /\b(fall|autumn|winter|spring|summer)\b/i.test(t) && /\b(19|20)\d{2}\b|[‘'’]\d{2}\b/.test(t) && t.length < 40) return true;
    // tagline directly under the masthead, centred under it
    return mastheadBoxes.some(
      (m) => m.page === p.page && l.y0 >= m.y0 && l.y0 < m.y1 + 10 && overlapX(l, m) >= 0.6 * width(l) && l.size < m.size,
    );
  };
  for (const p of pages)
    for (const l of p.lines)
      if (!editionText && l.y0 < p.height * 0.1 && /\b(fall|autumn|winter|spring|summer)\b/i.test(l.text) && /\d{2}/.test(l.text))
        editionText = norm(l.text);

  // ---------- 2. display groups ----------
  const groups: Group[] = [];
  const runs: Run[] = [];
  const pageImages = new Map<number, PageLayout["images"]>();

  for (const p of pages) {
    pageImages.set(p.page, p.images);
    const display: TextLine[] = [];
    const bodyLines: TextLine[] = [];
    for (const l of p.lines) {
      if (isHeaderLine(p, l)) continue;
      if (l.size >= displayMin) display.push(l);
      else bodyLines.push(l);
    }
    display.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
    const pageGroups: Group[] = [];
    for (const l of display) {
      const strictByline = /[‘’'`]\s?\d{2}\b/.test(l.text);
      const g = pageGroups.find((g) => {
        const last = g.lines[g.lines.length - 1];
        return (
          Math.abs(g.size - l.size) < 0.6 &&
          l.y0 >= last.y0 + 1 &&
          l.y0 - last.y1 < 0.6 * l.size &&
          (overlapX(g, l) > 0 || Math.abs(g.x0 - l.x0) < 15) &&
          strictByline === /[‘’'`]\s?\d{2}\b/.test(last.text)
        );
      });
      if (g) {
        g.lines.push(l);
        Object.assign(g, union([g, l]));
        g.text = norm(`${g.text} ${l.text}`);
      } else {
        pageGroups.push({ page: p.page, size: l.size, text: norm(l.text), lines: [l], kind: "display", x0: l.x0, y0: l.y0, x1: l.x1, y1: l.y1 });
      }
    }
    groups.push(...pageGroups);

    // ---------- 3. body runs ----------
    const byBlock = new Map<number, TextLine[]>();
    for (const l of bodyLines) {
      if (/^[\d\s.,]*$/.test(l.text)) continue; // crossword grid numbers, page numbers
      byBlock.set(l.block, [...(byBlock.get(l.block) ?? []), l]);
    }
    for (const lines of byBlock.values()) {
      lines.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
      let cur: TextLine[] = [];
      const flush = () => {
        if (!cur.length) return;
        const box = union(cur);
        runs.push({ ...box, page: p.page, lines: cur, size: cur[0].size, kind: "body" });
        cur = [];
      };
      for (const l of lines) {
        const prev = cur[cur.length - 1];
        if (prev) {
          const lh = Math.max(prev.y1 - prev.y0, l.size);
          const gap = l.y0 - prev.y1;
          const jumped = Math.abs(l.x0 - prev.x0) > 25 && overlapX(l, prev) < 0.5 * Math.min(width(l), width(prev));
          const splitByDisplay = pageGroups.some((g) => g.y0 >= prev.y1 - 1 && g.y1 <= l.y0 + 1 && overlapX(g, l) > 0);
          if (gap > 1.2 * lh || jumped || splitByDisplay || Math.abs(prev.size - l.size) > 1.5) flush();
        }
        cur.push(l);
      }
      flush();
    }
  }

  // ---------- 4. classify display groups ----------
  for (const g of groups) {
    if (looksLikeByline(g.text)) g.kind = "byline";
    else if (/^[“"]/.test(g.text) && /[”"][.,]?$/.test(g.text)) g.kind = "pullquote";
  }
  const headlines: Group[] = [];
  const articles: Article[] = [];
  const sortedGroups = [...groups].sort((a, b) => a.page - b.page || a.y0 - b.y0 || a.x0 - b.x0);
  for (const g of sortedGroups) {
    if (g.kind !== "display") continue;
    const parent = articles.find(
      (a) =>
        a.page === g.page &&
        !a.subtitle &&
        !a.bylines.length &&
        g.y0 >= a.title.y0 &&
        g.y0 - a.title.y1 < 0.8 * a.title.size &&
        (Math.abs(g.x0 - a.title.x0) < 20 || overlapX(g, a.title) >= 0.5 * width(g)) &&
        g.size < a.title.size - 0.5,
    );
    if (parent) {
      g.kind = "subtitle";
      parent.subtitle = g;
    } else if (g.size >= headlineMin) {
      g.kind = "headline";
      headlines.push(g);
      articles.push({ page: g.page, title: g, bylines: [], runs: [], images: [], extraPages: new Set() });
    }
  }
  const headerBottom = (a: Article) => Math.max(a.title.y1, a.subtitle?.y1 ?? 0, ...a.bylines.map((b) => b.y1));

  // bylines → nearest headline above in the same column (else just below)
  for (const b of groups.filter((g) => g.kind === "byline").sort((a, b) => a.y0 - b.y0)) {
    const near = (a: Article) => overlapX(a.title, b) > 0 || Math.abs(a.title.x0 - b.x0) < 30;
    const above = articles
      .filter((a) => a.page === b.page && near(a) && a.title.y0 <= b.y0 && b.y0 - headerBottom(a) < 3 * a.title.size)
      .sort((x, y) => y.title.y0 - x.title.y0)[0];
    const below = articles
      .filter((a) => a.page === b.page && near(a) && a.title.y0 > b.y0 && a.title.y0 - b.y1 < 60)
      .sort((x, y) => x.title.y0 - y.title.y0)[0];
    (above ?? below)?.bylines.push(b);
  }

  // ---------- 5. captions + citations ----------
  const imageOwners = new Map<string, Run | undefined>();
  for (const r of runs) {
    const imgs = pageImages.get(r.page) ?? [];
    const img = imgs.find(
      (im) => Math.abs(r.y0 - im.y1) <= 8 && overlapX(r, im) >= 0.5 * width(r) && r.lines.length <= 3 && r.size <= body + 0.5,
    );
    if (img && !imageOwners.get(`${r.page}:${img.imageIndex}`)) {
      r.kind = "caption";
      imageOwners.set(`${r.page}:${img.imageIndex}`, r);
    }
  }
  for (const r of runs) {
    if (r.kind !== "body" || !SOURCES_RE.test(norm(r.lines[0].text))) continue;
    r.kind = "citation";
    // everything below it in that column that's contiguous or in small print
    let bottom = r.y1;
    for (const o of runs
      .filter((o) => o.page === r.page && o !== r && o.kind === "body" && o.y0 >= r.y0 && sameColumn(o, r))
      .sort((a, b) => a.y0 - b.y0)) {
      if (o.y0 - bottom < 15 || o.size < body - 1) {
        o.kind = "citation";
        bottom = o.y1;
      }
    }
  }

  // ---------- 6. assign runs to articles ----------
  const pageArticles = (page: number) => articles.filter((a) => a.page === page);
  const blockers = (page: number) => [
    ...groups.filter((g) => g.page === page && (g.kind === "headline" || g.kind === "subtitle" || g.kind === "byline")),
  ];
  const ownerOfGroup = (g: Group) => articles.find((a) => a.title === g || a.subtitle === g || a.bylines.includes(g));

  /** Is there something belonging to a different article between a's header and box? */
  const blocked = (a: Article, box: Box & { page: number }, pageRuns: Run[]) => {
    const top = headerBottom(a) - 2;
    const between = (x: Box) => x.y0 >= top && x.y1 <= box.y0 + 2 && overlapX(x, box) >= 0.4 * Math.min(width(x), width(box));
    if (pageRuns.some((r) => r.article !== a && r.kind === "body" && between(r))) return true;
    return blockers(box.page).some((g) => ownerOfGroup(g) !== a && between(g));
  };

  const pick = (box: Box & { page: number }, pageRuns: Run[], opts: { strict: boolean }): Article | undefined => {
    const arts = pageArticles(box.page);
    // A: headline above, same column, nothing else in between → nearest
    const a = arts
      .filter((a) => a.title.y0 < box.y0 && sameColumn(a.title, box) && !blocked(a, box, pageRuns))
      .sort((x, y) => y.title.y0 - x.title.y0)[0];
    if (a) return a;
    // B: continuing from the column to the left at the same height
    const left = pageRuns
      .filter((r) => r.article && r.kind === "body" && r.x1 < box.x0 + 10 && overlapY(r, box) > 0)
      .sort((x, y) => y.x1 - x.x1 || overlapY(y, box) - overlapY(x, box))[0];
    if (left) return left.article;
    if (opts.strict) return undefined;
    // C: a nearby headline above that only slightly overlaps
    const c = arts
      .filter((a) => a.title.y0 < box.y0 && (overlapX(a.title, box) > 0 || box.x0 - a.title.x1 < 20) && !blocked(a, box, pageRuns))
      .sort((x, y) => box.y0 - headerBottom(x) - (box.y0 - headerBottom(y)))[0];
    if (c) return c;
    // D: same column, directly above
    const above = pageRuns
      .filter((r) => r.article && r.y1 <= box.y0 + 2 && sameColumn(r, box))
      .sort((x, y) => y.y1 - x.y1)[0];
    return above?.article;
  };

  for (const page of pages) {
    const pageRuns = runs.filter((r) => r.page === page.page);
    const order = pageRuns.filter((r) => r.kind !== "caption").sort((a, b) => a.x0 - b.x0 || a.y0 - b.y0);
    // Two passes: the first only takes confident matches (A/B), so later columns
    // can lean on earlier ones; the second fills in the rest.
    for (const strict of [true, false]) {
      for (const r of order) {
        if (r.article) continue;
        const art = pick(r, pageRuns, { strict });
        if (art) {
          r.article = art;
          art.runs.push(r);
        }
      }
    }
  }

  // images (+ their captions): the headline right below the photo, else the usual rules
  for (const page of pages) {
    const pageRuns = runs.filter((r) => r.page === page.page);
    for (const im of page.images) {
      const caption = imageOwners.get(`${page.page}:${im.imageIndex}`);
      const box = { ...(caption ? union([im, caption]) : im), page: page.page };
      const below = pageArticles(page.page)
        .filter((a) => a.title.y0 >= box.y1 - 4 && a.title.y0 - box.y1 < 40 && Math.abs(a.title.x0 - box.x0) < 25)
        .sort((x, y) => x.title.y0 - y.title.y0)[0];
      const art = below ?? pick(box, pageRuns, { strict: false });
      if (art) art.images.push({ page: page.page, imageIndex: im.imageIndex, caption });
    }
  }

  // ---------- 7. build ParsedArticles ----------
  const built: (ParsedArticle & { imageIndex: number | null; _norm: string })[] = [];
  for (const a of articles) {
    const bodyRuns = a.runs.filter((r) => r.kind === "body");
    const citeRuns = a.runs.filter((r) => r.kind === "citation");
    let bodyText = runsToText(bodyRuns);
    const citations = runsToText(citeRuns).replace(SOURCES_RE, "").trim();
    let writers = a.bylines.flatMap((b) => splitWriters(b.text));

    // A byline set in body type as the first line ("Cameron Ericksen ‘28")
    if (!writers.length) {
      const first = bodyText.match(/^(.{3,80}?[‘’'`]\s?\d{2})\s+(?=[A-Z“"])/);
      if (first && looksLikeByline(first[1])) {
        writers = splitWriters(first[1]);
        bodyText = bodyText.slice(first[0].length);
      }
    }

    // Signed notes ("Serena Payne and Tillie Solomon / Editors-in-Chief")
    if (!writers.length) {
      const sig = extractSignature(bodyText);
      if (sig) {
        writers = sig.writers;
        bodyText = sig.body;
      }
    }

    const warnings = [HEURISTIC_WARNING];
    if (!bodyText) warnings.push("No body text was found for this headline.");
    if (!writers.length) warnings.push("No byline found.");
    const firstImage = a.images[0];
    if (a.images.length > 1) warnings.push(`${a.images.length} photos seem to belong to this article; the first was picked.`);
    const cap = firstImage?.caption ? splitCaption(runsToText([firstImage.caption], true)) : { caption: "", attribution: "" };
    const pagesSet = new Set([a.page, ...a.runs.map((r) => r.page), ...a.extraPages]);

    built.push({
      ...emptyParsedArticle({
        title: a.title.text,
        subtitle: a.subtitle?.text ?? "",
        writers,
        body: bodyText,
        citations,
        imageCaption: cap.caption,
        imageAttribution: cap.attribution,
        pages: [...pagesSet].sort((x, y) => x - y),
        warnings,
      }),
      imageIndex: firstImage ? firstImage.imageIndex : null,
      _norm: normTitle(a.title.text),
    });
  }

  // ---------- 8. continued articles ("Is It Fair Game? (cont.)") ----------
  const result: typeof built = [];
  for (const art of built) {
    const isCont = /\((cont(inued)?\.?|continued from.*)\)\s*$/i.test(art.title) || /\bcontinued\b\s*$/i.test(art.title);
    const prev = result.find((r) => r._norm === art._norm && r !== art);
    if (prev && (isCont || prev.pages.every((p) => p < art.pages[0]))) {
      prev.body = [prev.body, art.body].filter(Boolean).join("\n\n");
      prev.citations = [prev.citations, art.citations].filter(Boolean).join("\n\n");
      prev.pages = [...new Set([...prev.pages, ...art.pages])].sort((x, y) => x - y);
      if (!prev.subtitle || (art.subtitle && art.subtitle.length > prev.subtitle.length)) prev.subtitle = art.subtitle || prev.subtitle;
      for (const w of art.writers) if (!prev.writers.includes(w)) prev.writers.push(w);
      if (prev.writers.length) prev.warnings = prev.warnings.filter((w) => w !== "No byline found.");
      if (prev.body) prev.warnings = prev.warnings.filter((w) => !w.startsWith("No body text"));
      if (prev.imageIndex === null && art.imageIndex !== null) {
        prev.imageIndex = art.imageIndex;
        prev.imageCaption = art.imageCaption;
        prev.imageAttribution = art.imageAttribution;
      }
      continue;
    }
    art.title = art.title.replace(/\s*\((cont(inued)?\.?|continued from.*)\)\s*$/i, "");
    result.push(art);
  }

  // Leftover body text no headline claimed: keep it visible, but skipped.
  const orphans = runs.filter((r) => !r.article && r.kind !== "caption");
  const orphanPages = [...new Set(orphans.map((r) => r.page))];
  for (const page of orphanPages) {
    const text = runsToText(orphans.filter((r) => r.page === page));
    if (text.length < 40) continue;
    result.push({
      ...emptyParsedArticle({
        title: `Unassigned text from page ${page}`,
        body: text,
        pages: [page],
        skip: true,
        warnings: [HEURISTIC_WARNING, "This text didn't sit under any headline. Merge it into the right article or leave it skipped."],
      }),
      imageIndex: null,
      _norm: "",
    });
  }

  return {
    articles: result.map(({ _norm, ...a }) => {
      void _norm;
      return a;
    }),
    editionText,
  };
}

function normTitle(t: string) {
  return t
    .toLowerCase()
    .replace(/\((cont(inued)?\.?|continued from.*)\)\s*$/i, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Rebuild paragraphs. Runs are ordered column by column (left → right, then
 * top → bottom). A paragraph ends after a short line that ends a sentence, or
 * any very short line (subheads like a film title).
 */
export function runsToText(runs: Run[], singleParagraph = false): string {
  if (!runs.length) return "";
  const cols: Run[][] = [];
  for (const r of [...runs].sort((a, b) => a.page - b.page || a.x0 - b.x0)) {
    const col = cols.find((c) => c[0].page === r.page && Math.abs(c[0].x0 - r.x0) < 20);
    if (col) col.push(r);
    else cols.push([r]);
  }
  const ordered = cols.flatMap((c) => c.sort((a, b) => a.y0 - b.y0));

  const paras: string[] = [];
  let cur = "";
  const push = (s: string) => {
    if (!cur) cur = s;
    else if (/[A-Za-z]-$/.test(cur) && /^[a-z]/.test(s)) cur += s; // "fact-" + "checking"
    else cur += ` ${s}`;
  };
  for (const r of ordered) {
    const w = Math.max(...r.lines.map((l) => width(l)));
    for (const l of r.lines) {
      const t = norm(l.text);
      if (!t || JUMP_RE.test(t)) continue;
      push(t);
      if (singleParagraph) continue;
      const short = width(l) < 0.85 * w;
      if ((short && /[.!?:”"’)…]$/.test(t)) || width(l) < 0.5 * w) {
        paras.push(cur);
        cur = "";
      }
    }
  }
  if (cur) paras.push(cur);
  return paras
    .map((p) => p.trim())
    .filter(Boolean)
    .join(singleParagraph ? " " : "\n\n");
}

/** "…Until next time,\n\nSerena Payne and Tillie Solomon\n\nEditors-in-Chief" */
function extractSignature(body: string): { writers: string[]; body: string } | null {
  const paras = body.split(/\n\n/);
  const last = paras[paras.length - 1] ?? "";
  // The signature may be glued to its title in one paragraph.
  const m = last.match(/^(.*?)\s*\b((?:[A-Z][\w’'-]+\s+){1,3}[A-Z][\w’'-]+(?:\s*(?:,|and|&)\s*(?:[A-Z][\w’'-]+\s+){1,3}[A-Z][\w’'-]+)*)\s+((?:Co-)?Editors?(?:-in-Chief)?|Editor-in-Chief|Editorial Board)$/);
  if (!m) return null;
  const writers = splitWriters(m[2]);
  if (!writers.length) return null;
  const rest = m[1].trim();
  return { writers, body: [...paras.slice(0, -1), ...(rest ? [rest] : [])].join("\n\n") };
}

/**
 * Plain paragraphs from a simple (single-column, Word-exported) PDF, in MuPDF's
 * block order. Used for single-article PDFs without headline styling.
 */
export function layoutToParagraphs(pages: PageLayout[]): string[] {
  const out: string[] = [];
  for (const p of pages) {
    const blocks = new Map<number, TextLine[]>();
    for (const l of p.lines) blocks.set(l.block, [...(blocks.get(l.block) ?? []), l]);
    for (const lines of blocks.values()) {
      const w = Math.max(...lines.map((l) => width(l)));
      let cur = "";
      for (const l of lines) {
        const t = norm(l.text);
        if (!t) continue;
        cur = !cur ? t : /[A-Za-z]-$/.test(cur) && /^[a-z]/.test(t) ? cur + t : `${cur} ${t}`;
        if (width(l) < 0.8 * w && /[.!?:”"’)]$/.test(t)) {
          out.push(cur);
          cur = "";
        }
      }
      if (cur) out.push(cur);
    }
  }
  return out;
}

/** Collapse a heuristic parse into one article (for single-article uploads). */
export function combineAsSingle(res: HeuristicResult): (ParsedArticle & { imageIndex: number | null }) | null {
  const real = res.articles.filter((a) => !a.skip);
  if (!real.length) return null;
  const [first, ...rest] = real;
  const orphans = res.articles.filter((a) => a.skip);
  const body = [first.body, ...rest.map((r) => [r.title, r.body].filter(Boolean).join("\n\n")), ...orphans.map((o) => o.body)]
    .filter(Boolean)
    .join("\n\n");
  const writers = [...new Set(real.flatMap((r) => r.writers))];
  const warnings = [HEURISTIC_WARNING];
  if (!writers.length) warnings.push("No byline found.");
  if (rest.length) warnings.push("Several headlines were found; everything was merged into one article.");
  return { ...first, body, writers, pages: [...new Set(res.articles.flatMap((a) => a.pages))].sort((x, y) => x - y), warnings };
}
