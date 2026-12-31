import { expect, it } from "vitest";
import { clashWith, keysOf, keysProblem, readCustom, showKeys, withCustom } from "./keys";
import { SHORTCUTS } from "./list";

const press = (key: string, code: string, held: object = {}) => ({ key, code, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...held });

it("reads what was pressed", () => {
  expect(keysOf(press("s", "KeyS", { metaKey: true }), true)).toBe("mod+s");
  expect(keysOf(press("s", "KeyS", { ctrlKey: true }), false)).toBe("mod+s");
  expect(keysOf(press("S", "KeyS", { metaKey: true, shiftKey: true }), true)).toBe("mod+shift+s");
  expect(keysOf(press("ß", "KeyS", { metaKey: true, altKey: true }), true)).toBe("mod+alt+s");
  expect(keysOf(press("!", "Digit1", { metaKey: true, shiftKey: true }), true)).toBe("mod+shift+1");
  expect(keysOf(press("a", "KeyQ", { metaKey: true }), true)).toBe("mod+a"); // French keyboard
  expect(keysOf(press("¡", "Digit1", { metaKey: true, altKey: true }), true)).toBe("mod+alt+1");
  expect(keysOf(press("Ó", "KeyH", { metaKey: true, altKey: true, shiftKey: true }), true)).toBe("mod+shift+alt+h");
  expect(keysOf(press("Enter", "Enter", { ctrlKey: true, shiftKey: true }), false)).toBe("mod+shift+enter");
});

it("ignores plain typing, lone modifiers and Control on a Mac", () => {
  expect(keysOf(press("s", "KeyS"), true)).toBeNull();
  expect(keysOf(press("Meta", "MetaLeft", { metaKey: true }), true)).toBeNull();
  expect(keysOf(press("s", "KeyS", { ctrlKey: true }), true)).toBeNull();
});

it("shows keys the way each system does", () => {
  expect(showKeys("mod+shift+alt+s", true)).toBe("⌥⇧⌘S");
  expect(showKeys("mod+shift+alt+s", false)).toBe("Ctrl+Alt+Shift+S");
  expect(showKeys("mod+enter", true)).toBe("⌘↵");
  expect(showKeys("", true)).toBe("");
});

it("refuses keys the browser or text editing needs", () => {
  for (const k of ["s", "shift+s", "mod+", "mod+alt+shift+s", "mod+w", "mod+c", "mod+1", "mod+=", "mod+shift+4", "mod+left", "mod+shift+right", "mod+backspace"]) expect(keysProblem(k), k).not.toBeNull();
  for (const k of ["", "mod+s", "mod+shift+/", "mod+enter", "mod+alt+1"]) expect(keysProblem(k), k).toBeNull();
});

it("leaves shortcuts that throw work away without starting keys", () => {
  const keys = withCustom({});
  expect([keys["homepage.discard"], keys["homepage.clear"]]).toEqual(["", ""]);
});

it("puts a person's choices over the starting ones, and drops bad ones", () => {
  expect(withCustom({})["homepage.save"]).toBe("mod+s");
  expect(withCustom({ "homepage.save": "" })["homepage.save"]).toBe("");
  expect(readCustom({ "homepage.save": "mod+e", nope: "mod+s" })).toEqual({ "homepage.save": "mod+e" });
  expect(readCustom({ "homepage.save": "mod+w" })).toEqual({});
  expect(readCustom(null)).toEqual({});
});

it("starts with keys that are allowed, with no two the same in one group", () => {
  for (const s of SHORTCUTS) expect(keysProblem(s.keys), s.id).toBeNull();
  const used = SHORTCUTS.filter((s) => s.keys).map((s) => `${s.group} ${s.keys}`);
  expect(new Set(used).size).toBe(used.length);
  expect(new Set(SHORTCUTS.map((s) => s.id)).size).toBe(SHORTCUTS.length);
});

it("finds the other shortcut using the same keys, but never itself", () => {
  const all = withCustom({});
  expect(clashWith("homepage.save", "mod+s", all)).toBeUndefined();
  expect(clashWith("homepage.save", "", all)).toBeUndefined();
});
