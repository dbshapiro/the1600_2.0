/**
 * Text-first import: "scrape, then organize".
 *
 * 1. The text is scraped straight out of the PDF (or Word file) by our own code
 *    and split into numbered lines: L1, L2, … (see unitsFromLayouts).
 * 2. The AI model (Gemini, Claude, OpenAI or a local model) gets those numbered lines and answers ONLY with line numbers:
 *    "article 3's title is L88, its body is L120–L178 then L402–L431, …".
 * 3. We rebuild every article from the original lines (buildFromPlan).
 *
 * Because the AI only points at lines and never types article text, it can't
 * reword, "fix", or invent anything. Its answer is also tiny compared with
 * retyping a whole edition, which is what made the old approach time out.
 * Where the AI thinks text is missing, it says so (possibleGaps) and we turn
 * that into a flag for the manager; it is told not to fill anything in.
 *
 * Everything here is pure and unit-tested; the network call lives in
 * src/lib/ai/organize.ts (organizeWithAi), which works with any configured provider.
 */
import type { PageLayout } from "./pdf";
import { splitWriters } from "./match";
import { emptyParsedArticle, type ParsedArticle } from "./types";

// ---------------------------------------------------------------------------
// 1. Units (numbered lines)
// ---------------------------------------------------------------------------

export type Unit = {
  id: string; // "L12"
  n: number; // 12
  page: number;
  text: string;
  size: number;
  x: number;
  y: number;
  bold: boolean;
  /** Only for OCR'd text: how sure Tesseract was (0–100). */
  confidence?: number;
};

export function unitsFromLayouts(layouts: PageLayout[]): Unit[] {
  const out: Unit[] = [];
  for (const page of layouts) {
    for (const l of page.lines) {
      const text = l.text.replace(/\s+/g, " ").trim();
      if (!text) continue;
      const n = out.length + 1;
      out.push({ id: `L${n}`, n, page: page.page, text, size: l.size, x: Math.round(l.x0), y: Math.round(l.y0), bold: l.bold, confidence: l.confidence });
    }
  }
  return out;
}

/** Word documents: each paragraph is one unit, all on "page 1". */
export function unitsFromParagraphs(paragraphs: string[], headingIdx?: Set<number>): Unit[] {
  return paragraphs
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .map((text, i) => ({ id: `L${i + 1}`, n: i + 1, page: 1, text, size: headingIdx?.has(i) ? 18 : 11, x: 0, y: i, bold: !!headingIdx?.has(i) }));
}

/** The numbered-line listing the AI reads. Position + size help it rebuild columns. */
export function formatUnits(units: Unit[], withPosition = true): string {
  const parts: string[] = [];
  let page = 0;
  for (const u of units) {
    if (withPosition && u.page !== page) {
      page = u.page;
      parts.push(`=== PAGE ${page} ===`);
    }
    parts.push(withPosition ? `${u.id} x${u.x} y${u.y} ${u.size}pt${u.bold ? " bold" : ""}: ${u.text}` : `${u.id}: ${u.text}`);
  }
  return parts.join("\n");
}

// ---------------------------------------------------------------------------
// 2. The AI's plan (line references only)
// ---------------------------------------------------------------------------

export type Range = { from: string; to: string };
export type PlanGap = { afterLine: string; field: "title" | "subtitle" | "body" | "citations" | "caption"; reason: string };
export type PlanArticle = {
  title: string[];
  subtitle: string[];
  byline: string[];
  body: Range[];
  paragraphStarts: string[];
  caption: string[];
  attribution: string;
  citations: Range[];
  suggestedCategories: string[];
  possibleGaps: PlanGap[];
};
export type Plan = { editionLine: string; articles: PlanArticle[] };

/**
 * The plan's shape as plain JSON Schema — the single source of truth for every
 * AI provider. src/lib/ai/schema.ts adapts it per provider (e.g. OpenAI's
 * strict mode). Property order matters: models fill fields in this order, and
 * the cheap fields (title, byline…) come before the long body ranges.
 */
export type JsonSchema = {
  type?: string | string[];
  description?: string;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema;
  enum?: (string | null)[];
  additionalProperties?: boolean;
};

const ids = (description: string): JsonSchema => ({ type: "array", items: { type: "string" }, description });
const ranges = (description: string): JsonSchema => ({
  type: "array",
  description,
  items: {
    type: "object",
    properties: { from: { type: "string" }, to: { type: "string" } },
    required: ["from", "to"],
    additionalProperties: false,
  },
});

const planArticleSchema: JsonSchema = {
  type: "object",
  properties: {
    title: ids("Line IDs of the headline."),
    subtitle: ids("Line IDs of the subheadline/dek, or empty."),
    byline: ids("Line IDs of the byline (writer names, class years, titles like 'MA History Teacher')."),
    caption: ids("Line IDs of the photo caption, or empty."),
    attribution: { type: "string", description: "The photo credit copied EXACTLY as it appears inside the caption text (e.g. 'The Intercept'), or empty." },
    suggestedCategories: { type: "array", items: { type: "string" }, description: "1–3 categories, preferring the existing names given." },
    body: ranges("Body text as line ranges IN READING ORDER. Each range is inclusive by line number and must contain only this article's body lines. Start a new range wherever other text interrupts."),
    paragraphStarts: ids("Line IDs where a new paragraph begins (not needed for the very first body line)."),
    citations: ranges("Works Cited / Sources lines as ranges, or empty."),
    possibleGaps: {
      type: "array",
      description: "Places where text seems to be missing. Do NOT supply the missing words.",
      items: {
        type: "object",
        properties: {
          afterLine: { type: "string", description: "Last line ID before the missing text." },
          field: { type: "string", enum: ["title", "subtitle", "body", "citations", "caption"] },
          reason: { type: "string", description: "Short explanation for the editor, e.g. 'Sentence stops mid-way at the bottom of the column; no continuation found.'" },
        },
        required: ["afterLine", "field", "reason"],
        additionalProperties: false,
      },
    },
  },
  required: ["title", "subtitle", "byline", "caption", "attribution", "suggestedCategories", "body", "paragraphStarts", "citations", "possibleGaps"],
  additionalProperties: false,
};

export const planSchema: JsonSchema = {
  type: "object",
  properties: {
    editionLine: { type: "string", description: "ID of the line naming the edition (e.g. '2025 Winter Edition'), or empty." },
    articles: { type: "array", items: planArticleSchema },
  },
  required: ["editionLine", "articles"],
  additionalProperties: false,
};

export function organizePrompt(mode: "full" | "single", ctx: { categories: string[] }) {
  return [
    "You are organizing text that was extracted from a student newspaper (The 1600).",
    "The text has been split into numbered lines (L1, L2, …). Each line shows its page, its position (x, y in points from the top-left of the page), its font size, and whether it is bold.",
    mode === "full"
      ? "The newspaper uses multi-column layouts, so the lines are NOT in reading order and different articles are interleaved. Use the positions, font sizes and the meaning of the text to work out which lines belong to which article and in what order they are read."
      : "This file contains ONE article. Return exactly one article.",
    "",
    "VERY IMPORTANT: you only point at line IDs. Never write, rewrite, correct, summarize or invent article text. The app copies the text from the lines you reference, exactly as printed.",
    "",
    "For each article return: title, subtitle, byline (line IDs); body as ranges in reading order; paragraphStarts; caption line IDs and the attribution (the photo credit exactly as it appears inside the caption, e.g. a trailing source name); citations ranges if there is a Works Cited / Sources box; suggestedCategories.",
    "Headlines are usually the largest text after the masthead; subtitles sit just under the headline in a smaller size; bylines are names often followed by a class year like ‘27.",
    "",
    "possibleGaps: list every place where text seems to be MISSING — a sentence that stops mid-way at the end of a column with no continuation anywhere, a 'continued on page X' with no matching continuation, a paragraph that starts mid-sentence, or a cut-off headline or caption. Give the last line before the gap and a short reason. Do not try to supply the missing words. If nothing is missing, return an empty list.",
    "",
    "Skip (do not make articles of): the newspaper's name/masthead and tagline, the edition line, page numbers, pull quotes (large quoted lines that repeat body text), 'scan this QR code' instructions, and ads. DO include letters, notes from the editors, and puzzles/crosswords as articles.",
    `Existing categories (prefer these exact names): ${ctx.categories.join(", ") || "(none yet)"}.`,
  ].join("\n");
}

// ---------------------------------------------------------------------------
// 3. Rebuild articles from the plan
// ---------------------------------------------------------------------------

export type FlagDraft = {
  kind: "MISSING_TEXT" | "UNPLACED_TEXT" | "OTHER";
  field: string;
  message: string;
  anchorText: string;
};

export type OrganizedArticle = { article: ParsedArticle; flags: FlagDraft[] };

export type BuildResult = {
  articles: OrganizedArticle[];
  /** Text that no article used: flagged on the import as a whole. */
  unplaced: FlagDraft[];
  editionText: string;
};

/** Sentence-ending characters (incl. closing quotes/brackets after them). */
const ENDS_CLEANLY = /[.!?…:;"”’)\]*]\s*$/;
const ANCHOR_CHARS = 90;

/** Last ~90 characters ending at `end`, cut at a word boundary. */
export function anchorBefore(text: string, end: number) {
  const start = Math.max(0, end - ANCHOR_CHARS);
  let s = text.slice(start, end);
  if (start > 0) s = s.replace(/^\S*\s/, "");
  return s.trim();
}

/** Join wrapped lines into paragraphs, recording where each line's text ends. */
export function assemble(units: Unit[], paragraphStarts: Set<string>) {
  let out = "";
  const endOf = new Map<string, number>();
  for (const u of units) {
    const t = u.text.trim();
    if (!t) continue;
    if (!out) out = t;
    else if (paragraphStarts.has(u.id)) out += `\n\n${t}`;
    // A line ending in a hyphen followed by a lowercase word is a wrapped
    // compound ("fact-" / "checking"): keep the hyphen, drop the space.
    else if (/[A-Za-z]-$/.test(out) && /^[a-z]/.test(t)) out += t;
    else out += ` ${t}`;
    endOf.set(u.id, out.length);
  }
  return { text: out, endOf };
}

function resolveIds(list: string[], byId: Map<string, Unit>) {
  return list.map((id) => byId.get(id.trim())).filter((u): u is Unit => !!u);
}

/**
 * Expand ranges into lines. A range pointing at a line that doesn't exist is
 * dropped and counted, so the caller can flag it — never silently lose text.
 */
function resolveRanges(rs: Range[], units: Unit[], byId: Map<string, Unit>) {
  const out: Unit[] = [];
  let bad = 0;
  for (const r of rs) {
    const a = byId.get(r.from?.trim());
    const b = byId.get(r.to?.trim());
    if (!a || !b) {
      bad++;
      continue;
    }
    const [lo, hi] = a.n <= b.n ? [a.n, b.n] : [b.n, a.n];
    for (let n = lo; n <= hi; n++) out.push(units[n - 1]);
  }
  return { units: out, bad };
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function buildFromPlan(units: Unit[], plan: Plan, opts: { single?: boolean; bodySize?: number } = {}): BuildResult {
  const byId = new Map(units.map((u) => [u.id, u]));
  const used = new Set<string>();
  const bodyOwner = new Map<string, number>();
  const planArticles = opts.single ? plan.articles.slice(0, 1) : plan.articles;

  const articles: OrganizedArticle[] = planArticles.map((pa, idx) => {
    const flags: FlagDraft[] = [];
    const title = resolveIds(pa.title ?? [], byId);
    const subtitle = resolveIds(pa.subtitle ?? [], byId);
    const byline = resolveIds(pa.byline ?? [], byId);
    const caption = resolveIds(pa.caption ?? [], byId);
    const bodyRes = resolveRanges(pa.body ?? [], units, byId);
    const citeRes = resolveRanges(pa.citations ?? [], units, byId);
    const bodyUnits = bodyRes.units;
    const citeUnits = citeRes.units;
    const starts = new Set((pa.paragraphStarts ?? []).map((s) => s.trim()));
    if (bodyRes.bad || citeRes.bad) {
      flags.push({
        kind: "MISSING_TEXT",
        field: bodyRes.bad ? "body" : "citations",
        message: "The AI pointed at text that doesn't exist, so part of this article may be missing — compare it with the PDF.",
        anchorText: "",
      });
    }

    for (const u of [...title, ...subtitle, ...byline, ...caption, ...bodyUnits, ...citeUnits]) used.add(u.id);
    for (const u of bodyUnits) {
      const prev = bodyOwner.get(u.id);
      if (prev !== undefined && prev !== idx) {
        flags.push({ kind: "OTHER", field: "body", message: "Some lines were assigned to two different articles — check where this text belongs.", anchorText: u.text });
      }
      bodyOwner.set(u.id, idx);
    }

    const body = assemble(bodyUnits, starts);
    const citations = assemble(citeUnits, starts);
    const { caption: captionText, attribution } = splitCredit(caption.map((u) => u.text).join(" "), pa.attribution ?? "");
    const titleText = title.map((u) => u.text).join(" ").trim();
    // A byline line that's only a role ("Editors-in-Chief") isn't a name;
    // leave it out so it doesn't get glued onto the last writer.
    const bylineText = byline
      .map((u) => u.text)
      .filter((t) => !isRoleOnly(t))
      .join(" ")
      .trim();

    // The AI's gap flags → anchored to the text just before the gap.
    for (const g of pa.possibleGaps ?? []) {
      const field = g.field || "body";
      const src = field === "citations" ? citations : body;
      const end = src.endOf.get(g.afterLine?.trim());
      const unit = byId.get(g.afterLine?.trim());
      const anchorText = end !== undefined ? anchorBefore(src.text, end) : unit?.text ?? "";
      flags.push({ kind: "MISSING_TEXT", field, message: g.reason?.trim() || "Text may be missing here.", anchorText });
    }
    flags.push(...localChecks(body.text, titleText));
    flags.push(...lowConfidenceFlags([...title, ...subtitle, ...byline, ...bodyUnits, ...caption]));

    const pages = [...new Set([...title, ...bodyUnits].map((u) => u.page))].sort((a, b) => a - b);
    const article = emptyParsedArticle({
      title: titleText,
      subtitle: subtitle.map((u) => u.text).join(" ").trim(),
      writers: bylineText ? splitWriters(bylineText) : [],
      body: body.text,
      citations: citations.text,
      imageCaption: captionText,
      imageAttribution: attribution,
      pages,
      suggestedCategories: (pa.suggestedCategories ?? []).slice(0, 5),
    });
    return { article, flags: dedupeFlags(flags) };
  });

  // Text nobody used. Ignore big type (masthead/headlines/pull quotes) and
  // short scraps; skip anything that already appears in an article (pull quotes).
  const bodySize = opts.bodySize ?? mostCommonSize(units);
  const allText = norm(articles.map((a) => `${a.article.title} ${a.article.subtitle} ${a.article.body} ${a.article.citations} ${a.article.imageCaption}`).join(" "));
  const editionUnit = byId.get(plan.editionLine?.trim());
  const unplaced: FlagDraft[] = [];
  let run: Unit[] = [];
  const flush = () => {
    const text = run.map((u) => u.text).join(" ").trim();
    if (text.length >= 40 && !allText.includes(norm(text).slice(0, 60))) {
      unplaced.push({
        kind: "UNPLACED_TEXT",
        field: "body",
        message: `Text on page ${run[0].page} wasn't placed in any article. It may belong to one of them, or it may be an ad, pull quote, or note.`,
        anchorText: text.slice(0, 1000),
      });
    }
    run = [];
  };
  for (const u of units) {
    const candidate = !used.has(u.id) && u.id !== editionUnit?.id && u.size <= bodySize + 1.5;
    if (candidate && (run.length === 0 || (u.page === run[run.length - 1].page && u.n === run[run.length - 1].n + 1))) run.push(u);
    else {
      if (run.length) flush();
      if (candidate) run.push(u);
    }
  }
  if (run.length) flush();

  return { articles, unplaced, editionText: editionUnit?.text ?? "" };
}

/**
 * Split the photo credit off a caption. The credit must really appear in the
 * caption (the AI can't invent one), and it's only cut when it's the END of
 * the caption ("…Elon Musk, The Intercept"); a credit word that also appears
 * mid-sentence ("posted to Instagram this past Easter, Instagram") keeps the
 * sentence intact.
 */
export function splitCredit(rawCaption: string, rawCredit: string): { caption: string; attribution: string } {
  const caption = rawCaption.replace(/\s+/g, " ").trim();
  const credit = rawCredit.replace(/\s+/g, " ").trim();
  if (!credit) return { caption, attribution: "" };
  const at = caption.lastIndexOf(credit);
  if (at < 0) return { caption, attribution: "" };
  const after = caption.slice(at + credit.length);
  if (/^[\s.,;:)\]–—-]*$/.test(after)) {
    const before = caption.slice(0, at).replace(/[\s,;:(–—-]+$/, "").replace(/\s*(photo|image|credit)s?\s*(by|:)?\s*$/i, "").trim();
    return { caption: before, attribution: credit };
  }
  // Credit is somewhere in the middle: record it, but don't cut the sentence.
  return { caption, attribution: credit };
}

/** Below this OCR confidence, a line is worth a human check. */
export const OCR_CHECK_BELOW = 70;

/**
 * For text read by OCR: flag lines Tesseract wasn't sure about, so the
 * manager compares them with the page preview. Neighbouring shaky lines are
 * merged into one flag, and at most 6 flags per article to avoid noise.
 */
export function lowConfidenceFlags(units: Unit[]): FlagDraft[] {
  const shaky = units.filter((u) => u.confidence !== undefined && u.confidence < OCR_CHECK_BELOW).sort((a, b) => a.n - b.n);
  const groups: Unit[][] = [];
  for (const u of shaky) {
    const last = groups[groups.length - 1];
    if (last && u.n - last[last.length - 1].n <= 2) last.push(u);
    else groups.push([u]);
  }
  return groups.slice(0, 6).map((g) => ({
    kind: "OTHER" as const,
    field: "body",
    message: `The text recognizer wasn't sure about ${g.length === 1 ? "this line" : "these lines"} (page ${g[0].page}) — check spelling against the page preview.`,
    anchorText: g.map((u) => u.text).join(" ").slice(0, 300),
  }));
}

/** "Editors-in-Chief", "Staff Writer", "MA History Teacher" — a role with no name. */
export function isRoleOnly(line: string) {
  const t = line.trim();
  if (/[‘'’]\d{2}\b/.test(t)) return false; // has a class year → it's a name
  return /^(the\s+)?((ma|senior|junior|staff|guest|managing|copy|news|opinion|sports|features|arts)\s+)*(\w+\s+)?(editors?(-in-chief)?|editors?\s+in\s+chief|writers?|teachers?|reporters?|contributors?|columnists?|photographers?|faculty( advisor)?|advisors?)$/i.test(
    t,
  );
}

/** Checks we can do without AI, also applied to the no-AI fallback. */
export function localChecks(body: string, title: string): FlagDraft[] {
  const flags: FlagDraft[] = [];
  if (!title.trim()) flags.push({ kind: "MISSING_TEXT", field: "title", message: "No headline was found for this article.", anchorText: "" });
  if (!body.trim()) {
    flags.push({ kind: "MISSING_TEXT", field: "body", message: "No body text was found for this article.", anchorText: "" });
  } else if (!ENDS_CLEANLY.test(body)) {
    flags.push({
      kind: "MISSING_TEXT",
      field: "body",
      message: "The article ends mid-sentence — the rest may be missing (e.g. a continuation on another page).",
      anchorText: anchorBefore(body, body.length),
    });
  }
  return flags;
}

function dedupeFlags(flags: FlagDraft[]) {
  const seen = new Set<string>();
  return flags.filter((f) => {
    const k = `${f.field}|${f.anchorText.slice(-40)}`;
    if (f.anchorText && seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

function mostCommonSize(units: Unit[]) {
  const counts = new Map<number, number>();
  for (const u of units) counts.set(Math.round(u.size), (counts.get(Math.round(u.size)) ?? 0) + u.text.length);
  let best = 11;
  let max = -1;
  for (const [s, c] of counts) if (c > max) [best, max] = [s, c];
  return best;
}

/**
 * Parse + sanity-check the AI's JSON. This is the gate for EVERY provider:
 * whatever a model returns, only well-typed line references get through.
 * Throws if it isn't a usable plan.
 */
export function parsePlan(json: string): Plan {
  const raw = JSON.parse(json) as Record<string, unknown> | null;
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.articles)) throw new Error("The AI's answer had no articles list");
  const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : typeof v === "string" && v ? [v] : []);
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  const rngs = (v: unknown): Range[] =>
    Array.isArray(v)
      ? v
          .filter((r): r is Range => !!r && typeof r === "object" && typeof (r as Range).from === "string" && typeof (r as Range).to === "string")
          .map((r) => ({ from: r.from, to: r.to }))
      : [];
  const FIELDS: readonly string[] = ["title", "subtitle", "body", "citations", "caption"];
  const gaps = (v: unknown): PlanGap[] =>
    Array.isArray(v)
      ? v
          .filter((g): g is Record<string, unknown> => !!g && typeof g === "object")
          .map((g) => ({
            afterLine: str(g.afterLine),
            field: FIELDS.includes(str(g.field)) ? (g.field as PlanGap["field"]) : "body",
            reason: str(g.reason),
          }))
      : [];
  return {
    editionLine: str(raw.editionLine),
    articles: raw.articles
      .filter((a): a is Record<string, unknown> => !!a && typeof a === "object")
      .map((a) => ({
        title: strs(a.title),
        subtitle: strs(a.subtitle),
        byline: strs(a.byline),
        body: rngs(a.body),
        paragraphStarts: strs(a.paragraphStarts),
        caption: strs(a.caption),
        attribution: str(a.attribution),
        citations: rngs(a.citations),
        suggestedCategories: strs(a.suggestedCategories),
        possibleGaps: gaps(a.possibleGaps),
      })),
  };
}
