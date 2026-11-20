import { describe, expect, it } from "vitest";
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { decryptSecret, encryptSecret, encryptionSecret } from "./crypto";
import { activeProvider, keyContext, resolveSettings, toPublic, type StoredSettings } from "./config";
import { toStrictSchema, type JsonSchema } from "./schema";
import { extractJson } from "./json";
import { AiError, friendlyError, retryDelayMs, withRetry } from "./errors";
import { planSchema } from "@/lib/import/organize";

const SECRET = "a".repeat(40);
const OTHER = "b".repeat(40);

describe("API key encryption", () => {
  it("round-trips and never stores the plain text", () => {
    const enc = encryptSecret("sk-test-123456789", "ai:openai", SECRET);
    expect(enc.startsWith("v1:")).toBe(true);
    expect(enc).not.toContain("sk-test");
    expect(decryptSecret(enc, "ai:openai", SECRET)).toBe("sk-test-123456789");
    // random IV: same input encrypts differently each time
    expect(encryptSecret("sk-test-123456789", "ai:openai", SECRET)).not.toBe(enc);
  });

  it("detects tampering", () => {
    const enc = encryptSecret("sk-test-123456789", "ai:openai", SECRET);
    const buf = Buffer.from(enc.slice(3), "base64url");
    buf[buf.length - 1] ^= 1; // flip one bit of the ciphertext
    expect(decryptSecret(`v1:${buf.toString("base64url")}`, "ai:openai", SECRET)).toBeNull();
    expect(decryptSecret("v1:garbage", "ai:openai", SECRET)).toBeNull();
    expect(decryptSecret("not-even-versioned", "ai:openai", SECRET)).toBeNull();
  });

  it("returns null (not a crash) with the wrong secret or for another provider's slot", () => {
    const enc = encryptSecret("sk-test-123456789", "ai:openai", SECRET);
    expect(decryptSecret(enc, "ai:openai", OTHER)).toBeNull();
    expect(decryptSecret(enc, "ai:anthropic", SECRET)).toBeNull();
  });

  it("prefers SETTINGS_ENCRYPTION_KEY, falls back to SESSION_SECRET, refuses short secrets", () => {
    expect(encryptionSecret({ SETTINGS_ENCRYPTION_KEY: OTHER, SESSION_SECRET: SECRET })).toBe(OTHER);
    expect(encryptionSecret({ SESSION_SECRET: SECRET })).toBe(SECRET);
    expect(() => encryptionSecret({ SESSION_SECRET: "short" })).toThrow(/at least 32/);
  });
});

describe("settings resolution", () => {
  const decrypt = (s: string, ctx: string) => decryptSecret(s, ctx, SECRET);
  const row = (provider: string, providers: unknown): StoredSettings => ({ provider, providers });

  it("uses only the environment when nothing is saved (old setups keep working)", () => {
    const s = resolveSettings(null, { GEMINI_API_KEY: "AIza-env-key-0000wxyz", GEMINI_MODEL: "gemini-2.5-pro" }, decrypt);
    expect(s.provider).toBe("gemini");
    expect(s.providers.gemini).toMatchObject({ apiKey: "AIza-env-key-0000wxyz", keyFrom: "env", model: "gemini-2.5-pro", modelFrom: "env", ready: true });
    expect(resolveSettings(null, {}, decrypt).provider).toBe("none");
    expect(resolveSettings(null, { AI_PROVIDER: "claude", ANTHROPIC_API_KEY: "sk-ant-envkey-1234" }, decrypt).provider).toBe("anthropic");
    const local = resolveSettings(null, { AI_PROVIDER: "local", LOCAL_AI_BASE_URL: "http://gpu:11434/v1", LOCAL_AI_MODEL: "qwen2.5:7b" }, decrypt);
    expect(activeProvider(local)).toMatchObject({ id: "local", baseUrl: "http://gpu:11434/v1", model: "qwen2.5:7b", apiKey: null, ready: true });
  });

  it("lets database values win over the environment", () => {
    const s = resolveSettings(
      row("anthropic", { anthropic: { apiKey: encryptSecret("sk-ant-db-key-abcd", keyContext("anthropic"), SECRET), model: "claude-sonnet-5-5" } }),
      { AI_PROVIDER: "gemini", GEMINI_API_KEY: "AIza-env", ANTHROPIC_API_KEY: "sk-ant-env-key-zzzz", ANTHROPIC_MODEL: "claude-haiku-5-5" },
      decrypt,
    );
    expect(s.provider).toBe("anthropic");
    expect(s.providerFrom).toBe("db");
    expect(s.providers.anthropic).toMatchObject({ apiKey: "sk-ant-db-key-abcd", keyFrom: "db", model: "claude-sonnet-5-5", modelFrom: "db" });
  });

  it("keeps every provider's config when switching", () => {
    const providers = {
      gemini: { apiKey: encryptSecret("AIza-saved-gemini-key", keyContext("gemini"), SECRET), model: "gemini-2.5-flash" },
      openai: { apiKey: encryptSecret("sk-saved-openai-key", keyContext("openai"), SECRET) },
    };
    const onOpenai = resolveSettings(row("openai", providers), {}, decrypt);
    const backToGemini = resolveSettings(row("gemini", providers), {}, decrypt);
    expect(activeProvider(onOpenai)?.id).toBe("openai");
    expect(onOpenai.providers.gemini.apiKey).toBe("AIza-saved-gemini-key");
    expect(activeProvider(backToGemini)?.apiKey).toBe("AIza-saved-gemini-key");
    expect(resolveSettings(row("none", providers), {}, decrypt).providers.openai.ready).toBe(true);
    expect(activeProvider(resolveSettings(row("none", providers), {}, decrypt))).toBeNull();
  });

  it("flags a key that can't be decrypted any more (secret rotated) instead of crashing", () => {
    const stored = row("openai", { openai: { apiKey: encryptSecret("sk-old-secret-key", keyContext("openai"), OTHER) } });
    const s = resolveSettings(stored, {}, decrypt);
    expect(s.providers.openai).toMatchObject({ keyUnreadable: true, apiKey: null, ready: false });
    expect(s.providers.openai.missing).toMatch(/re-enter/);
    expect(activeProvider(s)).toBeNull();
    // …and falls back to an env key if there is one.
    expect(resolveSettings(stored, { OPENAI_API_KEY: "sk-env-openai-1234" }, decrypt).providers.openai).toMatchObject({ keyFrom: "env", keyUnreadable: true, ready: true });
  });

  it("ignores junk in the JSON column and never exposes keys publicly", () => {
    const s = resolveSettings(row("bogus", { gemini: { model: 42 }, nope: {} }), { GEMINI_API_KEY: "AIza-env-key-0000wxyz" }, decrypt);
    expect(s.providers.gemini.modelFrom).toBe("default");
    const pub = toPublic(s);
    expect(JSON.stringify(pub)).not.toContain("AIza-env-key");
    expect(pub.providers.gemini).toMatchObject({ keySet: true, keyLast4: "wxyz", keyFrom: "env" });
  });

  it("uses timeouts from settings, then env", () => {
    expect(resolveSettings(row("local", { local: { timeoutSec: 1200 } }), {}, decrypt).providers.local.timeoutMs).toBe(1_200_000);
    expect(resolveSettings(null, { GEMINI_TIMEOUT_MS: "5000" }, decrypt).providers.gemini.timeoutMs).toBe(5000);
    expect(resolveSettings(null, { VERCEL: "1" }, decrypt).providers.openai.timeoutMs).toBe(270_000);
  });
});

describe("JSON schema adaptation for strict mode (OpenAI / Claude)", () => {
  function walk(s: JsonSchema, visit: (o: JsonSchema) => void) {
    visit(s);
    if (s.items) walk(s.items, visit);
    for (const v of Object.values(s.properties ?? {})) walk(v, visit);
  }

  it("makes every object closed with all properties required", () => {
    const strict = toStrictSchema(planSchema);
    let objects = 0;
    walk(strict, (o) => {
      if (o.type === "object") {
        objects++;
        expect(o.additionalProperties).toBe(false);
        expect(o.required).toEqual(Object.keys(o.properties ?? {}));
      }
    });
    expect(objects).toBe(5); // plan, article, body range, citations range, gap
  });

  it("turns optional properties into required-but-nullable and doesn't mutate the input", () => {
    const input: JsonSchema = {
      type: "object",
      properties: { a: { type: "string" }, b: { type: "string", enum: ["x", "y"] }, c: { type: "object", properties: { d: { type: "number" } } } },
      required: ["a"],
    };
    const copy = JSON.parse(JSON.stringify(input));
    const out = toStrictSchema(input);
    expect(out.required).toEqual(["a", "b", "c"]);
    expect(out.properties!.a.type).toBe("string");
    expect(out.properties!.b).toMatchObject({ type: ["string", "null"], enum: ["x", "y", null] });
    expect(out.properties!.c.type).toEqual(["object", "null"]);
    expect(out.properties!.c.properties!.d.type).toEqual(["number", "null"]);
    expect(input).toEqual(copy);
  });
});

describe("extracting JSON from local-model replies", () => {
  it("passes clean JSON through", () => {
    expect(extractJson(' {"a":1} ')).toBe('{"a":1}');
  });
  it("strips ```json fences", () => {
    expect(JSON.parse(extractJson('```json\n{"articles": []}\n```'))).toEqual({ articles: [] });
    expect(JSON.parse(extractJson('Sure!\n```\n{"ok": true}\n```\nHope that helps.'))).toEqual({ ok: true });
  });
  it("finds the outermost object in prose, even with braces inside strings", () => {
    const reply = 'Here is the plan: {"editionLine": "L1", "articles": [{"title": ["L2"], "attribution": "a } tricky { one"}]} Let me know!';
    expect(JSON.parse(extractJson(reply)).articles[0].attribution).toBe("a } tricky { one");
  });
  it("skips <think> blocks and broken fragments", () => {
    expect(JSON.parse(extractJson('<think>maybe {"no": </think>{"ok": true}'))).toEqual({ ok: true });
    expect(JSON.parse(extractJson('{not json} then {"ok": 1}'))).toEqual({ ok: 1 });
  });
  it("throws when there's no JSON", () => {
    expect(() => extractJson("I can't do that.")).toThrow(/didn't contain any JSON/);
  });
});

describe("friendly provider errors", () => {
  const headers = new Headers();
  it("maps Claude SDK errors", () => {
    expect(friendlyError("anthropic", new Anthropic.AuthenticationError(401, undefined, "invalid x-api-key", headers))).toMatchObject({ kind: "auth" });
    expect(friendlyError("anthropic", new Anthropic.NotFoundError(404, undefined, "model: nope", headers), { model: "nope" }).message).toMatch(/model “nope” isn't available/);
    expect(friendlyError("anthropic", new Anthropic.RateLimitError(429, undefined, "rate", headers))).toMatchObject({ kind: "rate_limit" });
    expect(friendlyError("anthropic", new Anthropic.InternalServerError(529, undefined, "overloaded_error", headers))).toMatchObject({ kind: "overloaded", status: 529 });
    expect(friendlyError("anthropic", new Anthropic.APIConnectionTimeoutError())).toMatchObject({ kind: "timeout" });
    expect(friendlyError("anthropic", new Anthropic.APIConnectionError({ message: "Connection error." }))).toMatchObject({ kind: "unreachable" });
  });
  it("maps OpenAI SDK errors", () => {
    expect(friendlyError("openai", new OpenAI.AuthenticationError(401, undefined, "Incorrect API key", headers)).message).toMatch(/OpenAI rejected the API key/);
    expect(friendlyError("openai", new OpenAI.NotFoundError(404, undefined, "model does not exist", headers), { model: "gpt-x" })).toMatchObject({ kind: "model" });
    expect(friendlyError("openai", new OpenAI.APIConnectionTimeoutError())).toMatchObject({ kind: "timeout" });
  });
  it("maps Gemini's 400 'API key not valid' and quota errors", () => {
    expect(friendlyError("gemini", Object.assign(new Error('{"error":{"code":400,"message":"API key not valid. Please pass a valid API key."}}'), { status: 400 }))).toMatchObject({ kind: "auth" });
    expect(friendlyError("gemini", new Error('{"error":{"code":429,"message":"Quota exceeded"}}')).message).toMatch(/free tier/);
  });
  it("says when the local server can't be reached, and never echoes keys", () => {
    const err = new TypeError("fetch failed", { cause: Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }) });
    expect(friendlyError("local", err, { baseUrl: "http://gpu:11434/v1" }).message).toMatch(/Can't reach the local AI server at http:\/\/gpu:11434\/v1/);
    const leaky = friendlyError("openai", Object.assign(new Error("bad key sk-proj-abcdefghijklmnop1234"), { status: 400 }));
    expect(leaky.message).not.toContain("abcdefghijklmnop");
  });
  it("passes AiErrors through unchanged", () => {
    const e = new AiError("cut off", "bad_output");
    expect(friendlyError("gemini", e)).toBe(e);
  });
});

describe("shared retry", () => {
  it("retries 429/5xx using the server's retry-after, then succeeds", async () => {
    let n = 0;
    const out = await withRetry(async () => {
      n++;
      if (n < 3) throw Object.assign(new Error("busy"), { status: n === 1 ? 429 : 503, headers: new Headers({ "retry-after": "0" }) });
      return "ok";
    });
    expect(out).toBe("ok");
    expect(n).toBe(3);
  });
  it("doesn't retry auth errors", async () => {
    let n = 0;
    await expect(
      withRetry(async () => {
        n++;
        throw Object.assign(new Error("no"), { status: 401 });
      }),
    ).rejects.toThrow("no");
    expect(n).toBe(1);
  });
  it("reads Gemini-style retry hints", () => {
    expect(retryDelayMs(new Error("Please retry in 37.2s."))).toBe(37_200);
    expect(retryDelayMs(new Error('"retryDelay": "12s"'))).toBe(12_000);
  });
});
