import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { ALL_FONTS } from "@/lib/fonts";
import { deleteStoredFile } from "@/lib/import/files";
import { storeFile } from "@/lib/storage";
import builtin from "./builtin.json";
import { FontError, downloadFamily } from "./download";
import { designInfo, isDesignId, ownerOf } from "@/lib/homepage/designs";
import { sanitizeLayout } from "@/lib/homepage/schema";
import { fontsIn } from "@/lib/homepage/text-style";
import { FONT_NAME, facesToCss, isSafeFace, quoted, type FontFace } from "./faces";

/** The fonts this site has: the 28 built in, plus any added in Admin → Appearance (the Font table). */

type Tx = Prisma.TransactionClient;

const BUILT_IN = builtin as unknown as Record<string, FontFace[]>;
export const isBuiltIn = (family: string) => ALL_FONTS.includes(family);
/** Keeps the picker usable and backups small. */
export const MAX_ADDED_FONTS = 50;

export async function addedFontNames(tx: Tx = db): Promise<string[]> {
  return (await tx.font.findMany({ select: { family: true }, orderBy: { family: "asc" } })).map((f) => f.family);
}

export async function knownFonts(tx: Tx): Promise<Set<string>> {
  return new Set([...ALL_FONTS, ...(await addedFontNames(tx))]);
}

/** @font-face rules for these fonts. A name the site doesn't have is skipped, and the page uses its fallback font. */
export async function fontCss(families: string[]): Promise<string> {
  const names = [...new Set(families)];
  const others = names.filter((n) => !isBuiltIn(n) && FONT_NAME.test(n));
  const added = others.length ? await db.font.findMany({ where: { family: { in: others } } }) : [];
  return names
    .map((n) => facesToCss(n, isBuiltIn(n) ? BUILT_IN[n] : ((added.find((f) => f.family === n)?.faces ?? []) as unknown as FontFace[])))
    .filter(Boolean)
    .join("\n");
}

/**
 * Adding, removing and choosing fonts take turns, so a font can't be removed
 * at the same moment someone saves a design that uses it. Postgres holds the
 * lock (the number just names it) until the transaction ends.
 */
export const takeTurn = (tx: Tx) => tx.$executeRaw`SELECT pg_advisory_xact_lock(16001)`;

type FontChoice = { headingFont: string; bodyFont: string; uiFont: string };

/** Save something that uses these fonts. Throws FontError if the site doesn't have one of them. */
export async function saveWithFonts<T>(look: FontChoice, save: (tx: Tx) => Promise<T>): Promise<T> {
  return db.$transaction(async (tx) => {
    await takeTurn(tx);
    const known = await knownFonts(tx);
    const missing = [...new Set([look.headingFont, look.bodyFont, look.uiFont])].filter((f) => !known.has(f));
    if (missing.length) throw new FontError(`This site doesn’t have the font ${quoted(missing)}. Choose another, or add it first.`);
    return save(tx);
  });
}

/**
 * Where a font is used, in words. Anything new that stores a font name must be added here.
 * Not snapshots: one is made at every publish, so they would keep a font forever.
 */
async function usesOf(tx: Tx, family: string): Promise<string[]> {
  const where = { OR: [{ headingFont: family }, { bodyFont: family }, { uiFont: family }] };
  const live = await tx.siteSettings.count({ where });
  const themes = await tx.theme.findMany({ where, select: { name: true }, orderBy: { createdAt: "asc" } });
  const designs = (await tx.homepageLayout.findMany({ orderBy: { id: "asc" } }))
    .filter((d) => fontsIn(sanitizeLayout(d.draft), sanitizeLayout(d.published)).includes(family))
    .map(({ id }) => {
      if (!isDesignId(id)) return "a design";
      const owner = ownerOf(id);
      return `the ${owner ? `design made for one ${owner.kind}` : designInfo(id).noun} in the site editor`;
    });
  return [...(live ? ["the live site"] : []), ...themes.map((t) => `the theme “${t.name}”`), ...designs];
}

export async function addFont(family: string): Promise<{ added: boolean }> {
  if (!FONT_NAME.test(family)) throw new FontError("Font names only have letters, numbers and spaces.");
  const isHere = async (tx: Tx) => {
    const known = await knownFonts(tx);
    if (known.has(family)) return true;
    if (known.size >= ALL_FONTS.length + MAX_ADDED_FONTS) throw new FontError(`The site can hold ${MAX_ADDED_FONTS} added fonts. Remove one you don’t use first.`);
    return false;
  };
  if (await isHere(db)) return { added: false };

  const { faces, files } = await downloadFamily(family);
  // The database row comes last, so a font is listed only once all its files are stored.
  const stored = new Map<string, string>();
  let added = false;
  try {
    for (const [google, data] of files) stored.set(google, await storeFile(data, "font.woff2", "font/woff2", "fonts"));
    added = await db.$transaction(async (tx) => {
      await takeTurn(tx);
      if (await isHere(tx)) return false; // someone else added it while we were downloading
      const rows: FontFace[] = faces.map((f) => ({ ...f, url: stored.get(f.google)! }));
      if (rows.some((f) => !isSafeFace(f))) throw new Error("Storage gave back an unexpected file address");
      await tx.font.create({ data: { family, faces: rows } });
      return true;
    });
    return { added };
  } finally {
    if (!added) await Promise.all([...stored.values()].map(deleteStoredFile));
  }
}

export async function removeFont(family: string): Promise<void> {
  if (isBuiltIn(family)) throw new FontError("Fonts that come with the site can’t be removed.");
  const removed = await db.$transaction(async (tx) => {
    await takeTurn(tx);
    const uses = await usesOf(tx, family);
    if (uses.length) throw new FontError(`“${family}” is used by ${uses.join(" and ")}. Choose another font there and save, then remove this one.`);
    const font = await tx.font.findUnique({ where: { family } });
    if (font) await tx.font.delete({ where: { family } });
    return font;
  });
  const faces = (removed?.faces ?? []) as unknown as FontFace[];
  await Promise.all([...new Set(faces.map((f) => f.url))].map(deleteStoredFile));
}
