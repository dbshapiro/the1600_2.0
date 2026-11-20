/**
 * Getting a JSON object out of a model's reply. Cloud providers with
 * structured outputs return clean JSON, but local models often wrap it in
 * ```json fences or add a sentence before/after it.
 */

/** Returns the JSON text of the outermost object (or array) in `text`. Throws if there is none. */
export function extractJson(text: string): string {
  const t = text.trim().replace(/^﻿/, "");
  if (isJson(t)) return t;

  // ```json … ``` (or plain ``` … ```)
  const fence = t.match(/```(?:json|JSON)?\s*\n?([\s\S]*?)```/);
  if (fence && isJson(fence[1].trim())) return fence[1].trim();

  // Some reasoning models print <think>…</think> first.
  const withoutThink = t.replace(/<think>[\s\S]*?<\/think>/gi, "");

  // Scan for the first balanced {...} (or [...]) that parses, respecting strings.
  for (const open of ["{", "["]) {
    let from = withoutThink.indexOf(open);
    while (from >= 0) {
      const end = matchingClose(withoutThink, from);
      if (end > from) {
        const candidate = withoutThink.slice(from, end + 1);
        if (isJson(candidate)) return candidate;
      }
      from = withoutThink.indexOf(open, from + 1);
    }
  }
  throw new Error("The AI's answer didn't contain any JSON");
}

function isJson(s: string) {
  if (!s || (s[0] !== "{" && s[0] !== "[")) return false;
  try {
    JSON.parse(s);
    return true;
  } catch {
    return false;
  }
}

/** Index of the bracket closing the one at `start`, or -1. */
function matchingClose(s: string, start: number): number {
  const open = s[start];
  const close = open === "{" ? "}" : "]";
  let depth = 0;
  let inString = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inString) {
      if (c === "\\") i++;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') inString = true;
    else if (c === "{" || c === "[") depth++;
    else if (c === "}" || c === "]") {
      depth--;
      if (depth === 0) return c === close ? i : -1;
    }
  }
  return -1;
}
