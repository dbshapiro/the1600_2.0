/**
 * Anthropic Claude via the official @anthropic-ai/sdk.
 *
 * Structured output: `output_config.format = { type: "json_schema", schema }`
 * constrains the reply to the schema (Claude requires every object to have
 * additionalProperties: false, so we send the strict version of the schema).
 *
 * Streaming + finalMessage(): the SDK recommends streaming for long inputs /
 * large max_tokens so the HTTP request doesn't hit a timeout; we just wait for
 * the complete message.
 *
 * Effort "low": on current Claude models thinking can't be switched off; the
 * effort level controls how much it thinks. This task is careful copying of
 * line numbers, not deep reasoning, so low is faster and cheaper.
 *
 * Server-side fallback ("fallbacks: default", beta): if a safety classifier
 * declines a request (rare false positives on e.g. news about weapons or
 * drugs), the API re-runs it on another Claude model instead of failing.
 */
import Anthropic from "@anthropic-ai/sdk";
import { AiError } from "../errors";
import { toStrictSchema } from "../schema";
import type { ProviderImpl } from "../types";

/** Models that accept output_config.effort. */
export const supportsEffort = (model: string) => /^claude-(opus|sonnet|haiku|fable|mythos)-([5-9]|4-[6-9])/.test(model);
/** Models that accept the "default" server-side fallback form. */
export const supportsFallback = (model: string) => /^claude-(opus-5|fable-5-1|sonnet-5-5|mythos-5-1)/.test(model);

export const callAnthropic: ProviderImpl = async (cfg, req, attempt) => {
  if (!cfg.apiKey) throw new AiError("No Claude API key is set.", "config");
  // Retries are done by our shared withRetry (deadline-aware), not the SDK.
  const client = new Anthropic({ apiKey: cfg.apiKey, maxRetries: 0 });
  const fallback = supportsFallback(cfg.model);
  const stream = client.beta.messages.stream(
    {
      model: cfg.model,
      max_tokens: req.maxOutputTokens ?? 32_000,
      ...(req.system ? { system: req.system } : {}),
      messages: [{ role: "user", content: req.prompt }],
      output_config: {
        format: { type: "json_schema", schema: toStrictSchema(req.jsonSchema) as Record<string, unknown> },
        ...(supportsEffort(cfg.model) ? { effort: "low" as const } : {}),
      },
      ...(fallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
    },
    { timeout: attempt.timeoutMs, signal: attempt.signal },
  );
  const msg = await stream.finalMessage();
  if (msg.stop_reason === "refusal") {
    throw new AiError("Claude declined to process this file (safety filter). Try another provider for this file, or the no-AI rules.", "bad_output");
  }
  if (msg.stop_reason === "max_tokens") {
    throw new AiError("Claude's answer was cut off (too long). Try importing the pages as separate files.", "bad_output");
  }
  const text = msg.content
    .filter((b) => b.type === "text")
    .map((b) => (b as { text: string }).text)
    .join("");
  if (!text.trim()) throw new AiError(`Claude returned no text (stop reason: ${msg.stop_reason ?? "unknown"})`, "bad_output");
  return text;
};
