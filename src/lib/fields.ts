import type { FieldType } from "@/generated/prisma/enums";

/**
 * The built-in article fields. They're seeded into the FieldDefinition table
 * (builtIn = true) so the manager can drag them into any order alongside
 * custom fields. Their values live in real Article columns, not customValues.
 */
export const BUILT_IN_FIELDS: {
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
  helpText?: string;
}[] = [
  { key: "categories", label: "Categories", type: "CATEGORIES", helpText: "The first category is shown at the top of the article." },
  { key: "title", label: "Title", type: "TEXT", required: true },
  { key: "subtitle", label: "Subtitle", type: "TEXT" },
  { key: "writers", label: "Byline", type: "WRITERS", helpText: "Each writer links to their own page." },
  { key: "edition", label: "Edition", type: "EDITION" },
  { key: "image", label: "Image", type: "IMAGE", helpText: "PNG or JPEG." },
  { key: "imageCaption", label: "Image caption", type: "LONGTEXT" },
  { key: "imageAttribution", label: "Image attribution", type: "TEXT", helpText: "Photographer or source, e.g. “The Intercept”." },
  { key: "body", label: "Article body", type: "RICHTEXT", required: true },
  { key: "citations", label: "Citations", type: "RICHTEXT" },
  { key: "embedHtml", label: "Embed code (games)", type: "EMBED", helpText: "Paste HTML from a crossword or game site. Shown in a sandboxed frame." },
];

export const BUILT_IN_KEYS = new Set(BUILT_IN_FIELDS.map((f) => f.key));

/** Field types the manager may choose for custom fields. */
export const CUSTOM_FIELD_TYPES: { type: FieldType; label: string }[] = [
  { type: "TEXT", label: "Short text" },
  { type: "LONGTEXT", label: "Paragraph text" },
  { type: "RICHTEXT", label: "Rich text" },
  { type: "IMAGE", label: "Image" },
  { type: "URL", label: "Link" },
  { type: "NUMBER", label: "Number" },
  { type: "DATE", label: "Date" },
];
