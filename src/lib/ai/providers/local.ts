/**
 * A model on the school's own server, through the OpenAI-compatible
 * /v1/chat/completions API that Ollama, vLLM, LM Studio and llama.cpp server
 * all offer.
 *
 * Servers differ in what they support, so we step down:
 *   1. response_format json_schema (strict)  — vLLM, LM Studio, recent Ollama
 *   2. response_format json_object + the schema pasted into the prompt
 *   3. no response_format, just the prompt
 * and always pull the JSON out of the reply (extractJson) because small models
 * like to wrap it in ```json fences or add a sentence.
 *
 * We stream the reply (stream: true). Local models can take many minutes, and
 * Node's fetch gives up if no response headers arrive within 5 minutes; with
 * streaming the headers arrive immediately.
 *
 * Plain fetch rather than the openai SDK: it gives us the exact status/body of
 * a rejected response_format so we can step down, and clearer "can't connect"
 * errors.
 */
import { AiError, redact } from "../errors";
import { extractJson } from "../json";
import { toStrictSchema } from "../schema";
import type { ProviderImpl, StructuredRequest } from "../types";

/** "http://host:11434" → "http://host:11434/v1"; trailing slashes removed. */
export function normalizeBaseUrl(raw: string): string {
  const s = raw.trim().replace(/\/+$/, "");
  if (!s) return s;
  try {
    const u = new URL(s);
    if (u.pathname === "" || u.pathname === "/") return `${s}/v1`;
  } catch {
    // leave it; fetch will report the bad URL
  }
  return s;
}

type Mode = "json_schema" | "json_object" | "plain";

function body(model: string, req: StructuredRequest, mode: Mode) {
  const schemaText = JSON.stringify(req.jsonSchema);
  const user =
    mode === "json_schema"
      ? req.prompt
      : `${req.prompt}\n\nAnswer with ONLY a JSON object (no explanation, no code fences) that matches this JSON Schema:\n${schemaText}`;
  return {
    model,
    stream: true,
    temperature: 0,
    max_tokens: req.maxOutputTokens ?? 32_768,
    messages: [...(req.system ? [{ role: "system", content: req.system }] : []), { role: "user", content: user }],
    ...(mode === "json_schema"
      ? { response_format: { type: "json_schema", json_schema: { name: req.schemaName ?? "result", strict: true, schema: toStrictSchema(req.jsonSchema) } } }
      : mode === "json_object"
        ? { response_format: { type: "json_object" } }
        : {}),
  };
}

class HttpError extends Error {
  constructor(
    public status: number,
    public bodyText: string,
  ) {
    super(`HTTP ${status}: ${redact(bodyText).slice(0, 300)}`);
  }
}

/** A 400/422 that complains about response_format means "this server doesn't support that mode". */
function rejectsFormat(e: unknown) {
  return e instanceof HttpError && (e.status === 400 || e.status === 422 || e.status === 501) && /response_format|json_schema|json_object|schema|format|grammar/i.test(e.bodyText);
}

async function readReply(res: Response): Promise<string> {
  const type = res.headers.get("content-type") ?? "";
  if (!type.includes("text/event-stream")) {
    // Server ignored stream: true and sent one JSON response.
    const json = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    return json.choices?.[0]?.message?.content ?? "";
  }
  let out = "";
  let buffer = "";
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  const handle = (line: string) => {
    const l = line.trim();
    if (!l.startsWith("data:")) return;
    const data = l.slice(5).trim();
    if (!data || data === "[DONE]") return;
    try {
      const chunk = JSON.parse(data) as { choices?: { delta?: { content?: string } }[]; error?: { message?: string } };
      if (chunk.error) throw new AiError(`The local AI server reported an error: ${chunk.error.message ?? "unknown"}`, "other");
      out += chunk.choices?.[0]?.delta?.content ?? "";
    } catch (e) {
      if (e instanceof AiError) throw e;
    }
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    lines.forEach(handle);
  }
  handle(buffer);
  return out;
}

export const callLocal: ProviderImpl = async (cfg, req, attempt) => {
  const base = normalizeBaseUrl(cfg.baseUrl);
  if (!base) throw new AiError("No local AI server base URL is set.", "config");
  const url = `${base}/chat/completions`;
  const signal = AbortSignal.any([attempt.signal, AbortSignal.timeout(attempt.timeoutMs)]);
  const headers: Record<string, string> = { "content-type": "application/json", accept: "text/event-stream, application/json" };
  if (cfg.apiKey) headers.authorization = `Bearer ${cfg.apiKey}`;

  let lastErr: unknown;
  for (const mode of ["json_schema", "json_object", "plain"] as const) {
    try {
      const res = await fetch(url, { method: "POST", headers, body: JSON.stringify(body(cfg.model, req, mode)), signal });
      if (!res.ok) throw new HttpError(res.status, await res.text().catch(() => ""));
      const text = await readReply(res);
      if (!text.trim()) throw new AiError("The local model returned an empty answer.", "bad_output");
      try {
        return extractJson(text);
      } catch {
        throw new AiError("The local model's answer wasn't valid JSON. Try a larger or instruction-tuned model.", "bad_output");
      }
    } catch (e) {
      lastErr = e;
      if (!rejectsFormat(e)) break;
    }
  }
  if (lastErr instanceof HttpError) throw Object.assign(new Error(lastErr.message), { status: lastErr.status });
  throw lastErr;
};
