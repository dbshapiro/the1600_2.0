import { FONT_NAME, FONT_ROLES, fontStack, type FontRole } from "../fonts/faces";
import type { HomepageBlock, HomepageLayoutData } from "./types";

/**
 * Fonts, sizes, bold and italic chosen in the site editor for a whole block.
 * (Bold, italic and links on some of the words in a text block are in rich.ts.)
 *
 * Fonts work like colors.ts: everything on the public site takes its font from
 * --f-heading, --f-body or --f-ui, and a block sets those again for what's
 * inside it. Size, bold and italic go on whatever in the block is marked
 * `data-own`, by the .own-… rules in globals.css.
 *
 * Shared by the server and the browser, so keep it free of server-only imports.
 */
export type TextStyle = {
  fonts?: Partial<Record<FontRole, string>>;
  /** In px, on a computer. Phones get phoneSize(). */
  size?: number;
  /** false takes off boldness the block usually has. */
  bold?: boolean;
  italic?: boolean;
};

export const MIN_SIZE = 8;
export const MAX_SIZE = 200;

export type FontSlot = { role: FontRole; label: string };
/** What can be styled on a block. `emphasis` is bold and italic for all of it. */
export type TextSlots = { fonts: FontSlot[]; size?: string; emphasis?: boolean };

const plain = (role: FontRole): TextSlots => ({ fonts: [{ role, label: "Font" }], size: "Size", emphasis: true });
const LABEL_AND_TEXT: TextSlots = { fonts: [{ role: "ui", label: "Label" }, { role: "body", label: "Text" }] };
const NONE: TextSlots = { fonts: [] };

const SLOTS: Record<HomepageBlock["type"], TextSlots> = {
  article: {
    fonts: [{ role: "heading", label: "Headline" }, { role: "body", label: "Subtitle" }, { role: "ui", label: "Section and writers" }],
    size: "Headline size",
    emphasis: true,
  },
  heading: plain("heading"),
  divider: NONE,
  text: { fonts: [{ role: "body", label: "Font" }], size: "Size" }, // bold and italic go on chosen words instead

  logo: plain("heading"),
  name: plain("heading"),
  tagline: plain("body"),
  edition: plain("ui"),
  menu: plain("ui"),
  sections: plain("ui"),
  footerText: plain("ui"),
  adminLink: plain("ui"),

  pageKicker: plain("ui"),
  pageTitle: plain("heading"),
  pageSummary: plain("body"),
  pagePicture: { fonts: [{ role: "ui", label: "Caption font" }] },
  pageByline: plain("ui"),
  pageEdition: plain("ui"),
  pageBody: { fonts: [{ role: "body", label: "Text" }, { role: "heading", label: "Headings" }], size: "Size" },
  pageCitations: { fonts: [{ role: "ui", label: "Title" }, { role: "body", label: "Text" }], size: "Size" },
  pageEmbed: NONE,
  pageField: LABEL_AND_TEXT,
  pageMoreFields: LABEL_AND_TEXT,
  pageSubsections: plain("ui"),
  pageCount: plain("ui"),
  pageList: { fonts: [{ role: "heading", label: "Headlines" }, { role: "body", label: "Subtitles" }, { role: "ui", label: "Labels and writers" }] },
  pageHomeLink: plain("ui"),
};
export const textSlots = (block: HomepageBlock): TextSlots => SLOTS[block.type];

/** Big text has to shrink on a phone, or a headline is one word a line. Ordinary text stays as it is. */
export const phoneSize = (size: number) => (size <= 24 ? size : Math.round(24 + (size - 24) * 0.45));

/** Small text needs room between its lines, and big text looks better tight: 1.6 up to 18px, down to 1.1 from 48px. */
export const lineHeight = (size: number) => Math.round((1.6 - 0.5 * Math.min(1, Math.max(0, (size - 18) / 30))) * 100) / 100;

/** The classes and CSS variables that give everything inside an element this style. Null if there's none. */
export function textLook(style: TextStyle | undefined): { className: string; vars: Record<string, string | number> } | null {
  if (!style) return null;
  const vars: Record<string, string | number> = {};
  const classes: string[] = [];
  for (const role of FONT_ROLES) {
    const font = style.fonts?.[role];
    if (font) vars[`--f-${role}`] = fontStack(font, role);
  }
  if (style.size) {
    classes.push("own-size");
    vars["--own-size"] = `${style.size}px`;
    vars["--own-size-phone"] = `${phoneSize(style.size)}px`;
    vars["--own-line"] = lineHeight(style.size);
  }
  if (style.bold !== undefined) {
    classes.push("own-weight");
    vars["--own-weight"] = style.bold ? 700 : 400;
  }
  if (style.italic !== undefined) {
    classes.push("own-slant");
    vars["--own-slant"] = style.italic ? "italic" : "normal";
  }
  return Object.keys(vars).length ? { className: classes.join(" "), vars } : null;
}

/** Change part of a style. undefined takes that part off, and a style with nothing left is undefined. */
export function withStyle(style: TextStyle | undefined, change: TextStyle): TextStyle | undefined {
  const next = { ...style, ...change };
  if (change.fonts) next.fonts = { ...style?.fonts, ...change.fonts };
  // Through JSON, which leaves out anything undefined, so "changed back" is the same as "never changed".
  const tidy = JSON.parse(JSON.stringify(next)) as TextStyle;
  if (tidy.fonts && !Object.keys(tidy.fonts).length) delete tidy.fonts;
  return Object.keys(tidy).length ? tidy : undefined;
}

/** Every font chosen in these designs. Whatever shows a design has to load them (see DesignFonts). */
export function fontsIn(...designs: (Pick<HomepageLayoutData, "blocks"> | null | undefined)[]): string[] {
  const names = designs.flatMap((d) => d?.blocks ?? []).flatMap((b) => Object.values(b.textStyle?.fonts ?? {}));
  return [...new Set(names.filter((n) => FONT_NAME.test(n)))].sort();
}
