import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { DEFAULT_THEME } from "@/lib/themes";
import { MAX_FAMILY_BYTES } from "./download";
import { FONT_NAME, isSafeFace, isWoff2, type FontFace } from "./faces";
import { MAX_ADDED_FONTS, addedFontNames, isBuiltIn } from "./library";

/** Added fonts in backups: data/fonts.json plus their files. Used by src/lib/export. */

type FileFace = FontFace & { file: string | null };

export function fontRows(fonts: { family: string; faces: unknown; createdAt: Date }[], fileFor: (url: string) => string | null) {
  return fonts.map(({ family, createdAt, faces }) => ({
    family,
    createdAt,
    faces: (faces as FontFace[]).map((f): FileFace => ({ ...f, file: fileFor(f.url) })),
  }));
}

/** Where font files sit in a backup, and so where they're stored again. */
const FONT_FILE = /^uploads\/(?:blob\/)?fonts\/[A-Za-z0-9_-]+\.woff2$/;

export type CheckedFont = { family: string; createdAt: Date; faces: FileFace[]; files: Map<string, Uint8Array> };

/**
 * A backup may have been edited since it was made, so its fonts get the same
 * checks as downloaded ones. One bad file and the whole font is left out.
 */
export async function checkFonts(rows: unknown, read: (file: string) => Promise<Uint8Array | null>) {
  const good: CheckedFont[] = [];
  const notes: string[] = [];

  async function filesOf(faces: unknown): Promise<Map<string, Uint8Array> | null> {
    if (!Array.isArray(faces) || !faces.length || faces.length > 30) return null;
    const files = new Map<string, Uint8Array>();
    let bytes = 0;
    for (const f of faces) {
      const file = f?.file;
      if (!isSafeFace(f) || typeof file !== "string" || !FONT_FILE.test(file)) return null;
      if (files.has(file)) continue;
      const data = await read(file);
      if (!data || !isWoff2(data)) return null;
      bytes += data.byteLength;
      if (bytes > MAX_FAMILY_BYTES) return null;
      files.set(file, data);
    }
    return files;
  }

  for (const row of Array.isArray(rows) ? rows : []) {
    const family = row?.family;
    if (typeof family !== "string" || !FONT_NAME.test(family)) {
      notes.push("A font was left out, because its name isn’t valid.");
      continue;
    }
    if (isBuiltIn(family) || good.some((g) => g.family === family)) continue;
    const files = await filesOf(row.faces);
    if (!files) {
      notes.push(`The font “${family}” was left out, because its files are missing or damaged. You can add it again in Admin → Appearance.`);
      continue;
    }
    const when = new Date(row.createdAt);
    good.push({ family, createdAt: isNaN(+when) ? new Date() : when, faces: row.faces, files });
  }
  return { good, notes };
}

/** Add checked fonts this site doesn't have. `stored` says where each backup file now lives (empty when only looking). */
export async function restoreFonts(tx: Prisma.TransactionClient, fonts: CheckedFont[], stored: Map<string, string>, tally: (kind: string, isNew: boolean) => void, notes: string[]) {
  const have = new Set(await addedFontNames(tx));
  for (const { family, createdAt, faces } of fonts) {
    const isNew = !have.has(family);
    if (isNew && have.size >= MAX_ADDED_FONTS) {
      notes.push(`The font “${family}” was left out: the site can hold ${MAX_ADDED_FONTS} added fonts.`);
      continue;
    }
    tally("added font", isNew);
    if (!isNew) continue;
    have.add(family);
    const rows: FontFace[] = faces.map(({ style, weight, subset, range, google, url, file }) => ({ style, weight, subset, range, google, url: stored.get(file!) ?? url }));
    await tx.font.create({ data: { family, createdAt, faces: rows } });
  }
}

/** Swap any font this site doesn't have for the standard one, so a restored design can't point at nothing. */
export function withKnownFonts<T extends Record<string, unknown>>(design: T, known: Set<string>, notes: string[]): T {
  const copy: Record<string, unknown> = { ...design };
  for (const key of ["headingFont", "bodyFont", "uiFont"] as const) {
    const font = design?.[key];
    if (typeof font !== "string" || !FONT_NAME.test(font) || known.has(font)) continue; // names that aren't valid are refused elsewhere
    copy[key] = DEFAULT_THEME[key];
    const note = `This site doesn’t have the font “${font}”, so “${DEFAULT_THEME[key]}” is used instead.`;
    if (!notes.includes(note)) notes.push(note);
  }
  return copy as T;
}
