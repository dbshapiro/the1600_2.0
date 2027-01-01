import "server-only";
import { generateHTML } from "@tiptap/html/server";
import type { JSONContent } from "@tiptap/core";
import type { FieldDefinition } from "@/generated/prisma/client";
import type { ArticleWithRelations } from "@/lib/queries";
import { richTextExtensions } from "@/lib/richtext";
import { articlePathFor } from "@/lib/urls";
import { docToPlainText, escapeHtml } from "./text";
import type { ArticleRecord, RichText } from "./types";

export function richText(doc: unknown): RichText {
  if (!doc || typeof doc !== "object") return { html: "", text: "", doc: null };
  const text = docToPlainText(doc);
  let html: string;
  try {
    html = generateHTML(doc as JSONContent, richTextExtensions);
  } catch {
    // The website shows nothing for a document it can't render. A backup must
    // not lose the words, so fall back to plain paragraphs.
    html = text.split(/\n{2,}/).map((p) => `<p>${escapeHtml(p)}</p>`).join("");
  }
  return { html: text || /<img|<hr/.test(html) ? html : "", text, doc };
}

/** Turn a database article into the plain object that every export format is made from. */
export function toRecord(
  a: ArticleWithRelations,
  fields: FieldDefinition[],
  media: Map<string, { url: string; alt: string }>,
  fileFor: (url: string) => string | null,
): ArticleRecord {
  const values = (a.customValues ?? {}) as Record<string, unknown>;
  return {
    id: a.id,
    slug: a.slug,
    path: articlePathFor(a),
    status: a.status,
    title: a.title,
    subtitle: a.subtitle,
    publishedAt: a.publishedAt?.toISOString() ?? null,
    showDate: a.showDate,
    createdAt: a.createdAt.toISOString(),
    updatedAt: a.updatedAt.toISOString(),
    edition: a.edition && { id: a.edition.id, slug: a.edition.slug, label: a.edition.label },
    categories: a.categories.map(({ category: c }) => ({ id: c.id, slug: c.slug, name: c.name, type: c.type })),
    writers: a.writers.map(({ writer: w }) => ({ id: w.id, slug: w.slug, name: w.name })),
    image: a.image && { id: a.image.id, url: a.image.url, file: fileFor(a.image.url) },
    imageCaption: a.imageCaption,
    imageAttribution: a.imageAttribution,
    body: richText(a.body),
    citations: richText(a.citations),
    embedHtml: a.embedHtml,
    customFields: fields
      .filter((f) => !f.builtIn && values[f.key] !== undefined && values[f.key] !== null && values[f.key] !== "")
      .map((f) => ({ key: f.key, label: f.label, type: f.type, value: values[f.key], ...customFieldText(f.type, values[f.key], media) })),
  };
}

function customFieldText(type: string, value: unknown, media: Map<string, { url: string; alt: string }>) {
  if (type === "RICHTEXT") {
    const { html, text } = richText(value);
    return { html, text };
  }
  if (type === "IMAGE") {
    const m = media.get(String(value));
    return m ? { html: `<img src="${escapeHtml(m.url)}" alt="${escapeHtml(m.alt)}">`, text: `[Photo${m.alt ? `: ${m.alt}` : ""}]` } : { html: "", text: "" };
  }
  const text = String(value);
  const safe = escapeHtml(text);
  if (type === "URL" && /^(https?:|mailto:)/i.test(text)) return { html: `<a href="${safe}">${safe}</a>`, text };
  return { html: safe.replace(/\n/g, "<br>"), text };
}
