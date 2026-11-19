// Shared (client + server) definitions for the Appearance editor.

export type ThemeValues = {
  colorPrimary: string;
  colorAccent: string;
  colorBg: string;
  colorText: string;
  colorMuted: string;
  colorBorder: string;
  headingFont: string;
  bodyFont: string;
  uiFont: string;
};

export type AppearanceValues = ThemeValues & {
  siteName: string;
  tagline: string;
  footerText: string;
  logoId: string | null;
};

/** Same values as the column defaults in prisma/schema.prisma (SiteSettings). */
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

export const COLOR_FIELDS: { key: keyof ThemeValues; label: string; help: string }[] = [
  { key: "colorPrimary", label: "Primary", help: "Headlines, masthead, nav" },
  { key: "colorAccent", label: "Accent", help: "Section labels, highlights" },
  { key: "colorBg", label: "Background", help: "Page background" },
  { key: "colorText", label: "Text", help: "Article body text" },
  { key: "colorMuted", label: "Muted", help: "Subtitles, bylines, dates" },
  { key: "colorBorder", label: "Rules & borders", help: "Thin lines between stories" },
];

export const PRESETS: { name: string; theme: ThemeValues }[] = [
  {
    name: "Classic NYT",
    theme: {
      colorPrimary: "#121212",
      colorAccent: "#326891",
      colorBg: "#ffffff",
      colorText: "#222222",
      colorMuted: "#5a5a5a",
      colorBorder: "#dfdfdf",
      headingFont: "Old Standard TT",
      bodyFont: "Libre Baskerville",
      uiFont: "Libre Franklin",
    },
  },
  {
    name: "Crimson",
    theme: {
      colorPrimary: "#1a1a1a",
      colorAccent: "#8c1515",
      colorBg: "#ffffff",
      colorText: "#2e2d29",
      colorMuted: "#6b6b6b",
      colorBorder: "#e0dcd5",
      headingFont: "Source Serif 4",
      bodyFont: "Source Serif 4",
      uiFont: "Source Sans 3",
    },
  },
  {
    name: "Navy",
    theme: {
      colorPrimary: "#0b2545",
      colorAccent: "#c9a227",
      colorBg: "#fbfaf7",
      colorText: "#1f2933",
      colorMuted: "#5f6b7a",
      colorBorder: "#d9dde3",
      headingFont: "Playfair Display",
      bodyFont: "Merriweather",
      uiFont: "IBM Plex Sans",
    },
  },
  {
    name: "Modern sans",
    theme: {
      colorPrimary: "#111827",
      colorAccent: "#2563eb",
      colorBg: "#ffffff",
      colorText: "#1f2937",
      colorMuted: "#6b7280",
      colorBorder: "#e5e7eb",
      headingFont: "Archivo",
      bodyFont: "Inter",
      uiFont: "Inter",
    },
  },
  { name: "Default", theme: DEFAULT_THEME },
];

export const HEX_RE = /^#[0-9a-fA-F]{6}$/;

/** Accept "#abc", "abc", "#AABBCC" and return "#aabbcc", or null if not a color. */
export function normalizeHex(input: string): string | null {
  let v = input.trim().toLowerCase();
  if (!v.startsWith("#")) v = `#${v}`;
  if (/^#[0-9a-f]{3}$/.test(v)) v = `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`;
  return HEX_RE.test(v) ? v : null;
}

/** Client-side twin of googleFontsUrl() in src/lib/settings.ts (which is server-only). */
export function fontsHref(fonts: string[]) {
  const families = [...new Set(fonts.filter(Boolean))]
    .map((f) => `family=${encodeURIComponent(f).replace(/%20/g, "+")}:ital,wght@0,400;0,600;0,700;1,400`)
    .join("&");
  return `https://fonts.googleapis.com/css2?${families}&display=swap`;
}
