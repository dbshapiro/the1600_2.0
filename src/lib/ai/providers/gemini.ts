/**
 * Google Gemini via the official @google/genai SDK. Structured output uses
 * `responseJsonSchema`, which takes plain JSON Schema directly.
 */
import { GoogleGenAI, ThinkingLevel, type ThinkingConfig } from "@google/genai";
import { AiError } from "../errors";
import type { ProviderImpl } from "../types";

/**
 * Splitting a newspaper is mostly careful copying, not reasoning. Default
 * "thinking" made a full edition take ~6 minutes on newer Flash models (over
 * Vercel's 300 s limit), so keep it low.
 */
export function thinkingFor(model: string): ThinkingConfig | undefined {
  if (/^gemini-2\.5-flash/.test(model)) return { thinkingBudget: 1024 };
  if (/^gemini-2\.5-pro/.test(model)) return { thinkingBudget: 2048 };
  if (/^gemini-[3-9]/.test(model)) return { thinkingLevel: ThinkingLevel.LOW };
  return undefined;
}

export const callGemini: ProviderImpl = async (cfg, req, attempt) => {
  if (!cfg.apiKey) throw new AiError("No Gemini API key is set.", "config");
  const ai = new GoogleGenAI({ apiKey: cfg.apiKey });
  const res = await ai.models.generateContent({
    model: cfg.model,
    contents: req.prompt,
    config: {
      systemInstruction: req.system,
      responseMimeType: "application/json",
      responseJsonSchema: req.jsonSchema,
      temperature: 0,
      maxOutputTokens: req.maxOutputTokens ?? 32_768,
      thinkingConfig: thinkingFor(cfg.model),
      abortSignal: attempt.signal,
      httpOptions: { timeout: attempt.timeoutMs },
    },
  });
  const text = res.text;
  const reason = res.candidates?.[0]?.finishReason;
  if (!text) throw new AiError(`Gemini returned no text${reason ? ` (finish reason: ${reason})` : ""}`, "bad_output");
  if (reason === "MAX_TOKENS") throw new AiError("Gemini's answer was cut off (too long). Try importing the pages as separate files.", "bad_output");
  return text;
};
