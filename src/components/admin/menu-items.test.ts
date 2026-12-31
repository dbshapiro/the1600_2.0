import { expect, it, vi } from "vitest";
import { itemHandlers, type MenuItem } from "./menu-items";

it("makes an item's keys do what choosing it does", () => {
  const save = vi.fn();
  const items: MenuItem[] = [
    { id: "homepage.save", label: "Save", onSelect: save },
    "separator",
    { id: "homepage.clear", label: "Clear", disabled: true, onSelect: save },
    { label: "No shortcut", onSelect: save },
  ];
  const keys = itemHandlers(items, () => true);
  expect(Object.keys(keys)).toEqual(["homepage.save", "homepage.clear"]);
  expect(keys["homepage.clear"]).toBe(false); // disabled in the menu, so disabled from the keyboard
  if (keys["homepage.save"]) keys["homepage.save"]();
  expect(save).toHaveBeenCalledOnce();

  const hidden = itemHandlers(items, () => false)["homepage.save"];
  if (hidden) hidden();
  expect(save).toHaveBeenCalledOnce();
});
