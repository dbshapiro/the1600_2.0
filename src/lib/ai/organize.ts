/**
 * The import's AI step, for any provider: send the numbered lines, get back a
 * plan made only of line IDs (see src/lib/import/organize.ts for the approach).
 */
import { formatUnits, organizePrompt, parsePlan, planSchema, type Plan, type Unit } from "@/lib/import/organize";
import { AiError } from "./errors";
import { generateStructured } from "./generate";
import type { ResolvedProvider } from "./config";

export type ParseContext = { categories: string[]; writers: string[] };

export async function organizeWithAi(
  ai: ResolvedProvider,
  units: Unit[],
  ctx: ParseContext,
  mode: "full" | "single",
  opts: { withPosition?: boolean; signal?: AbortSignal } = {},
): Promise<Plan> {
  if (!units.length) throw new AiError("No text could be extracted from this file", "config");
  const listing = formatUnits(units, opts.withPosition ?? true);
  const text = await generateStructured(ai, {
    prompt: `${organizePrompt(mode, ctx)}\n\nThe numbered lines follow between the markers.\n<<<LINES\n${listing}\nLINES>>>`,
    jsonSchema: planSchema,
    schemaName: "newspaper_plan",
    timeoutMs: ai.timeoutMs,
    signal: opts.signal,
  });
  try {
    return parsePlan(text);
  } catch (e) {
    throw new AiError(`The AI's answer couldn't be used: ${(e as Error).message}`, "bad_output");
  }
}
