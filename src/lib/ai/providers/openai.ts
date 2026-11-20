/**
 * OpenAI via the official `openai` SDK, Chat Completions with Structured
 * Outputs: response_format { type: "json_schema", strict: true }. Strict mode
 * requires every property to be required and additionalProperties: false on
 * every object, so we send toStrictSchema(schema).
 */
import OpenAI from "openai";
import { AiError } from "../errors";
import { toStrictSchema } from "../schema";
import type { ProviderImpl } from "../types";

/** Reasoning models (gpt-5*, o-series) take reasoning_effort and reject a custom temperature. */
export const isReasoningModel = (model: string) => /^(gpt-5|o\d)/.test(model);

export const callOpenAI: ProviderImpl = async (cfg, req, attempt) => {
  if (!cfg.apiKey) throw new AiError("No OpenAI API key is set.", "config");
  const client = new OpenAI({ apiKey: cfg.apiKey, maxRetries: 0 });
  const reasoning = isReasoningModel(cfg.model);
  const res = await client.chat.completions.create(
    {
      model: cfg.model,
      messages: [...(req.system ? [{ role: "system" as const, content: req.system }] : []), { role: "user" as const, content: req.prompt }],
      response_format: {
        type: "json_schema",
        json_schema: { name: req.schemaName ?? "result", strict: true, schema: toStrictSchema(req.jsonSchema) as Record<string, unknown> },
      },
      max_completion_tokens: req.maxOutputTokens ?? 32_768,
      ...(reasoning ? { reasoning_effort: "low" as const } : { temperature: 0 }),
    },
    { timeout: attempt.timeoutMs, signal: attempt.signal },
  );
  const choice = res.choices[0];
  if (choice?.message?.refusal) throw new AiError(`OpenAI declined to process this file: ${choice.message.refusal.slice(0, 200)}`, "bad_output");
  if (choice?.finish_reason === "length") throw new AiError("OpenAI's answer was cut off (too long). Try importing the pages as separate files.", "bad_output");
  const text = choice?.message?.content;
  if (!text) throw new AiError(`OpenAI returned no text${choice?.finish_reason ? ` (finish reason: ${choice.finish_reason})` : ""}`, "bad_output");
  return text;
};
