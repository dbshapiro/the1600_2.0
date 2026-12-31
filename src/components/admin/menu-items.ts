import type { ShortcutId } from "@/lib/shortcuts/list";

// What goes in a MenuBar. Kept apart from it so this can be tested without React.

export type MenuItem =
  | "separator"
  | {
      label: string;
      /** Its keyboard shortcut. The keys are shown at the right; itemHandlers() makes them work. */
      id?: ShortcutId;
      disabled?: boolean;
      /** Do something, or… */
      onSelect?: () => void;
      /** …open this page in a new tab. */
      href?: string;
    };

export type Menu = { label: string; items: MenuItem[] };

/** What useShortcuts() needs so an item's keys do the same as choosing it, as long as `isShown` says the menus are on screen. */
export function itemHandlers(items: MenuItem[], isShown: () => boolean): Partial<Record<ShortcutId, (() => void) | false>> {
  return Object.fromEntries(
    items.flatMap((item) => {
      if (item === "separator" || !item.id) return [];
      const { id, disabled, href, onSelect } = item;
      const choose = () => {
        if (!isShown()) return;
        // Straight away, while the browser still counts this as the person's own key press and not a pop-up.
        if (href) window.open(href, "_blank", "noopener");
        else onSelect?.();
      };
      return [[id, !disabled && choose]];
    }),
  );
}
