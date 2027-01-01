import type { ThemeValues } from "../themes";
import type { HomepageBlock } from "./types";

/**
 * Colors chosen in the site editor, for one block or for a whole page.
 *
 * Everything on the public site takes its colors from CSS variables (--c-accent
 * and so on, see globals.css). Giving a block its own color just sets one of
 * those variables again around that block, so no component has to know about it.
 *
 * Shared by the server and the browser, so keep it free of server-only imports.
 */

/** The theme's six colors. Each is the last part of its CSS variable's name. */
export const THEME_COLORS = ["primary", "accent", "bg", "text", "muted", "border"] as const;
export type ThemeColor = (typeof THEME_COLORS)[number];
export type ThemeColors = Record<ThemeColor, string>;

export const THEME_COLOR_LABEL: Record<ThemeColor, string> = {
  primary: "Primary",
  accent: "Accent",
  bg: "Background",
  text: "Text",
  muted: "Muted",
  border: "Rules & borders",
};

export const themeColors = (t: ThemeValues): ThemeColors => ({
  primary: t.colorPrimary,
  accent: t.colorAccent,
  bg: t.colorBg,
  text: t.colorText,
  muted: t.colorMuted,
  border: t.colorBorder,
});

/** What can be colored: whatever uses a theme color, plus the lines of headings and dividers. */
export const COLOR_ROLES = [...THEME_COLORS, "line"] as const;
export type ColorRole = (typeof COLOR_ROLES)[number];

export type ColorChoice = {
  /** The color itself. For a linked one, what it was when chosen (only used if the theme's is somehow missing). */
  hex: string;
  /** Set if it was picked from the theme's colors. */
  theme?: ThemeColor;
  /** Follow the theme: when that theme color changes, so does this. */
  linked?: boolean;
};
export type Colors = Partial<Record<ColorRole, ColorChoice>>;

/**
 * One color someone can set. `also` are other roles that take the same color.
 * `usual` is the theme color it has until then, for a role that isn't one itself.
 */
export type ColorSlot = { role: ColorRole; label: string; also?: ColorRole[]; usual?: ThemeColor };

const BACKGROUND: ColorSlot = { role: "bg", label: "Background" };
const POINTED: ColorSlot = { role: "accent", label: "Links when pointed at" };
const text = (role: ColorRole, label = "Text"): ColorSlot => ({ role, label });

const SLOTS: Record<HomepageBlock["type"], ColorSlot[]> = {
  article: [text("primary", "Headline"), { role: "muted", label: "Subtitle and writers", also: ["text"] }, text("accent", "Section label"), BACKGROUND],
  heading: [text("primary"), { role: "line", label: "Line", usual: "primary" }, BACKGROUND],
  divider: [{ role: "line", label: "Line", usual: "primary" }],
  text: [text("text"), text("accent", "Links"), BACKGROUND],

  logo: [text("primary", "Name (if there’s no logo)"), BACKGROUND],
  name: [text("primary"), BACKGROUND],
  tagline: [text("muted"), BACKGROUND],
  edition: [text("muted"), POINTED, BACKGROUND],
  menu: [{ role: "primary", label: "Text", also: ["text", "muted"] }, { role: "accent", label: "Current and pointed-at section" }, { role: "border", label: "Lines" }, BACKGROUND],
  sections: [text("primary"), POINTED, BACKGROUND],
  footerText: [text("muted"), BACKGROUND],
  adminLink: [text("muted"), POINTED, BACKGROUND],

  pageKicker: [text("accent"), BACKGROUND],
  pageTitle: [text("primary"), BACKGROUND],
  pageSummary: [text("muted"), BACKGROUND],
  pagePicture: [text("text", "Caption"), text("muted", "Credit"), BACKGROUND],
  pageByline: [text("text", "Names"), text("muted", "“By” and date"), POINTED, BACKGROUND],
  pageEdition: [text("muted"), POINTED, BACKGROUND],
  pageBody: [text("text"), text("accent", "Links"), text("muted", "Quotes"), BACKGROUND],
  pageCitations: [text("primary", "Title"), text("muted"), text("accent", "Links"), { role: "border", label: "Line" }, BACKGROUND],
  pageEmbed: [BACKGROUND],
  pageField: [text("muted", "Label"), text("text"), text("accent", "Links"), BACKGROUND],
  pageMoreFields: [text("muted", "Labels"), text("text"), text("accent", "Links"), BACKGROUND],
  pageSubsections: [text("primary"), { role: "border", label: "Outline" }, POINTED, BACKGROUND],
  pageCount: [text("muted"), BACKGROUND],
  pageList: [
    text("primary", "Headlines"),
    { role: "muted", label: "Subtitles and writers", also: ["text"] },
    text("accent", "Section labels"),
    { role: "border", label: "Lines" },
    BACKGROUND,
  ],
  pageHomeLink: [text("primary"), { role: "border", label: "Outline" }, { role: "accent", label: "When pointed at" }, BACKGROUND],
};

/** What can be colored on a block. */
export const colorSlots = (block: HomepageBlock): ColorSlot[] =>
  // A thin divider is drawn like the lines between stories.
  block.type === "divider" && (block.style ?? "thin") === "thin" ? [{ role: "line", label: "Line", usual: "border" }] : SLOTS[block.type];

/** The color a slot has when none is chosen: the page's, if it has its own, or else the theme's. */
export function usualHex(slot: ColorSlot, page: Colors | undefined, theme: ThemeColors) {
  const role = slot.usual ?? (slot.role as ThemeColor);
  const choice = page?.[role];
  return choice ? currentHex(choice, theme) : theme[role];
}

/** What can be colored for a whole page, header or footer. A block's own colors win over these. */
export const PAGE_SLOTS: ColorSlot[] = [
  BACKGROUND,
  text("primary", "Headlines"),
  text("text"),
  text("muted", "Subtitles and small text"),
  text("accent", "Labels and links"),
  { role: "border", label: "Thin lines" },
];

const HEX = /^#[0-9a-f]{6}$/i;

/**
 * The color, as CSS. --t-accent and so on hold the theme's own colors and are
 * never changed by a page or block, which is what lets, say, a headline be
 * linked to the accent color while the accent color around it is something else.
 */
export function cssColor(c: ColorChoice): string {
  const hex = HEX.test(c.hex) ? c.hex : "#000000"; // it goes into a style attribute, so never trust it
  return c.linked && c.theme && THEME_COLORS.includes(c.theme) ? `var(--t-${c.theme}, ${hex})` : hex;
}

/** What to show in the editor: the theme's color now if it's linked, or else its own. */
export const currentHex = (c: ColorChoice, theme: ThemeColors) => (c.linked && c.theme ? theme[c.theme] : c.hex);

/** The CSS variables that give everything inside an element these colors. Null if none are set. */
export function colorVars(colors: Colors | undefined, slots: ColorSlot[]): Record<string, string> | null {
  const vars: Record<string, string> = {};
  for (const { role, also = [] } of slots) {
    const choice = colors?.[role];
    if (!choice) continue;
    for (const r of [role, ...also]) vars[`--c-${r}`] = cssColor(choice);
  }
  if (!Object.keys(vars).length) return null;
  // Text with no color of its own inherits one that's already worked out, so work it out again here.
  return { ...vars, color: "var(--c-text)" };
}

/** Set one color, or take it off (undefined) to go back to the usual one. */
export function withColor(colors: Colors | undefined, role: ColorRole, choice: ColorChoice | undefined): Colors | undefined {
  const next = { ...colors, [role]: choice };
  if (!choice) delete next[role];
  return Object.keys(next).length ? next : undefined;
}
