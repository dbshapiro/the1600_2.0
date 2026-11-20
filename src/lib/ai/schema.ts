/**
 * Adapting the one plain JSON Schema (planSchema in import/organize.ts) to what
 * each provider accepts.
 */
import type { JsonSchema } from "@/lib/import/organize";

export type { JsonSchema };

/**
 * OpenAI "strict" structured outputs (and Claude's structured outputs) require
 * every object to list ALL of its properties in `required` and to set
 * `additionalProperties: false`. A property that was optional becomes
 * required-but-nullable, which means the same thing ("may be absent").
 * Returns a new schema; the input is not modified.
 */
export function toStrictSchema(schema: JsonSchema): JsonSchema {
  const out: JsonSchema = { ...schema };
  if (schema.items) out.items = toStrictSchema(schema.items);
  if (schema.properties) {
    const required = new Set(schema.required ?? []);
    const props: Record<string, JsonSchema> = {};
    for (const [k, v] of Object.entries(schema.properties)) {
      const strict = toStrictSchema(v);
      props[k] = required.has(k) ? strict : makeNullable(strict);
    }
    out.properties = props;
    out.required = Object.keys(props);
    out.additionalProperties = false;
  } else if (typeOf(schema).includes("object")) {
    out.properties = {};
    out.required = [];
    out.additionalProperties = false;
  }
  return out;
}

function typeOf(s: JsonSchema): string[] {
  return s.type === undefined ? [] : Array.isArray(s.type) ? s.type : [s.type];
}

function makeNullable(s: JsonSchema): JsonSchema {
  const t = typeOf(s);
  if (!t.length || t.includes("null")) return s;
  const out: JsonSchema = { ...s, type: [...t, "null"] };
  if (s.enum) out.enum = [...s.enum, null];
  return out;
}

/** A tiny schema for "Test connection". */
export const pingSchema: JsonSchema = {
  type: "object",
  properties: { ok: { type: "boolean" }, word: { type: "string" } },
  required: ["ok", "word"],
  additionalProperties: false,
};
