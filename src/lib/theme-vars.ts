// No "server-only" here: the public site uses this on the server, and the
// Appearance preview uses it in the browser.
import { FONT_NAME } from "./fonts/faces";
import { THEME_COLORS, themeColors } from "./homepage/colors";
import type { ThemeValues } from "./themes";

/** The CSS custom properties the site's styles read from (see globals.css). */
export function themeVars(s: ThemeValues): Record<`--${string}`, string> {
  const colors = themeColors(s);
  return {
    // --c-… is the color in use, which a page or block can change for what's inside it.
    // --t-… is always the theme's, for colors linked to the theme (see homepage/colors.ts).
    ...Object.fromEntries(THEME_COLORS.flatMap((c) => [[`--c-${c}`, safeColor(colors[c])], [`--t-${c}`, safeColor(colors[c])]])),
    "--f-heading": safeFont(s.headingFont, "Georgia, serif"),
    "--f-body": safeFont(s.bodyFont, "Georgia, serif"),
    "--f-ui": safeFont(s.uiFont, "system-ui, sans-serif"),
  };
}

const safeFont = (f: string, fallback: string) => (FONT_NAME.test(f) ? `"${f}", ${fallback}` : fallback);

/** Only allow hex colors into the inline <style>, so settings can't inject CSS. */
const safeColor = (c: string) => (/^#[0-9a-fA-F]{3,8}$/.test(c) ? c : "#000000");
