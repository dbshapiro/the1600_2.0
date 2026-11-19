import StarterKit from "@tiptap/starter-kit";
import Image from "@tiptap/extension-image";
import type { JSONContent } from "@tiptap/core";

/**
 * Rich text (article body, citations) is stored as Tiptap JSON.
 * The same extension list must be used by the editor (admin) and the renderer
 * (public site), otherwise nodes the editor creates can't be rendered.
 * StarterKit v3 already includes Link.
 */
export const richTextExtensions = [
  StarterKit.configure({
    heading: { levels: [2, 3, 4] },
    link: { openOnClick: false, autolink: true, HTMLAttributes: { rel: "noopener noreferrer" } },
  }),
  Image,
];

export const EMPTY_DOC: JSONContent = { type: "doc", content: [{ type: "paragraph" }] };

/** Convert plain text (paragraphs separated by blank lines) to a Tiptap doc. */
export function textToDoc(text: string): JSONContent {
  const paras = text
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s*\n\s*/g, " ").trim())
    .filter(Boolean);
  if (!paras.length) return EMPTY_DOC;
  return {
    type: "doc",
    content: paras.map((p) => ({ type: "paragraph", content: [{ type: "text", text: p }] })),
  };
}

/** Flatten a Tiptap doc to plain text (for excerpts, search, etc.). */
export function docToText(doc: unknown): string {
  const out: string[] = [];
  const walk = (n: JSONContent) => {
    if (n.type === "text" && n.text) out.push(n.text);
    n.content?.forEach(walk);
    if (n.type === "paragraph" || n.type === "heading") out.push("\n\n");
  };
  if (doc && typeof doc === "object") walk(doc as JSONContent);
  return out.join("").replace(/\n{3,}/g, "\n\n").trim();
}

export function isDocEmpty(doc: unknown) {
  return docToText(doc).length === 0;
}
