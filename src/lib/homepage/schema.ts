import { z } from "zod";
import { designInfo, mayHold, PAGE_BLOCK_TYPES, type DesignId } from "./designs";
import { GRID_COLUMNS, MAX_BLOCK_ROWS, MAX_BLOCKS, type HomepageBlock, type HomepageLayoutData } from "./types";

/**
 * Runtime validation for layout JSON. TypeScript types vanish at runtime, and
 * server actions can be called with any payload, so every save goes through
 * these schemas. `z.object` also strips unknown keys, which keeps junk out of
 * the database.
 */

// Kept in types.ts so the editor can use it without loading zod in the browser.
export { MAX_BLOCKS };

const blockId = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9_-]+$/, "Invalid block id");

const position = {
  x: z.number().int().min(0).max(GRID_COLUMNS - 1),
  y: z.number().int().min(0).max(10_000),
  w: z.number().int().min(1).max(GRID_COLUMNS),
  h: z.number().int().min(1).max(MAX_BLOCK_ROWS),
};

/** Only same-site paths ("/category/news") or http(s) URLs; blocks `javascript:` links. */
const href = z
  .string()
  .max(500)
  .refine((v) => v === "" || /^\/(?!\/)/.test(v) || /^https?:\/\//i.test(v), {
    message: "Links must start with / or http(s)://",
  });

const align = z.enum(["left", "center", "right"]).optional();

const articleBlock = z.object({
  id: blockId,
  type: z.literal("article"),
  articleId: z.string().min(1).max(64),
  show: z.object({
    title: z.boolean(),
    subtitle: z.boolean(),
    byline: z.boolean(),
    image: z.boolean(),
    kicker: z.boolean().optional(),
  }),
  size: z.enum(["sm", "md", "lg", "xl"]).optional(),
  imagePosition: z.enum(["top", "left", "right"]).optional(),
  ...position,
});

const headingBlock = z.object({
  id: blockId,
  type: z.literal("heading"),
  text: z.string().max(200),
  href: href.optional(),
  align,
  ...position,
});

const dividerBlock = z.object({
  id: blockId,
  type: z.literal("divider"),
  style: z.enum(["thin", "thick", "double"]).optional(),
  ...position,
});

const textBlock = z.object({
  id: blockId,
  type: z.literal("text"),
  text: z.string().max(5000),
  align,
  ...position,
});

const siteBlock = z.object({
  id: blockId,
  type: z.enum(["logo", "name", "tagline", "edition", "menu", "sections", "footerText", "adminLink"]),
  align,
  size: z.enum(["sm", "md", "lg", "xl"]).optional(),
  ...position,
});

const pageBlock = z.object({
  id: blockId,
  type: z.enum(PAGE_BLOCK_TYPES),
  align,
  size: z.enum(["sm", "md", "lg", "xl"]).optional(),
  field: z.string().min(1).max(100).optional(),
  ...position,
});

export const blockSchema = z
  .discriminatedUnion("type", [articleBlock, headingBlock, dividerBlock, textBlock, siteBlock, pageBlock])
  .refine((b) => b.x + b.w <= GRID_COLUMNS, { message: "Block extends past the right edge of the grid" });

export const layoutSchema = z
  .object({ blocks: z.array(blockSchema).max(MAX_BLOCKS) })
  .superRefine((layout, ctx) => {
    const seen = new Set<string>();
    for (const b of layout.blocks) {
      if (seen.has(b.id)) ctx.addIssue({ code: "custom", message: `Duplicate block id "${b.id}"` });
      seen.add(b.id);
    }
  });

// Compile-time check that the schema and the hand-written types agree.
type Parsed = z.infer<typeof layoutSchema>;
const _typesAgree: Parsed extends HomepageLayoutData ? true : false = true;
void _typesAgree;

export type LayoutCheck = { ok: true; layout: HomepageLayoutData } | { ok: false; error: string };

/** Strict validation for saves: the whole layout must be valid. */
export function checkLayout(json: unknown, design: DesignId = "home"): LayoutCheck {
  const r = layoutSchema.safeParse(json);
  if (r.success) {
    if (r.data.blocks.every((b) => mayHold(design, b))) return { ok: true, layout: r.data };
    return { ok: false, error: `Invalid layout: the ${designInfo(design).noun} can’t hold one of these blocks` };
  }
  const issue = r.error.issues[0];
  const where = issue?.path.length ? ` (at ${issue.path.join(".")})` : "";
  return { ok: false, error: `Invalid layout: ${issue?.message ?? "unknown error"}${where}` };
}

/**
 * Lenient reading for display: keep every block that is individually valid
 * and drop the rest, so one bad block can never break the front page.
 */
export function sanitizeLayout(json: unknown): HomepageLayoutData {
  const raw =
    json && typeof json === "object" && Array.isArray((json as { blocks?: unknown }).blocks)
      ? ((json as { blocks: unknown[] }).blocks)
      : [];
  const seen = new Set<string>();
  const blocks: HomepageBlock[] = [];
  for (const item of raw.slice(0, MAX_BLOCKS)) {
    const r = blockSchema.safeParse(item);
    if (r.success && !seen.has(r.data.id)) {
      seen.add(r.data.id);
      blocks.push(r.data);
    }
  }
  return { blocks };
}
