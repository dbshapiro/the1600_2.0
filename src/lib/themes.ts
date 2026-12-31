import { z } from "zod";
import { FONT_NAME } from "./fonts/faces";

/**
 * The rules for a theme: a name, six colors and three fonts. Used by the
 * Appearance editor's server actions and when restoring a backup.
 */

const color = z
  .string()
  .regex(/^#[0-9a-f]{6}$/i, "Colors must be 6-digit hex values like #1a2b3c")
  .toLowerCase();
// This only says the name is safe to put in a <style> tag. Whether the site HAS
// the font is up to the database: save with saveWithFonts() in src/lib/fonts/library.ts.
const font = z.string().regex(FONT_NAME, "Unknown font");

export const themeShape = {
  colorPrimary: color,
  colorAccent: color,
  colorBg: color,
  colorText: color,
  colorMuted: color,
  colorBorder: color,
  headingFont: font,
  bodyFont: font,
  uiFont: font,
};

export type ThemeValues = z.infer<z.ZodObject<typeof themeShape>>;

export const THEME_NAME_MAX = 60;

export const themeName = z
  .string()
  .transform((s) => s.normalize("NFC").replace(/[\s\p{Cc}]+/gu, " ").trim())
  .pipe(
    z
      .string()
      // At least one character you can see: not just spaces or invisible ones.
      .regex(/[\p{L}\p{N}\p{P}\p{S}]/u, "Give the theme a name.")
      .max(THEME_NAME_MAX, `Theme names can be up to ${THEME_NAME_MAX} characters.`),
  );

/** Two names with the same key count as the same name ("Navy" and "navy"). */
export const themeNameKey = (name: string) => name.toLowerCase();

/** What "Reset to defaults" uses. Same values as the column defaults in prisma/schema.prisma (SiteSettings). */
export const DEFAULT_THEME: ThemeValues = {
  colorPrimary: "#111111",
  colorAccent: "#8b1a1a",
  colorBg: "#ffffff",
  colorText: "#222222",
  colorMuted: "#666666",
  colorBorder: "#dddddd",
  headingFont: "Playfair Display",
  bodyFont: "Source Serif 4",
  uiFont: "Inter",
};
