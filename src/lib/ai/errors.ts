/**
 * Errors and retries shared by every provider.
 *
 * Each provider SDK throws its own error classes; friendlyError() turns any of
 * them into an AiError with a message a site manager can act on ("the key was
 * rejected", "can't reach http://… — is the server running?"). Messages never
 * include API keys.
 */
import { PROVIDERS, type ProviderId } from "./providers";

export type AiErrorKind = "auth" | "model" | "rate_limit" | "overloaded" | "timeout" | "unreachable" | "bad_request" | "bad_output" | "config" | "other";

export class AiError extends Error {
  constructor(
    message: string,
    public readonly kind: AiErrorKind = "other",
    public readonly status?: number,
  ) {
    super(message);
    this.name = "AiError";
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** HTTP status from an SDK error (or a "code": 429 inside its message). */
export function errorStatus(e: unknown): number | undefined {
  if (e instanceof AiError) return e.status;
  const s = (e as { status?: unknown; code?: unknown })?.status ?? (e as { code?: unknown })?.code;
  if (typeof s === "number" && s >= 100 && s < 600) return s;
  const m = String((e as Error)?.message ?? "").match(/"code"\s*:\s*(\d{3})|\b(429|500|502|503|504|529)\b/);
  return m ? Number(m[1] ?? m[2]) : undefined;
}

/** How long the server asked us to wait: Retry-After header, or "retry in 37.2s" / "retryDelay": "37s" in the message. */
export function retryDelayMs(e: unknown): number | null {
  const headers = (e as { headers?: unknown })?.headers;
  const header =
    headers && typeof (headers as Headers).get === "function"
      ? (headers as Headers).get("retry-after")
      : headers && typeof headers === "object"
        ? ((headers as Record<string, string>)["retry-after"] ?? null)
        : null;
  if (header && Number.isFinite(Number(header))) return Math.ceil(Number(header) * 1000);
  const msg = String((e as Error)?.message ?? "");
  const m = msg.match(/retry(?:Delay)?["\s:]*(?:in\s*)?"?(\d+(?:\.\d+)?)s/i);
  return m ? Math.ceil(Number(m[1]) * 1000) : null;
}

export const RETRYABLE = new Set([429, 500, 502, 503, 504, 529]);

/**
 * Retry rate limits (429) and transient server errors (5xx, Anthropic's 529
 * "overloaded") with backoff. A 429 usually says how long to wait; we honour
 * that (capped). Never retries past `deadline` (epoch ms).
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  opts: { attempts?: number; maxWaitMs?: number; deadline?: number; signal?: AbortSignal; onRetry?: (msg: string) => void } = {},
): Promise<T> {
  const { attempts = 4, maxWaitMs = 65_000, deadline = Infinity } = opts;
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (e) {
      lastErr = e;
      if (opts.signal?.aborted) break;
      const status = errorStatus(e);
      if (status === undefined || !RETRYABLE.has(status) || i === attempts - 1) break;
      const wait = Math.min(maxWaitMs, retryDelayMs(e) ?? 2000 * 2 ** i + Math.random() * 500);
      // Not enough time left for another useful attempt → give up now.
      if (Date.now() + wait + 20_000 > deadline) break;
      opts.onRetry?.(`AI returned ${status}; retrying in ${Math.round(wait / 1000)}s`);
      await sleep(wait);
    }
  }
  throw lastErr;
}

function errName(e: unknown) {
  return String((e as { name?: unknown })?.name ?? (e as object)?.constructor?.name ?? "");
}

function causeCode(e: unknown): string {
  let cur: unknown = e;
  for (let i = 0; i < 5 && cur; i++) {
    const code = (cur as { code?: unknown }).code;
    if (typeof code === "string") return code;
    cur = (cur as { cause?: unknown }).cause;
  }
  return "";
}

/**
 * Map any provider/SDK/network error to a friendly AiError. `ctx.model` and
 * `ctx.baseUrl` are included in messages where they help.
 */
export function friendlyError(provider: ProviderId, e: unknown, ctx: { model?: string; baseUrl?: string } = {}): AiError {
  if (e instanceof AiError) return e;
  const info = PROVIDERS[provider];
  const name = info.label;
  const status = errorStatus(e);
  const raw = redact(String((e as Error)?.message ?? e)).slice(0, 300);
  const ename = errName(e);
  const code = causeCode(e);
  const where = ctx.baseUrl ? ` at ${ctx.baseUrl}` : "";

  // Timeouts / aborts (SDK timeout classes, fetch AbortError, our own deadline).
  if (/Timeout/i.test(ename) || ename === "AbortError" || /timed? ?out|aborted|abort/i.test(raw) || code === "ETIMEDOUT" || code === "UND_ERR_HEADERS_TIMEOUT") {
    if (status === undefined || status === 408 || status === 504) {
      return new AiError(
        provider === "local"
          ? `The local AI server${where} took too long to answer. Local models are slow — raise the timeout in AI settings, use a smaller model, or import single articles.`
          : `${name} took too long to answer. Try again, or import the pages as separate files.`,
        "timeout",
        status,
      );
    }
  }

  // Couldn't connect at all.
  if (
    status === undefined &&
    (/ConnectionError/.test(ename) || /ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ECONNRESET|EHOSTUNREACH|fetch failed|Connection error/i.test(`${code} ${raw}`))
  ) {
    return new AiError(
      provider === "local"
        ? `Can't reach the local AI server${where}. Is it running, and is the base URL right (it usually ends in /v1)?`
        : `Can't reach ${name} (${info.company}). Check the server's internet connection.`,
      "unreachable",
    );
  }

  if (status === 401 || status === 403 || (status === 400 && /api[ _-]?key|API_KEY_INVALID|credential/i.test(raw))) {
    return new AiError(
      provider === "local"
        ? `The local AI server${where} rejected the request (${status}). If it needs an API key, enter it in AI settings.`
        : `${name} rejected the API key (${status}). Re-enter it in Admin → AI settings.`,
      "auth",
      status,
    );
  }
  if (status === 404) {
    return new AiError(
      provider === "local"
        ? `The local AI server${where} doesn't have the model “${ctx.model ?? "?"}” (or the base URL is wrong). For Ollama, run \`ollama pull ${ctx.model ?? "<model>"}\`.`
        : `The ${name} model “${ctx.model ?? "?"}” isn't available for this API key. Pick a current model in AI settings.`,
      "model",
      404,
    );
  }
  if (status === 429) {
    return new AiError(
      provider === "gemini"
        ? "Gemini rate limit or daily quota reached (the free tier allows only a few requests per minute). Try again in a minute."
        : `${name} rate limit or quota reached. Try again in a minute${provider === "local" ? "" : ", or check the account's usage limits and billing"}.`,
      "rate_limit",
      429,
    );
  }
  if (status !== undefined && status >= 500) {
    return new AiError(`${name} is overloaded or having problems right now (${status}). Try again in a few minutes.`, "overloaded", status);
  }
  if (status === 402) {
    return new AiError(`${name} says the account has no credit left (402). Check billing.`, "auth", 402);
  }
  if (status === 400 && /model/i.test(raw) && /not (found|exist|supported)|invalid|unknown/i.test(raw)) {
    return new AiError(`The ${name} model “${ctx.model ?? "?"}” isn't available or doesn't support structured JSON output. Pick another model in AI settings.`, "model", 400);
  }
  if (status === 400) return new AiError(`${name} rejected the request (400): ${raw}`, "bad_request", 400);
  return new AiError(`${name} request failed${status ? ` (${status})` : ""}: ${raw}`, "other", status);
}

/** Never let something that looks like an API key into a message. */
export function redact(s: string) {
  return s.replace(/\b(sk-[A-Za-z0-9_-]{8,}|AIza[0-9A-Za-z_-]{20,}|[A-Za-z0-9_-]{32,})\b/g, "[redacted]");
}
