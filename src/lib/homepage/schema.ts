import { z } from "zod";
import { COLOR_ROLES, THEME_COLORS, type ColorRole } from "./colors";
import { designInfo, isPageBlock, isSiteBlock, mayHold, PAGE_BLOCK_TYPES, type DesignId } from "./designs";
import { FONT_NAME } from "../fonts/faces";
import { isSafeLink } from "./rich";
import { MAX_SIZE, MIN_SIZE } from "./text-style";
import { canReword } from "./wording";
import { GRID_COLUMNS, MAX_BLOCK_ROWS, MAX_BLOCKS, MAX_HEADING, MAX_TEXT, MAX_WORDS, type HomepageBlock, type HomepageLayoutData } from "./types";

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

const color = z
  .object({ hex: z.string().regex(/^#[0-9a-f]{6}$/i, "Colors must look like #1a2b3c").toLowerCase(), theme: z.enum(THEME_COLORS).optional(), linked: z.boolean().optional() })
  .optional();
const colors = z.object(Object.fromEntries(COLOR_ROLES.map((r) => [r, color])) as Record<ColorRole, typeof color>).optional();

/** The name ends up in a style attribute, so it's strict. A font that's since been removed is fine: the page uses its spare. */
const font = z.string().regex(FONT_NAME, "That isn’t a font name").optional();
const textStyle = z
  .object({
    fonts: z.object({ heading: font, body: font, ui: font }).optional(),
    size: z.number().int().min(MIN_SIZE).max(MAX_SIZE).optional(),
    bold: z.boolean().optional(),
    italic: z.boolean().optional(),
  })
  .optional();
const marks = z
  .array(
    z
      .object({
        from: z.number().int().min(0).max(MAX_TEXT),
        to: z.number().int().min(1).max(MAX_TEXT),
        bold: z.boolean().optional(),
        italic: z.boolean().optional(),
        underline: z.boolean().optional(),
        href: z.string().refine(isSafeLink, "Links must be a web address, an email address or a page on this site").optional(),
      })
      .refine((m) => m.from < m.to),
  )
  .max(MAX_TEXT)
  .optional();

/** What every block has: a place on the grid, and maybe its own colors and text style. */
const position = {
  colors,
  textStyle,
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
  text: z.string().max(MAX_HEADING),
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
  text: z.string().max(MAX_TEXT),
  marks,
  align,
  ...position,
});

const siteBlock = z.object({
  id: blockId,
  type: z.enum(["logo", "name", "tagline", "edition", "menu", "sections", "footerText", "adminLink"]),
  align,
  text: z.string().max(MAX_WORDS).optional(),
  size: z.enum(["sm", "md", "lg", "xl"]).optional(),
  ...position,
});

const pageBlock = z.object({
  id: blockId,
  type: z.enum(PAGE_BLOCK_TYPES),
  align,
  text: z.string().max(MAX_WORDS).optional(),
  size: z.enum(["sm", "md", "lg", "xl"]).optional(),
  field: z.string().min(1).max(100).optional(),
  ...position,
});

export const blockSchema = z
  .discriminatedUnion("type", [articleBlock, headingBlock, dividerBlock, textBlock, siteBlock, pageBlock])
  .refine((b) => b.x + b.w <= GRID_COLUMNS, { message: "Block extends past the right edge of the grid" });

export const layoutSchema = z
  .object({ blocks: z.array(blockSchema).max(MAX_BLOCKS), colors })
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
    const reworded = r.data.blocks.find((b) => (isSiteBlock(b) || isPageBlock(b)) && b.text !== undefined && !canReword(design, b));
    if (reworded) return { ok: false, error: `Invalid layout: the words of one of these blocks can’t be changed on the ${designInfo(design).noun}` };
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
  const page = colors.safeParse((json as { colors?: unknown } | null)?.colors);
  return { blocks, ...(page.data && { colors: page.data }) };
}
