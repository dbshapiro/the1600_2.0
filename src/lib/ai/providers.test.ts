/**
 * Provider implementations, with the network mocked:
 *  - Claude and OpenAI: the SDK classes are replaced by fakes that record the request.
 *  - Local: a tiny OpenAI-compatible HTTP server started inside the test.
 * No real API calls are made.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";

const anthropicCalls: { params: Record<string, unknown>; opts: Record<string, unknown> }[] = [];
let anthropicReply: Record<string, unknown> = {};
vi.mock("@anthropic-ai/sdk", async (orig) => {
  const real = (await orig()) as { default: Record<string, unknown> };
  class FakeAnthropic {
    constructor(public cfg: Record<string, unknown>) {}
    beta = {
      messages: {
        stream: (params: Record<string, unknown>, opts: Record<string, unknown>) => {
          anthropicCalls.push({ params, opts });
          return { finalMessage: async () => anthropicReply };
        },
      },
    };
  }
  Object.assign(FakeAnthropic, real.default);
  return { ...real, default: FakeAnthropic };
});

const openaiCalls: Record<string, unknown>[] = [];
let openaiReply: unknown = {};
vi.mock("openai", async (orig) => {
  const real = (await orig()) as { default: Record<string, unknown> };
  class FakeOpenAI {
    constructor(public cfg: Record<string, unknown>) {}
    chat = {
      completions: {
        create: async (params: Record<string, unknown>) => {
          openaiCalls.push(params);
          if (openaiReply instanceof Error) throw openaiReply;
          return openaiReply;
        },
      },
    };
  }
  Object.assign(FakeOpenAI, real.default);
  return { ...real, default: FakeOpenAI };
});

import { generateStructured, testConnection } from "./generate";
import { normalizeBaseUrl } from "./providers/local";
import { organizeWithAi } from "./organize";
import { pingSchema } from "./schema";
import { resolveProvider } from "./config";
import { planSchema } from "@/lib/import/organize";

const req = { prompt: "hi", jsonSchema: planSchema, schemaName: "plan", timeoutMs: 10_000 };
const PLAN = { editionLine: "L1", articles: [{ title: ["L2"], subtitle: [], byline: [], caption: [], attribution: "", suggestedCategories: [], body: [{ from: "L3", to: "L4" }], paragraphStarts: [], citations: [], possibleGaps: [] }] };

describe("Claude provider (mocked SDK)", () => {
  it("sends a strict json_schema output_config, low effort, fallback, and returns the text", async () => {
    anthropicReply = { stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(PLAN) }] };
    const out = await generateStructured({ id: "anthropic", model: "claude-opus-5-5", apiKey: "sk-ant-test-1234", baseUrl: "" }, { ...req, system: "sys" });
    expect(JSON.parse(out)).toEqual(PLAN);
    const { params, opts } = anthropicCalls.at(-1)!;
    expect(params.model).toBe("claude-opus-5-5");
    expect(params.system).toBe("sys");
    const oc = params.output_config as { format: { type: string; schema: { additionalProperties: boolean } }; effort: string };
    expect(oc.format.type).toBe("json_schema");
    expect(oc.format.schema.additionalProperties).toBe(false);
    expect(oc.effort).toBe("low");
    expect(params.fallbacks).toBe("default");
    expect(params.betas).toEqual(["server-side-fallback-2026-07-01"]);
    expect(params).not.toHaveProperty("thinking");
    expect(typeof opts.timeout).toBe("number");
  });

  it("omits effort/fallback on older models and reports refusals / cut-offs clearly", async () => {
    anthropicReply = { stop_reason: "refusal", content: [] };
    await expect(generateStructured({ id: "anthropic", model: "claude-haiku-4-5", apiKey: "k-123456789", baseUrl: "" }, req)).rejects.toThrow(/declined/);
    const { params } = anthropicCalls.at(-1)!;
    expect((params.output_config as Record<string, unknown>).effort).toBeUndefined();
    expect(params.fallbacks).toBeUndefined();
    anthropicReply = { stop_reason: "max_tokens", content: [{ type: "text", text: "{" }] };
    await expect(generateStructured({ id: "anthropic", model: "claude-sonnet-5-5", apiKey: "k-123456789", baseUrl: "" }, req)).rejects.toThrow(/cut off/);
  });
});

describe("OpenAI provider (mocked SDK)", () => {
  it("uses strict json_schema response_format with an adapted schema", async () => {
    openaiReply = { choices: [{ finish_reason: "stop", message: { content: JSON.stringify(PLAN), refusal: null } }] };
    const out = await generateStructured({ id: "openai", model: "gpt-5-mini", apiKey: "sk-test-123456", baseUrl: "" }, req);
    expect(JSON.parse(out)).toEqual(PLAN);
    const p = openaiCalls.at(-1)! as { response_format: { type: string; json_schema: { strict: boolean; name: string; schema: { required: string[]; additionalProperties: boolean } } }; reasoning_effort?: string; temperature?: number };
    expect(p.response_format.type).toBe("json_schema");
    expect(p.response_format.json_schema.strict).toBe(true);
    expect(p.response_format.json_schema.name).toBe("plan");
    expect(p.response_format.json_schema.schema.additionalProperties).toBe(false);
    expect(p.reasoning_effort).toBe("low");
    expect(p.temperature).toBeUndefined();
  });

  it("maps a 401 to a friendly message without the key", async () => {
    const OpenAI = (await import("openai")).default;
    openaiReply = new OpenAI.AuthenticationError(401, undefined, "Incorrect API key provided: sk-test-1***3456", new Headers());
    const r = await testConnection({ id: "openai", model: "gpt-5-mini", apiKey: "sk-test-123456", baseUrl: "" }, 5_000);
    expect(r).toMatchObject({ ok: false, kind: "auth" });
    expect(JSON.stringify(r)).not.toContain("sk-test-123456");
  });
});

// ---------------- local OpenAI-compatible server ----------------

type Behaviour = "schema-ok-sse" | "reject-schema" | "prose-json" | "missing-model";
let behaviour: Behaviour = "schema-ok-sse";
const localBodies: Record<string, unknown>[] = [];
let server: http.Server;
let base = "";

function sse(res: http.ServerResponse, text: string) {
  res.writeHead(200, { "content-type": "text/event-stream" });
  // Split into a few chunks like a real streaming server.
  for (const piece of text.match(/[\s\S]{1,15}/g) ?? []) res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: piece } }] })}\n\n`);
  res.end("data: [DONE]\n\n");
}

beforeAll(async () => {
  server = http.createServer((rq, res) => {
    let raw = "";
    rq.on("data", (c) => (raw += c));
    rq.on("end", () => {
      const body = JSON.parse(raw || "{}");
      localBodies.push(body);
      if (rq.url !== "/v1/chat/completions") return res.writeHead(404).end("not found");
      const fmt = body.response_format?.type;
      if (behaviour === "missing-model") return res.writeHead(404, { "content-type": "application/json" }).end(JSON.stringify({ error: { message: `model "${body.model}" not found, try pulling it first` } }));
      if (behaviour === "reject-schema" && fmt === "json_schema") return res.writeHead(400).end(JSON.stringify({ error: { message: "response_format type json_schema is not supported" } }));
      if (behaviour === "prose-json") {
        res.writeHead(200, { "content-type": "application/json" });
        return res.end(JSON.stringify({ choices: [{ message: { content: 'Sure! Here you go:\n```json\n{"ok": true, "word": "hello"}\n```' } }] }));
      }
      sse(res, fmt === "json_object" ? '{"ok": true, "word": "hello"}' : "```json\n" + JSON.stringify(PLAN) + "\n```");
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

describe("local provider (mock OpenAI-compatible server)", () => {
  it("normalizes base URLs", () => {
    expect(normalizeBaseUrl("http://gpu:11434")).toBe("http://gpu:11434/v1");
    expect(normalizeBaseUrl("http://gpu:11434/v1/")).toBe("http://gpu:11434/v1");
    expect(normalizeBaseUrl("http://gpu:8000/openai/v1")).toBe("http://gpu:8000/openai/v1");
  });

  it("streams, strips fences, and organizes through the parsePlan gate", async () => {
    behaviour = "schema-ok-sse";
    const ai = resolveProvider("local", { baseUrl: base, model: "qwen2.5:7b", timeoutSec: 30 }, {}, () => null);
    expect(ai.ready).toBe(true);
    const units = [1, 2, 3, 4].map((n) => ({ id: `L${n}`, n, page: 1, text: `line ${n}`, size: 11, x: 0, y: n, bold: false }));
    const plan = await organizeWithAi(ai, units, { categories: [], writers: [] }, "single");
    expect(plan.articles[0].body).toEqual([{ from: "L3", to: "L4" }]);
    const sent = localBodies.at(-1)!;
    expect(sent.stream).toBe(true);
    expect((sent.response_format as { type: string }).type).toBe("json_schema");
  });

  it("falls back to json_object + schema-in-prompt when json_schema is rejected", async () => {
    behaviour = "reject-schema";
    localBodies.length = 0;
    const out = await generateStructured({ id: "local", model: "m", apiKey: null, baseUrl: base }, { prompt: "p", jsonSchema: pingSchema, timeoutMs: 10_000 });
    expect(JSON.parse(out)).toEqual({ ok: true, word: "hello" });
    expect(localBodies.map((b) => (b.response_format as { type?: string } | undefined)?.type)).toEqual(["json_schema", "json_object"]);
    const msgs = localBodies[1].messages as { content: string }[];
    expect(msgs.at(-1)!.content).toContain('"required":["ok","word"]');
  });

  it("handles a non-streaming reply with prose around the JSON (Test connection)", async () => {
    behaviour = "prose-json";
    const r = await testConnection({ id: "local", model: "m", apiKey: null, baseUrl: base }, 10_000);
    expect(r.ok).toBe(true);
  });

  it("explains a missing model and an unreachable server", async () => {
    behaviour = "missing-model";
    const r = await testConnection({ id: "local", model: "llama9:70b", apiKey: null, baseUrl: base }, 10_000);
    expect(r).toMatchObject({ ok: false, kind: "model" });
    expect(!r.ok && r.error).toMatch(/ollama pull llama9:70b/);

    const dead = await testConnection({ id: "local", model: "m", apiKey: null, baseUrl: "http://127.0.0.1:9/v1" }, 5_000);
    expect(dead).toMatchObject({ ok: false, kind: "unreachable" });
    expect(!dead.ok && dead.error).toMatch(/Can't reach the local AI server at http:\/\/127.0.0.1:9\/v1/);
  });

  it("rejects an answer that isn't a usable plan", async () => {
    behaviour = "prose-json"; // valid JSON, but no articles list
    const ai = resolveProvider("local", { baseUrl: base, model: "m" }, {}, () => null);
    const units = [{ id: "L1", n: 1, page: 1, text: "x", size: 11, x: 0, y: 0, bold: false }];
    await expect(organizeWithAi(ai, units, { categories: [], writers: [] }, "single")).rejects.toThrow(/couldn't be used: The AI's answer had no articles list/);
  });
});
