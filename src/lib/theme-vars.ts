// No "server-only" here: the public site uses this on the server, and the
// Appearance preview uses it in the browser.
import { FONT_NAME } from "./fonts/faces";
import type { ThemeValues } from "./themes";

/** The CSS custom properties the site's styles read from (see globals.css). */
export function themeVars(s: ThemeValues): Record<`--${string}`, string> {
  return {
    "--c-primary": safeColor(s.colorPrimary),
    "--c-accent": safeColor(s.colorAccent),
    "--c-bg": safeColor(s.colorBg),
    "--c-text": safeColor(s.colorText),
    "--c-muted": safeColor(s.colorMuted),
    "--c-border": safeColor(s.colorBorder),
    "--f-heading": safeFont(s.headingFont, "Georgia, serif"),
    "--f-body": safeFont(s.bodyFont, "Georgia, serif"),
    "--f-ui": safeFont(s.uiFont, "system-ui, sans-serif"),
  };
}

const safeFont = (f: string, fallback: string) => (FONT_NAME.test(f) ? `"${f}", ${fallback}` : fallback);

/** Only allow hex colors into the inline <style>, so settings can't inject CSS. */
const safeColor = (c: string) => (/^#[0-9a-fA-F]{3,8}$/.test(c) ? c : "#000000");
