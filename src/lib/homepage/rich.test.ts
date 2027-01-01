import { expect, it } from "vitest";
import { fromDoc, isSafeLink, segments, toDoc, toLink, type Mark } from "./rich";

it("goes to the editor's format and back unchanged", () => {
  const cases: [string, Mark[] | undefined][] = [
    ["Plain", undefined],
    ["", undefined],
    ["One\n\nthree\n", undefined],
    ["Join us Tuesday", [{ from: 0, to: 4, bold: true }, { from: 8, to: 15, italic: true, underline: true, href: "/category/news" }]],
  ];
  for (const [text, marks] of cases) expect(fromDoc(toDoc(text, marks))).toEqual(marks ? { text, marks } : { text });
});

it("splits a mark that covers a line break, and looks the same", () => {
  const { text, marks } = fromDoc(toDoc("ab\ncd", [{ from: 1, to: 4, bold: true }]));
  expect(text).toBe("ab\ncd");
  expect(segments(text, marks).filter((s) => s.bold).map((s) => s.text)).toEqual(["b", "c"]);
});

it("never loses or repeats words, whatever the marks say", () => {
  const odd: Mark[] = [{ from: 3, to: 99, bold: true }, { from: 0, to: 5, italic: true }, { from: 50, to: 60, bold: true }];
  expect(segments("Hello there", odd).map((s) => s.text).join("")).toBe("Hello there");
});

it("completes links, and refuses dangerous ones", () => {
  expect(toLink(" the1600.org/about ")).toBe("https://the1600.org/about");
  expect(toLink("editor@school.org")).toBe("mailto:editor@school.org");
  expect(toLink("/category/news")).toBe("/category/news");
  expect(toLink("HTTPS://x.org")).toBe("HTTPS://x.org");
  for (const bad of ["javascript:alert(1)", "//evil.org", "data:text/html,x", "hello", "", "/\\evil.org", "java\nscript:x"]) expect(toLink(bad), bad).toBeNull();
  expect(isSafeLink("javascript:alert(1)")).toBe(false);
  expect(segments("hi", [{ from: 0, to: 2, href: "javascript:alert(1)" }])).toEqual([{ text: "hi" }]);
});
