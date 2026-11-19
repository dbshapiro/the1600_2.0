/**
 * Gemini parsing. The PDF goes up through the Files API (inline requests are
 * capped around 20 MB and the Spring edition alone is ~15 MB), then one
 * generateContent call returns JSON shaped by `responseSchema` — Gemini's
 * "structured output", which makes the model fill a fixed schema instead of
 * free text we'd have to scrape.
 *
 * mapGeminiResponse is pure and unit-tested with a fixture; the network parts
 * are thin wrappers around the SDK.
 */
import { GoogleGenAI, ThinkingLevel, Type, createPartFromUri, type Schema, type ThinkingConfig } from "@google/genai";
import { emptyParsedArticle, type ParsedArticle } from "./types";

export const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";

export function geminiConfigured() {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

export function geminiModel() {
  return process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
}

export type ParseContext = { categories: string[]; writers: string[] };

// ---------- schema ----------
const articleSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING, description: "Headline exactly as printed." },
    subtitle: { type: Type.STRING, description: "Dek / subheadline under the headline, or empty." },
    writers: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: "Each writer as printed in the byline, e.g. \"Katie Liang ‘27\" or \"Jason LaBau, MA History Teacher\".",
    },
    body: {
      type: Type.STRING,
      description: "Full article text in reading order. Paragraphs separated by a blank line. No headline, byline, captions or pull quotes.",
    },
    citations: { type: Type.STRING, description: "Works Cited / Sources section text, entries separated by blank lines, or empty." },
    imageCaption: { type: Type.STRING, description: "Photo caption without the credit, or empty." },
    imageAttribution: { type: Type.STRING, description: "Photo credit/source split off the end of the caption, or empty." },
    pages: { type: Type.ARRAY, items: { type: Type.INTEGER }, description: "1-based PDF pages the article appears on." },
    hasImage: { type: Type.BOOLEAN },
    imageDescription: { type: Type.STRING, description: "One sentence describing the article's photo, or empty." },
    suggestedCategories: { type: Type.ARRAY, items: { type: Type.STRING } },
  },
  required: ["title", "writers", "body", "pages", "hasImage", "suggestedCategories"],
  propertyOrdering: [
    "title",
    "subtitle",
    "writers",
    "pages",
    "hasImage",
    "imageDescription",
    "imageCaption",
    "imageAttribution",
    "suggestedCategories",
    "body",
    "citations",
  ],
};

export const fullEditionSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    editionText: { type: Type.STRING, description: "Edition as printed on the cover, e.g. \"2025 Winter Edition\"." },
    articles: { type: Type.ARRAY, items: articleSchema },
  },
  required: ["articles"],
  propertyOrdering: ["editionText", "articles"],
};

export const singleArticleSchema: Schema = {
  type: Type.OBJECT,
  properties: { editionText: { type: Type.STRING }, articles: { type: Type.ARRAY, items: articleSchema } },
  required: ["articles"],
  propertyOrdering: ["editionText", "articles"],
};

// ---------- prompts ----------
const RULES = `Rules:
- Copy text exactly. Never invent, summarize, or "fix" wording. Keep the authors' spelling and punctuation.
- The PDF's columns are laid out in a multi-column newspaper grid; follow each article across columns (and across pages when it says "continued") so the body is in true reading order.
- Rejoin words hyphenated only because of a line break ("demo-\\ncracy" → "democracy"), but keep real hyphens ("fact-checking").
- Separate paragraphs with one blank line. Do not insert line breaks inside a paragraph.
- Leave out pull quotes (large quotes that repeat a sentence from the body), photo captions, jump lines like "Read the rest on page 3", page headers and the masthead.
- writers: the byline as printed, one entry per person, keeping class years like ‘27 and titles after a comma.
- imageCaption / imageAttribution: if the caption ends with ", Source Name" (a publication, photographer or "Name ‘25"), put that part in imageAttribution and the rest in imageCaption.
- citations: only if the article has a Works Cited / Sources / References section.
- suggestedCategories: 1–2 section names. Prefer these existing categories when they fit: {{CATEGORIES}}.
- Known writers (use these spellings if a byline clearly matches): {{WRITERS}}.`;

function fill(rules: string, ctx: ParseContext) {
  return rules
    .replace("{{CATEGORIES}}", ctx.categories.length ? ctx.categories.join(", ") : "(none yet)")
    .replace("{{WRITERS}}", ctx.writers.length ? ctx.writers.slice(0, 400).join(", ") : "(none yet)");
}

export function fullEditionPrompt(ctx: ParseContext) {
  return `This PDF is a full edition of "The 1600", a high-school newspaper. List every article in it, in page order.
Include letters to the editor, opinion pieces, notes from the editors, reviews and games/puzzles (for a crossword, put the clues in body).
Skip the masthead, table of contents, advertisements, and pull quotes.
Return editionText as printed on the cover (e.g. "2025 Winter Edition").
${fill(RULES, ctx)}`;
}

export function singleArticlePrompt(ctx: ParseContext) {
  return `This document contains ONE article for "The 1600", a high-school newspaper. Return exactly one item in "articles".
If there is no clear headline, use the first line as the title. editionText only if the document names an edition.
${fill(RULES, ctx)}`;
}

// ---------- response mapping ----------
type RawArticle = Partial<{
  title: unknown;
  subtitle: unknown;
  writers: unknown;
  body: unknown;
  citations: unknown;
  imageCaption: unknown;
  imageAttribution: unknown;
  pages: unknown;
  hasImage: unknown;
  imageDescription: unknown;
  suggestedCategories: unknown;
}>;

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const strArr = (v: unknown) => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);

/** Normalise paragraph spacing: single newlines inside a paragraph become spaces. */
export function tidyBody(text: string) {
  return text
    .replace(/\r\n?/g, "\n")
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s*\n\s*/g, " ").replace(/[ \t]+/g, " ").trim())
    .filter(Boolean)
    .join("\n\n");
}

/** Turn Gemini's JSON (string or parsed) into ParsedArticles. Tolerates missing/odd fields. */
export function mapGeminiResponse(
  raw: unknown,
  opts: { single?: boolean; pageCount?: number } = {},
): { articles: (ParsedArticle & { hasImage: boolean })[]; editionText: string } {
  let json: unknown = raw;
  if (typeof raw === "string") {
    const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
    json = JSON.parse(cleaned);
  }
  const obj = (json && typeof json === "object" ? json : {}) as { editionText?: unknown; articles?: unknown };
  let list: RawArticle[] = Array.isArray(obj.articles) ? (obj.articles as RawArticle[]) : Array.isArray(json) ? (json as RawArticle[]) : [];
  if (opts.single && list.length > 1) {
    // Model split a single article; glue the parts back together.
    const [first, ...rest] = list;
    list = [{ ...first, body: [first.body, ...rest.map((r) => r.body)].map(str).filter(Boolean).join("\n\n") }];
  }
  const articles = list
    .map((a) => {
      const warnings: string[] = [];
      const pages = (Array.isArray(a.pages) ? a.pages : [])
        .map((p) => Number(p))
        .filter((p) => Number.isInteger(p) && p >= 1 && (!opts.pageCount || p <= opts.pageCount));
      const title = str(a.title);
      const body = tidyBody(str(a.body));
      if (!title) warnings.push("No headline was detected.");
      if (!body) warnings.push("No body text was returned.");
      if (!strArr(a.writers).length) warnings.push("No byline found.");
      return {
        ...emptyParsedArticle({
          title: title || "Untitled",
          subtitle: str(a.subtitle),
          writers: strArr(a.writers),
          body,
          citations: tidyBody(str(a.citations)),
          imageCaption: str(a.imageCaption),
          imageAttribution: str(a.imageAttribution),
          pages: [...new Set(pages)].sort((x, y) => x - y),
          imageDescription: str(a.imageDescription),
          suggestedCategories: strArr(a.suggestedCategories),
          warnings,
        }),
        hasImage: a.hasImage === true,
      };
    })
    .filter((a) => a.title !== "Untitled" || a.body);
  return { articles, editionText: str(obj.editionText) };
}

// ---------- network ----------
export class GeminiError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = "GeminiError";
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function errorStatus(e: unknown): number | undefined {
  const s = (e as { status?: unknown })?.status;
  if (typeof s === "number") return s;
  const m = String((e as Error)?.message ?? "").match(/"code"\s*:\s*(\d{3})|\b(429|500|503)\b/);
  return m ? Number(m[1] ?? m[2]) : undefined;
}

/** "Please retry in 37.2s" / "retryDelay": "37s" → milliseconds */
export function retryDelayMs(e: unknown): number | null {
  const msg = String((e as Error)?.message ?? "");
  const m = msg.match(/retry(?:Delay)?["\s:]*(?:in\s*)?"?(\d+(?:\.\d+)?)s/i);
  return m ? Math.ceil(Number(m[1]) * 1000) : null;
}

/**
 * Retry rate limits (429) and transient server errors (500/503) with backoff.
 * The free tier allows only a few requests per minute, so a 429 usually tells
 * us how long to wait; we honour that (capped) before trying again.
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  opts: { attempts?: number; maxWaitMs?: number; deadline?: number; onRetry?: (msg: string) => void } = {},
): Promise<T> {
  const { attempts = 4, maxWaitMs = 65_000, deadline = Infinity } = opts;
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (e) {
      lastErr = e;
      const status = errorStatus(e);
      const retryable = status === 429 || status === 500 || status === 503 || status === 504;
      if (!retryable || i === attempts - 1) break;
      const wait = Math.min(maxWaitMs, retryDelayMs(e) ?? 2000 * 2 ** i + Math.random() * 500);
      // Not enough time left for another useful attempt → give up now.
      if (Date.now() + wait + 20_000 > deadline) break;
      opts.onRetry?.(`Gemini returned ${status}; retrying in ${Math.round(wait / 1000)}s`);
      await sleep(wait);
    }
  }
  const status = errorStatus(lastErr);
  const base = String((lastErr as Error)?.message ?? lastErr).slice(0, 300);
  if (status === 429)
    throw new GeminiError("Gemini rate limit or daily quota reached (free tier allows only a few requests per minute). Try again in a minute.", 429);
  if (status === 400 && /API key/i.test(base)) throw new GeminiError("Gemini rejected the API key. Check GEMINI_API_KEY.", 400);
  if (status === 503 || status === 504)
    throw new GeminiError(`Gemini is overloaded or timed out right now (${status}). Try again in a few minutes.`, status);
  if (status === undefined && /abort|timed? ?out/i.test(base)) throw new GeminiError("Gemini took too long to answer.");
  if (status === 404 && /model/i.test(base))
    throw new GeminiError(`The Gemini model “${geminiModel()}” isn't available for this API key. Set GEMINI_MODEL to a current model (see Google AI Studio).`, 404);
  throw new GeminiError(`Gemini request failed${status ? ` (${status})` : ""}: ${base}`, status);
}

/**
 * Splitting a newspaper is mostly careful copying, not reasoning. Default
 * "thinking" made a full edition take ~6 minutes on gemini-3.8-flash (over
 * Vercel's 300 s limit), so keep it low.
 */
export function thinkingFor(model: string): ThinkingConfig | undefined {
  if (/^gemini-2\.5-flash/.test(model)) return { thinkingBudget: 1024 };
  if (/^gemini-2\.5-pro/.test(model)) return { thinkingBudget: 2048 };
  if (/^gemini-[3-9]/.test(model)) return { thinkingLevel: ThinkingLevel.LOW };
  return undefined;
}

function client() {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) throw new GeminiError("GEMINI_API_KEY is not set");
  return new GoogleGenAI({ apiKey });
}

/** Total time we allow Gemini (uploads + retries), so the route stays under Vercel's 300 s. */
export const GEMINI_BUDGET_MS = 250_000;

async function generateJson(
  ai: GoogleGenAI,
  contents: Parameters<GoogleGenAI["models"]["generateContent"]>[0]["contents"],
  schema: Schema,
  deadline: number,
) {
  const res = await withRetry(
    () =>
      ai.models.generateContent({
      model: geminiModel(),
      contents,
      config: {
        responseMimeType: "application/json",
        responseSchema: schema,
        temperature: 0,
        maxOutputTokens: 65_536,
        thinkingConfig: thinkingFor(geminiModel()),
        // Each attempt only gets the time left in the overall budget.
        httpOptions: { timeout: Math.max(15_000, deadline - Date.now()) },
      },
    }),
    { deadline },
  );
  const text = res.text;
  if (!text) {
    const reason = res.candidates?.[0]?.finishReason;
    throw new GeminiError(`Gemini returned no text${reason ? ` (finish reason: ${reason})` : ""}`);
  }
  if (res.candidates?.[0]?.finishReason === "MAX_TOKENS") {
    throw new GeminiError("Gemini's answer was cut off (too long). Try splitting the PDF.");
  }
  return text;
}

/** Upload a PDF through the Files API and parse it. */
export async function parsePdfWithGemini(
  data: Uint8Array,
  filename: string,
  ctx: ParseContext,
  kind: "full" | "single",
  pageCount?: number,
) {
  const ai = client();
  const deadline = Date.now() + GEMINI_BUDGET_MS;
  const uploaded = await withRetry(
    () =>
      ai.files.upload({
        file: new Blob([Buffer.from(data)], { type: "application/pdf" }),
        config: { mimeType: "application/pdf", displayName: filename.slice(0, 100) },
      }),
    { deadline },
  );
  try {
    // PDFs are usually ACTIVE immediately, but wait if Google is still processing.
    let file = uploaded;
    for (let i = 0; i < 30 && file.state === "PROCESSING" && file.name; i++) {
      await sleep(2000);
      file = await ai.files.get({ name: file.name });
    }
    if (file.state === "FAILED") throw new GeminiError("Gemini could not process the uploaded PDF");
    if (!file.uri) throw new GeminiError("Gemini upload returned no file URI");
    const text = await generateJson(
      ai,
      [createPartFromUri(file.uri, file.mimeType ?? "application/pdf"), kind === "full" ? fullEditionPrompt(ctx) : singleArticlePrompt(ctx)],
      kind === "full" ? fullEditionSchema : singleArticleSchema,
      deadline,
    );
    return mapGeminiResponse(text, { single: kind === "single", pageCount });
  } finally {
    if (uploaded.name) await ai.files.delete({ name: uploaded.name }).catch(() => {});
  }
}

/** Parse a Word document's extracted text (one article). */
export async function parseTextWithGemini(text: string, ctx: ParseContext) {
  const ai = client();
  const out = await generateJson(
    ai,
    `${singleArticlePrompt(ctx)}\n\nThe document text follows between the markers.\n<<<DOCUMENT\n${text}\nDOCUMENT>>>`,
    singleArticleSchema,
    Date.now() + GEMINI_BUDGET_MS,
  );
  return mapGeminiResponse(out, { single: true });
}
