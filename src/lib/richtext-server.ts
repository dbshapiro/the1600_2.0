import "server-only";
import { generateHTML } from "@tiptap/html/server";
import type { JSONContent } from "@tiptap/core";
import { richTextExtensions } from "./richtext";

/**
 * Render stored Tiptap JSON to HTML on the server. Only node/mark types known
 * to our extensions are emitted, so stored JSON can't inject arbitrary HTML.
 */
export function renderRichText(doc: unknown): string {
  if (!doc || typeof doc !== "object") return "";
  try {
    return generateHTML(doc as JSONContent, richTextExtensions);
  } catch {
    return "";
  }
}
