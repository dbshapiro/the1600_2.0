/**
 * The one entry point for "ask the configured AI for JSON matching a schema".
 * Picks the provider implementation, applies the shared retry/backoff within
 * an overall deadline, and turns every failure into a friendly AiError.
 */
import { AiError, friendlyError, withRetry } from "./errors";
import { extractJson } from "./json";
import { pingSchema } from "./schema";
import { callLocal, normalizeBaseUrl } from "./providers/local";
import type { ProviderId } from "./providers";
import type { ProviderImpl, StructuredRequest } from "./types";

export type { StructuredRequest };

// Each company's library is big, so it's only loaded when that AI is really
// asked something. Pages that just show which AI is chosen stay quick.
export const IMPLS: Record<ProviderId, ProviderImpl> = {
  gemini: async (...args) => (await import("./providers/gemini")).callGemini(...args),
  anthropic: async (...args) => (await import("./providers/anthropic")).callAnthropic(...args),
  openai: async (...args) => (await import("./providers/openai")).callOpenAI(...args),
  local: callLocal,
};

export type ProviderTarget = { id: ProviderId; model: string; apiKey: string | null; baseUrl: string };

/** Returns the reply's JSON text (already validated to parse as JSON). */
export async function generateStructured(target: ProviderTarget, req: StructuredRequest, impls: Record<ProviderId, ProviderImpl> = IMPLS): Promise<string> {
  const deadline = Date.now() + req.timeoutMs;
  const outer = req.signal ?? new AbortController().signal;
  // For error messages: the URL we really call (local adds /v1 when missing).
  const ctx = { model: target.model, baseUrl: target.id === "local" ? normalizeBaseUrl(target.baseUrl) : undefined };
  try {
    const text = await withRetry(
      () => {
        const left = deadline - Date.now();
        if (left <= 1000) throw friendlyError(target.id, Object.assign(new Error("timed out"), { name: "TimeoutError" }), ctx);
        // Each attempt only gets the time left in the overall budget.
        return impls[target.id](target, req, { timeoutMs: Math.max(5_000, left), signal: outer });
      },
      { deadline, signal: outer },
    );
    return extractJson(text);
  } catch (e) {
    if (e instanceof Error && e.message === "The AI's answer didn't contain any JSON") {
      throw new AiError(`${target.id === "local" ? "The local model" : "The AI"}'s answer wasn't valid JSON.`, "bad_output");
    }
    throw friendlyError(target.id, e, ctx);
  }
}

/** "Test connection": a tiny structured request. Never returns or logs the key. */
export async function testConnection(
  target: ProviderTarget,
  timeoutMs: number,
  impls?: Record<ProviderId, ProviderImpl>,
): Promise<{ ok: true; latencyMs: number; model: string } | { ok: false; error: string; kind: string }> {
  const started = Date.now();
  try {
    const json = await generateStructured(
      target,
      {
        prompt: 'This is a connection test. Reply with JSON: {"ok": true, "word": "hello"}.',
        jsonSchema: pingSchema,
        schemaName: "ping",
        timeoutMs,
        maxOutputTokens: 2_000,
      },
      impls,
    );
    const parsed = JSON.parse(json) as { ok?: unknown };
    if (parsed.ok !== true) return { ok: false, kind: "bad_output", error: "The model answered, but not with the expected JSON. It may not support structured output well." };
    return { ok: true, latencyMs: Date.now() - started, model: target.model };
  } catch (e) {
    const err = e instanceof AiError ? e : friendlyError(target.id, e, { model: target.model, baseUrl: target.baseUrl });
    return { ok: false, kind: err.kind, error: err.message };
  }
}
