// Shared (client + server) definitions for the Appearance editor.

import type { ThemeValues } from "@/lib/themes";

export type { ThemeValues };

/** A saved theme, as the editor needs it. */
export type SavedTheme = ThemeValues & { id: string; name: string };

export type AppearanceValues = ThemeValues & {
  siteName: string;
  tagline: string;
  footerText: string;
  logoId: string | null;
};

export const COLOR_FIELDS: { key: keyof ThemeValues; label: string; help: string }[] = [
  { key: "colorPrimary", label: "Primary", help: "Headlines, masthead, nav" },
  { key: "colorAccent", label: "Accent", help: "Section labels, highlights" },
  { key: "colorBg", label: "Background", help: "Page background" },
  { key: "colorText", label: "Text", help: "Article body text" },
  { key: "colorMuted", label: "Muted", help: "Subtitles, bylines, dates" },
  { key: "colorBorder", label: "Rules & borders", help: "Thin lines between stories" },
];

/** Accept "#abc", "abc", "#AABBCC" and return "#aabbcc", or null if not a color. */
export function normalizeHex(input: string): string | null {
  let v = input.trim().toLowerCase();
  if (!v.startsWith("#")) v = `#${v}`;
  if (/^#[0-9a-f]{3}$/.test(v)) v = `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`;
  return /^#[0-9a-f]{6}$/.test(v) ? v : null;
}

const THEME_KEYS = [...COLOR_FIELDS.map((f) => f.key), "headingFont", "bodyFont", "uiFont"] as const;

/** Only the colors and fonts, without a theme's name or the site's. */
export const themeValues = (v: ThemeValues) => Object.fromEntries(THEME_KEYS.map((k) => [k, v[k]])) as ThemeValues;

const sameLook = (a: ThemeValues, b: ThemeValues) => THEME_KEYS.every((k) => a[k].toLowerCase() === b[k].toLowerCase());

/**
 * Which theme to highlight for the colors and fonts showing. Themes can be
 * identical, so the one last clicked wins; if none was clicked and several
 * match, there's no telling which was meant, so none is.
 */
export function activeTheme<T extends SavedTheme>(themes: T[], values: ThemeValues, clickedId: string | null): T | null {
  const matches = themes.filter((t) => sameLook(t, values));
  return matches.find((t) => t.id === clickedId) ?? (matches.length === 1 ? matches[0] : null);
}

/** Client-side twin of googleFontsUrl() in src/lib/settings.ts (which is server-only). */
export function fontsHref(fonts: string[]) {
  const families = [...new Set(fonts.filter(Boolean))]
    .map((f) => `family=${encodeURIComponent(f).replace(/%20/g, "+")}:ital,wght@0,400;0,600;0,700;1,400`)
    .join("&");
  return `https://fonts.googleapis.com/css2?${families}&display=swap`;
}
