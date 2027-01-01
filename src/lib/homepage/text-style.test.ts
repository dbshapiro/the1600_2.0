import { expect, it } from "vitest";
import { newHeading, newText } from "./arrange";
import { checkLayout, sanitizeLayout } from "./schema";
import { fontsIn, lineHeight, phoneSize, textLook, withStyle } from "./text-style";

const save = (extra: object) => checkLayout({ blocks: [{ ...newText(0), ...extra }] }).ok;

it("keeps styles and formatted words when saved", () => {
  const layout = {
    blocks: [
      { ...newHeading(0), textStyle: { fonts: { heading: "Lora" }, size: 40, bold: false, italic: true } },
      { ...newText(1), marks: [{ from: 0, to: 5, bold: true, href: "https://the1600.org" }] },
    ],
  };
  expect(checkLayout(layout)).toEqual({ ok: true, layout });
  expect(sanitizeLayout(layout)).toEqual(layout);
});

it("refuses anything that could get into the page's code", () => {
  expect(save({ textStyle: { fonts: { body: 'X"; } body { display:none' } } })).toBe(false);
  expect(save({ textStyle: { size: 5000 } })).toBe(false);
  expect(save({ textStyle: { size: "12px;color:red" } })).toBe(false);
  expect(save({ marks: [{ from: 0, to: 3, href: "javascript:alert(1)" }] })).toBe(false);
  expect(save({ marks: [{ from: 3, to: 3, bold: true }] })).toBe(false);
});

it("sets only what was chosen", () => {
  expect(textLook(undefined)).toBeNull();
  expect(textLook({ fonts: { ui: "Inter" } })).toEqual({ className: "", vars: { "--f-ui": '"Inter", system-ui, sans-serif' } });
  expect(textLook({ bold: false })).toEqual({ className: "own-weight", vars: { "--own-weight": 400 } });
});

it("goes back to no style at all when everything is taken off", () => {
  const style = withStyle(withStyle(undefined, { fonts: { body: "Lora" } }), { size: 20 });
  expect(style).toEqual({ fonts: { body: "Lora" }, size: 20 });
  expect(withStyle(withStyle(style, { size: undefined }), { fonts: { body: undefined } })).toBeUndefined();
});

it("shrinks big text on phones, but never makes a bigger size smaller than a smaller one", () => {
  expect(phoneSize(16)).toBe(16);
  expect(phoneSize(96)).toBeLessThan(60);
  for (let n = 9; n <= 200; n++) {
    expect(phoneSize(n)).toBeGreaterThanOrEqual(phoneSize(n - 1));
    expect(lineHeight(n)).toBeGreaterThanOrEqual(1.1);
  }
});

it("lists each font once", () => {
  const b = { ...newText(0), textStyle: { fonts: { body: "Lora" } } };
  expect(fontsIn({ blocks: [b, b] }, null, { blocks: [{ ...b, textStyle: { fonts: { ui: "Inter" } } }] })).toEqual(["Inter", "Lora"]);
});
