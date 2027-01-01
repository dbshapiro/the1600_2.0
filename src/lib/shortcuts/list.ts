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
  { id: "homepage.preview", group: "Homepage editor", label: "Preview in a new tab", keys: "mod+enter" }, // like starting a slideshow
  { id: "homepage.publish", group: "Homepage editor", label: "Publish (asks first)", keys: "mod+shift+enter" },
  { id: "homepage.saveSnapshot", group: "Homepage editor", label: "Save snapshot", keys: "mod+shift+s" }, // Save As
  { id: "homepage.manageSnapshots", group: "Homepage editor", label: "Manage snapshots", keys: "mod+shift+alt+h" }, // version history in Google Docs
  { id: "homepage.exportPdf", group: "Homepage editor", label: "Export as PDF", keys: "mod+shift+e" },
  { id: "homepage.exportPng", group: "Homepage editor", label: "Export as PNG", keys: "" },
  { id: "homepage.exportJpg", group: "Homepage editor", label: "Export as JPG", keys: "" },
  { id: "homepage.discard", group: "Homepage editor", label: "Discard changes (asks first)", keys: "" },
  { id: "homepage.clear", group: "Homepage editor", label: "Clear homepage (asks first)", keys: "" },
  { id: "homepage.addArticle", group: "Homepage editor", label: "Add article", keys: "mod+k" }, // the usual "search for something" keys
  { id: "homepage.addEdition", group: "Homepage editor", label: "Add all articles from edition", keys: "mod+shift+k" },
  { id: "homepage.addCategory", group: "Homepage editor", label: "Add all articles from category", keys: "mod+shift+alt+k" }, // next to the two above
  { id: "homepage.switchBox", group: "Homepage editor", label: "Switch between the open box and the page", keys: "mod+j" }, // "jump", next to K
  { id: "homepage.addHeading", group: "Homepage editor", label: "Add section heading", keys: "mod+alt+1" }, // Heading 1 in Google Docs and Word
  { id: "homepage.addDivider", group: "Homepage editor", label: "Add divider", keys: "" },
  { id: "homepage.addText", group: "Homepage editor", label: "Add text", keys: "mod+alt+0" }, // Normal text in Google Docs
  { id: "homepage.closeGaps", group: "Homepage editor", label: "Close gaps", keys: "" },
  { id: "homepage.colors", group: "Homepage editor", label: "Colors", keys: "" },
  { id: "homepage.theme", group: "Homepage editor", label: "Open the theme editor", keys: "" },
] as const satisfies readonly { id: string; group: string; label: string; keys: string }[];

export type ShortcutId = (typeof SHORTCUTS)[number]["id"];
