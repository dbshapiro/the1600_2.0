import { expect, it } from "vitest";
import { themeVars } from "../theme-vars";
import { DEFAULT_THEME } from "../themes";
import { colorSlots, colorVars, cssColor, currentHex, PAGE_SLOTS, themeColors, usualHex, withColor } from "./colors";
import { checkLayout, sanitizeLayout } from "./schema";
import type { HomepageBlock } from "./types";

const at = { x: 0, y: 0, w: 4, h: 2 };
const heading = { id: "h", type: "heading", text: "Sports", ...at } as HomepageBlock;
const accent = { hex: "#8b1a1a", theme: "accent", linked: true } as const;
const navy = themeColors({ ...DEFAULT_THEME, colorAccent: "#001f5b" });

it("a linked color follows the theme and an unlinked one doesn't", () => {
  expect(cssColor(accent)).toBe("var(--t-accent, #8b1a1a)");
  expect(cssColor({ ...accent, linked: false })).toBe("#8b1a1a");
  expect(currentHex(accent, navy)).toBe("#001f5b");
  expect(currentHex({ ...accent, linked: false }, navy)).toBe("#8b1a1a");
  expect(themeVars({ ...DEFAULT_THEME, colorAccent: "#001f5b" })["--t-accent"]).toBe("#001f5b");
});

it("sets only the colors that were chosen, and only ones the block has", () => {
  expect(colorVars(undefined, PAGE_SLOTS)).toBeNull();
  expect(colorVars({ muted: accent }, colorSlots(heading))).toBeNull();
  expect(colorVars({ line: { hex: "#00ff00" } }, colorSlots(heading))).toEqual({ "--c-line": "#00ff00", color: "var(--c-text)" });
  const story = { type: "article" } as HomepageBlock;
  expect(colorVars({ muted: { hex: "#111111" } }, colorSlots(story))).toMatchObject({ "--c-muted": "#111111", "--c-text": "#111111" });
});

it("never lets anything but a color into a style", () => {
  const evil = "red;background:url(//x)";
  expect(cssColor({ hex: evil })).toBe("#000000");
  expect(cssColor({ hex: "#111111", theme: evil as "accent", linked: true })).toBe("#111111");
  expect(checkLayout({ blocks: [{ ...heading, colors: { primary: { hex: evil } } }] }).ok).toBe(false);
  expect(checkLayout({ blocks: [], colors: { bg: { hex: "#111111", theme: "nope" } } }).ok).toBe(false);
});

it("keeps colors when a layout is saved and read back", () => {
  const layout = { blocks: [{ ...heading, colors: { primary: accent } }], colors: { bg: { hex: "#FAF7F0" } } };
  const r = checkLayout(layout);
  expect(r.ok && r.layout.colors).toEqual({ bg: { hex: "#faf7f0" } });
  expect(r.ok && r.layout.blocks[0].colors).toEqual({ primary: accent });
  expect(sanitizeLayout(r.ok && r.layout)).toEqual(r.ok && r.layout);
});

it("drops broken page colors without losing the page", () => {
  expect(sanitizeLayout({ blocks: [heading], colors: { bg: { hex: "no" } } })).toEqual({ blocks: [heading] });
  expect(sanitizeLayout(null)).toEqual({ blocks: [] });
});

it("shows the color something has until one is chosen", () => {
  const thin = { id: "d", type: "divider", ...at } as HomepageBlock;
  expect(usualHex(colorSlots(thin)[0], undefined, navy)).toBe(DEFAULT_THEME.colorBorder);
  expect(usualHex(colorSlots({ ...thin, style: "thick" } as HomepageBlock)[0], undefined, navy)).toBe(DEFAULT_THEME.colorPrimary);
  expect(usualHex(colorSlots(heading)[0], { primary: accent }, navy)).toBe("#001f5b");
});

it("taking off the last color leaves none", () => {
  expect(withColor({ bg: accent }, "bg", undefined)).toBeUndefined();
  expect(withColor({ bg: accent }, "text", { hex: "#111111" })).toEqual({ bg: accent, text: { hex: "#111111" } });
});
