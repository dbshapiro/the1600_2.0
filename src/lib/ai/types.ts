import type { JsonSchema } from "./schema";

/** One request for JSON that matches `jsonSchema`. Every provider implements this. */
export type StructuredRequest = {
  system?: string;
  prompt: string;
  jsonSchema: JsonSchema;
  /** Short identifier some APIs want for the schema (letters, digits, _ and -). */
  schemaName?: string;
  /** Total time for this request including retries. */
  timeoutMs: number;
  signal?: AbortSignal;
  maxOutputTokens?: number;
};

/** What a provider implementation receives: the resolved settings it needs. */
export type ProviderCall = {
  model: string;
  apiKey: string | null;
  baseUrl: string;
};

/** One attempt (no retries — the caller retries). Resolves to JSON text. */
export type ProviderImpl = (cfg: ProviderCall, req: StructuredRequest, attempt: { timeoutMs: number; signal: AbortSignal }) => Promise<string>;
