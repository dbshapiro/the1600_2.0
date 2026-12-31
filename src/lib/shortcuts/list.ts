/**
 * Every keyboard shortcut in the admin. To add one: add a line here, then
 * handle its id with useShortcuts() in the page it belongs to. It shows up in
 * Admin → Keyboard shortcuts by itself.
 *
 * `keys` is the starting choice; each person can change it. "mod" is ⌘ on a
 * Mac and Ctrl elsewhere. See keys.ts for how keys are written and which ones
 * can't be used.
 *
 * Don't rename an id: people's own choices are saved under it.
 */
export const SHORTCUTS = [
  { id: "homepage.save", group: "Homepage editor", label: "Save draft", keys: "mod+s" },
] as const satisfies readonly { id: string; group: string; label: string; keys: string }[];

export type ShortcutId = (typeof SHORTCUTS)[number]["id"];
