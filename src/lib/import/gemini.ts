/**
 * Gemini client for the text-first import (see organize.ts for the approach).
 * We send numbered lines of text that our own code scraped from the PDF, and
 * Gemini's "structured output" (responseSchema) makes it answer with JSON that
 * only references those line numbers.
 *
 * withRetry handles the free tier's rate limits and overload errors.
 */
import { GoogleGenAI, ThinkingLevel, type Schema, type ThinkingConfig } from "@google/genai";
import { formatUnits, organizePrompt, parsePlan, planSchema, type Plan, type Unit } from "./organize";

export const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";

export function geminiConfigured() {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

export function geminiModel() {
  return process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
}

export type ParseContext = { categories: string[]; writers: string[] };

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

/**
 * Total time we allow Gemini per file (including retries). On Vercel a request
 * is killed at 300 s, so stay under that; locally there's no such limit and the
 * free tier can be very slow when busy, so wait much longer.
 * Override with GEMINI_TIMEOUT_MS.
 */
export function geminiBudgetMs() {
  const env = Number(process.env.GEMINI_TIMEOUT_MS);
  if (Number.isFinite(env) && env > 0) return env;
  return process.env.VERCEL ? 270_000 : 900_000;
}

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
        maxOutputTokens: 32_768,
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
    throw new GeminiError("Gemini's answer was cut off (too long). Try importing the pages as separate files.");
  }
  return text;
}

/**
 * Ask Gemini to organize numbered lines into articles. Returns line
 * references only; buildFromPlan() turns them into article text.
 */
export async function organizeWithGemini(units: Unit[], ctx: ParseContext, mode: "full" | "single", opts: { withPosition?: boolean } = {}): Promise<Plan> {
  if (!units.length) throw new GeminiError("No text could be extracted from this file");
  const ai = client();
  const deadline = Date.now() + geminiBudgetMs();
  const listing = formatUnits(units, opts.withPosition ?? true);
  const text = await generateJson(
    ai,
    `${organizePrompt(mode, ctx)}\n\nThe numbered lines follow between the markers.\n<<<LINES\n${listing}\nLINES>>>`,
    planSchema,
    deadline,
  );
  return parsePlan(text);
}
