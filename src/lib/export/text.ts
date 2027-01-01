import type { JSONContent } from "@tiptap/core";
import type { ArticleRecord, RenderContext } from "./types";

export const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Rich text as plain text that keeps lists, quotes and link addresses readable. */
export function docToPlainText(doc: unknown): string {
  return blocks((doc as JSONContent)?.content).join("\n\n").trim();
}

function blocks(nodes: JSONContent[] = []): string[] {
  return nodes.map(block).filter((s) => s.trim() !== "");
}

function block(n: JSONContent): string {
  switch (n.type) {
    case "bulletList":
      return (n.content ?? []).map((li) => listItem(li, "• ")).join("\n");
    case "orderedList":
      return (n.content ?? []).map((li, i) => listItem(li, `${Number(n.attrs?.start ?? 1) + i}. `)).join("\n");
    case "blockquote":
      return indent(blocks(n.content).join("\n\n"), "    ");
    case "horizontalRule":
      return "* * *";
    case "image":
      return `[Photo${n.attrs?.alt ? `: ${n.attrs.alt}` : ""}]`;
    case "paragraph":
    case "heading":
    case "codeBlock":
      return inline(n.content);
    default:
      // Unknown block from a future editor version: keep its words.
      return n.text ?? (n.content ? blocks(n.content).join("\n\n") : "");
  }
}

function listItem(li: JSONContent, marker: string): string {
  const pad = " ".repeat(marker.length);
  return marker + indent(blocks(li.content).join("\n"), pad).slice(pad.length);
}

const indent = (s: string, pad: string) => s.split("\n").map((l) => (l ? pad + l : l)).join("\n");

function inline(nodes: JSONContent[] = []): string {
  return nodes
    .map((n, i) => {
      if (n.type === "hardBreak") return "\n";
      if (n.type !== "text") return block(n);
      const href = linkOf(n);
      const text = n.text ?? "";
      // Bold inside a link splits it into several pieces: print the address once, after the last.
      return href && linkOf(nodes[i + 1]) !== href && !text.includes(href) ? `${text} (${href})` : text;
    })
    .join("");
}

const linkOf = (n?: JSONContent) => n?.marks?.find((m) => m.type === "link")?.attrs?.href as string | undefined;

/** One article as a .txt file. */
export function articleToText(a: ArticleRecord, ctx: RenderContext): string {
  const show = (key: string) => !ctx.hidden.has(key);
  const lines = (...xs: (string | false)[]) => xs.filter(Boolean).join("\n");
  const parts = [
    lines(a.title, show("subtitle") && a.subtitle),
    lines(
      show("writers") && byline(a),
      [ctx.siteName, a.edition?.label].filter(Boolean).join(", "),
      show("categories") && a.categories.map((c) => c.name).join(", "),
      statusLine(a),
    ),
    "-".repeat(60),
  ];
  if (a.image && show("image")) {
    const caption = [show("imageCaption") && a.imageCaption, show("imageAttribution") && a.imageAttribution].filter(Boolean).join(" / ");
    parts.push(`[Photo${caption ? `: ${caption}` : ""}]`);
  }
  if (show("body") && a.body.text) parts.push(a.body.text);
  if (show("embedHtml") && a.embedHtml.trim()) parts.push("[This page has an interactive game, which can't be shown as text.]");
  for (const f of a.customFields) if (show(f.key) && f.text) parts.push(`${f.label}: ${f.text}`);
  if (show("citations") && a.citations.text) parts.push(`CITATIONS\n\n${a.citations.text}`);
  return parts.join("\n\n") + "\n";
}

/** "By A, B and C" */
export function byline(a: ArticleRecord): string {
  const names = a.writers.map((w) => w.name);
  if (!names.length) return "";
  return "By " + (names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
}

/** "Published March 4, 2026" if the article shows its date, or a clear warning that this never went public. */
export function statusLine(a: ArticleRecord): string {
  if (a.status === "DRAFT") return "DRAFT (not published)";
  if (!a.showDate || !a.publishedAt) return "";
  return "Published " + new Date(a.publishedAt).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
}
