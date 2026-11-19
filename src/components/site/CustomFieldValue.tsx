import "server-only";
import type { FieldDefinition, Media } from "@/generated/prisma/client";
import { renderRichText } from "@/lib/richtext-server";
import { MediaImage } from "./MediaImage";
import { formatDate } from "./articles";

/** True when rendered rich-text HTML has no visible content (e.g. "<p></p>"). */
export function isEmptyHtml(html: string) {
  if (!html) return true;
  if (/<(img|iframe|hr)\b/i.test(html)) return false;
  return html.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim() === "";
}

/** Whether a stored custom value counts as "empty" (and so is skipped). */
export function isEmptyCustomValue(field: FieldDefinition, value: unknown, media: Map<string, Media>) {
  if (value === null || value === undefined) return true;
  switch (field.type) {
    case "RICHTEXT":
      return isEmptyHtml(renderRichText(value));
    case "IMAGE":
      return typeof value !== "string" || !media.has(value);
    case "URL":
      return safeUrl(value) === null;
    case "NUMBER":
      return value === "" || !Number.isFinite(Number(value));
    default:
      return String(value).trim() === "";
  }
}

/** Only http(s) URLs may become links. */
function safeUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const u = new URL(value.trim());
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Renders one custom (non-built-in) field value with its label. */
export function CustomFieldValue({
  field,
  value,
  media,
}: {
  field: FieldDefinition;
  value: unknown;
  media: Map<string, Media>;
}) {
  const label = <h2 className="mb-1 font-ui text-xs font-semibold tracking-[0.12em] text-muted uppercase">{field.label}</h2>;

  switch (field.type) {
    case "RICHTEXT":
      return (
        <section>
          {label}
          <div className="prose-article" dangerouslySetInnerHTML={{ __html: renderRichText(value) }} />
        </section>
      );
    case "IMAGE": {
      const m = media.get(String(value));
      if (!m) return null;
      return (
        <figure>
          <MediaImage media={m} className="h-auto w-full" />
          {m.alt && <figcaption className="mt-2 font-ui text-sm text-muted">{m.alt}</figcaption>}
        </figure>
      );
    }
    case "URL": {
      const href = safeUrl(value);
      if (!href) return null;
      return (
        <section className="font-ui text-sm">
          {label}
          <a href={href} target="_blank" rel="noopener noreferrer" className="break-all text-accent underline underline-offset-2">
            {href}
          </a>
        </section>
      );
    }
    case "NUMBER":
      return (
        <section className="font-ui text-sm">
          {label}
          <p>{Number(value).toLocaleString("en-US")}</p>
        </section>
      );
    case "DATE": {
      const raw = String(value);
      // "YYYY-MM-DD" is parsed as UTC midnight; formatDate also uses UTC, so no off-by-one.
      const pretty = formatDate(raw) || raw;
      return (
        <section className="font-ui text-sm">
          {label}
          <p>{pretty}</p>
        </section>
      );
    }
    case "LONGTEXT":
      return (
        <section>
          {label}
          <p className="font-body text-lg leading-relaxed whitespace-pre-line">{String(value)}</p>
        </section>
      );
    default:
      return (
        <section>
          {label}
          <p className="font-body text-lg whitespace-pre-line">{String(value)}</p>
        </section>
      );
  }
}
