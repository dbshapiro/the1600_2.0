import { SHORTCUTS, type ShortcutId } from "./list";

// Keys are written as "mod+shift+alt+key", always in that order, such as
// "mod+s" or "mod+shift+e". "" means the shortcut is turned off.

/** One person's changes: only the shortcuts they set themselves. */
export type CustomKeys = Partial<Record<ShortcutId, string>>;

const NAMED: Record<string, string> = {
  Enter: "enter", Backspace: "backspace", Delete: "delete",
  ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right",
  Comma: ",", Period: ".", Slash: "/", Semicolon: ";", Quote: "'", BracketLeft: "[", BracketRight: "]", Backslash: "\\", Minus: "-", Equal: "=", Backquote: "`",
};
const VALID = /^mod\+(shift\+)?(alt\+)?([a-z0-9]|enter|backspace|delete|up|down|left|right|[,./;'[\]\\\-=`])$/;

type KeyPress = Pick<KeyboardEvent, "key" | "code" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey">;

/** What was pressed, or null if it isn't ⌘ (or Ctrl) plus a key. */
export function keysOf(e: KeyPress, isMac: boolean): string | null {
  // On a Mac, Control is a separate key with its own uses, so it never counts.
  if (isMac ? !e.metaKey || e.ctrlKey : !e.ctrlKey || e.metaKey) return null;
  // Letters go by what's printed on the key. For the rest, and when Option turns
  // a letter into a symbol, go by the key's place: Shift+1 types "!" but is still 1.
  const key = /^[a-z]$/i.test(e.key) ? e.key.toLowerCase() : (/^(?:Key|Digit)(\w)$/.exec(e.code)?.[1].toLowerCase() ?? NAMED[e.code]);
  return key ? `mod+${e.shiftKey ? "shift+" : ""}${e.altKey ? "alt+" : ""}${key}` : null;
}

// "↵" and not "↩", which many computers draw as a blue emoji.
const SYMBOLS: Record<string, string> = { enter: "↵", backspace: "⌫", delete: "⌦", up: "↑", down: "↓", left: "←", right: "→" };

/** For people to read: "⇧⌘S" on a Mac, "Ctrl+Shift+S" elsewhere. */
export function showKeys(keys: string, isMac: boolean): string {
  if (!keys) return "";
  const parts = keys.split("+");
  const last = parts.at(-1)!;
  const key = SYMBOLS[last] ?? last.toUpperCase();
  const [shift, alt] = [parts.includes("shift"), parts.includes("alt")];
  // Macs always list them in this order: Option, Shift, Command.
  return isMac ? `${alt ? "⌥" : ""}${shift ? "⇧" : ""}⌘${key}` : `Ctrl+${alt ? "Alt+" : ""}${shift ? "Shift+" : ""}${key}`;
}

// Some of these never reach a web page at all. The rest would, but people would miss them.
const BROWSER = [
  // Windows, tabs, reloading, the address bar, hiding and quitting
  "mod+n", "mod+shift+n", "mod+shift+p", "mod+t", "mod+shift+t", "mod+w", "mod+shift+w", "mod+alt+w", "mod+q", "mod+shift+q", "mod+shift+alt+q",
  "mod+r", "mod+shift+r", "mod+l", "mod+h", "mod+alt+h", "mod+m", "mod+alt+m", "mod+`", "mod+shift+`", "mod+,",
  // Switching tabs, back and forward
  "mod+1", "mod+2", "mod+3", "mod+4", "mod+5", "mod+6", "mod+7", "mod+8", "mod+9", "mod+[", "mod+]", "mod+shift+[", "mod+shift+]",
  // Zooming the page (and, with Option, the whole screen) and finding text on it
  "mod+0", "mod+-", "mod+=", "mod+shift+-", "mod+shift+=", "mod+alt+8", "mod+alt+-", "mod+alt+=", "mod+f", "mod+g", "mod+shift+g",
  // Mac screenshots, and showing or hiding the Dock
  "mod+shift+3", "mod+shift+4", "mod+shift+5", "mod+shift+6", "mod+alt+d",
];
const EDITING = ["mod+a", "mod+c", "mod+v", "mod+shift+v", "mod+shift+alt+v", "mod+x", "mod+z", "mod+shift+z", "mod+y"];
// Moving or deleting by word or line. Browsers and Windows use the ones with Option (Alt).
const MOVING = /\+(up|down|left|right|backspace|delete)$/;

/** Why these keys can't be used, or null if they can. */
export function keysProblem(keys: string): string | null {
  if (keys === "") return null;
  if (!VALID.test(keys)) return "Use ⌘ (Ctrl on Windows) plus another key.";
  if (BROWSER.includes(keys)) return "Your browser or computer already uses this one.";
  if (EDITING.includes(keys) || MOVING.test(keys)) return "This one is for editing text, like copy, undo or moving by word.";
  return null;
}

/** Everyone's starting keys with this person's changes on top. */
export function withCustom(custom: CustomKeys): Record<ShortcutId, string> {
  return Object.fromEntries(SHORTCUTS.map((s) => [s.id, custom[s.id] ?? s.keys])) as Record<ShortcutId, string>;
}

/** Saved choices come from the database, so drop anything unknown or no longer allowed. */
export function readCustom(saved: unknown): CustomKeys {
  if (!saved || typeof saved !== "object") return {};
  const all = saved as Record<string, unknown>;
  return Object.fromEntries(SHORTCUTS.flatMap(({ id }) => (typeof all[id] === "string" && !keysProblem(all[id]) ? [[id, all[id]]] : [])));
}

/** The other shortcut already using these keys on the same page, if there is one. */
export function clashWith(id: ShortcutId, keys: string, current: Record<ShortcutId, string>) {
  const group = SHORTCUTS.find((s) => s.id === id)!.group;
  return keys ? SHORTCUTS.find((s) => s.id !== id && s.group === group && current[s.id] === keys) : undefined;
}
