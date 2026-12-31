"use client";
import { useEffect, useRef, useState } from "react";

export type MenuItem =
  | "separator"
  | {
      label: string;
      /** Shown at the right, like "⌘S". Handling the keys is up to the page. */
      shortcut?: string;
      disabled?: boolean;
      /** Do something, or… */
      onSelect?: () => void;
      /** …open this page in a new tab. */
      href?: string;
    };

export type Menu = { label: string; items: MenuItem[] };

/**
 * A menu bar like the one at the top of a Mac's screen. Click a name to open
 * its menu; while one is open, moving the mouse to another name switches to
 * it. With the keyboard: arrow keys move, Enter chooses, Escape closes.
 */
export function MenuBar({ menus, label }: { menus: Menu[]; label: string }) {
  const bar = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<number | null>(null);
  // The one name the Tab key stops at. Arrow keys reach the others.
  const [tabStop, setTabStop] = useState(0);

  // Close when clicking anywhere else.
  useEffect(() => {
    if (open === null) return;
    const onPointer = (e: PointerEvent) => {
      if (!bar.current?.contains(e.target as Node)) setOpen(null);
    };
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [open]);

  const names = () => [...bar.current!.querySelectorAll<HTMLElement>("[data-menu-name]")];
  const items = () => [...bar.current!.querySelectorAll<HTMLElement>("[data-menu-item]:not([aria-disabled=true])")];

  function show(i: number, focus: "name" | "first" | "last") {
    setOpen(i);
    setTabStop(i);
    // The menu's items exist only after React has drawn it.
    setTimeout(() => (focus === "name" ? names()[i] : items().at(focus === "first" ? 0 : -1))?.focus());
  }

  function close() {
    if (open !== null) names()[open]?.focus();
    setOpen(null);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const onItem = (e.target as HTMLElement).hasAttribute("data-menu-item");
    const list = items();
    const at = list.indexOf(e.target as HTMLElement);
    const step = (by: number) => {
      const next = (tabStop + by + menus.length) % menus.length;
      if (open !== null) return show(next, "first");
      setTabStop(next);
      names()[next].focus();
    };
    const actions: Record<string, () => void> = {
      ArrowRight: () => step(1),
      ArrowLeft: () => step(-1),
      ArrowDown: () => (onItem ? list[(at + 1) % list.length].focus() : show(tabStop, "first")),
      ArrowUp: () => (onItem ? list.at(at - 1)!.focus() : show(tabStop, "last")),
      Home: () => (onItem ? list[0].focus() : names()[0].focus()),
      End: () => (onItem ? list.at(-1)!.focus() : names().at(-1)!.focus()),
      Escape: close,
    };
    // Keep every key pressed here away from the page, where Delete and the arrows change the selected block.
    e.stopPropagation();
    if (e.key === "Tab") return setOpen(null);
    if (!actions[e.key]) return;
    e.preventDefault();
    actions[e.key]();
  }

  return (
    <div ref={bar} role="menubar" aria-label={label} className="flex items-center" onKeyDown={onKeyDown}>
      {menus.map((menu, i) => (
        <div key={menu.label} className="relative">
          <button
            type="button"
            role="menuitem"
            data-menu-name
            aria-haspopup="menu"
            aria-expanded={open === i}
            tabIndex={tabStop === i ? 0 : -1}
            onFocus={() => setTabStop(i)}
            // A click with no mouse behind it (detail 0) is Enter or Space, so move into the menu.
            onClick={(e) => (open === i ? setOpen(null) : show(i, e.detail === 0 ? "first" : "name"))}
            onPointerEnter={(e) => e.pointerType === "mouse" && open !== null && open !== i && show(i, "name")}
            className={`rounded px-3 py-1 text-sm ${open === i ? "bg-neutral-200" : "hover:bg-neutral-100"}`}
          >
            {menu.label}
          </button>
          {open === i && (
            <div
              role="menu"
              aria-label={menu.label}
              className="absolute left-0 top-full z-50 mt-1 min-w-60 rounded-lg border border-neutral-300 bg-white p-1 text-sm shadow-xl"
            >
              {menu.items.map((item, n) =>
                item === "separator" ? (
                  <div key={n} role="separator" className="mx-2 my-1 border-t border-neutral-200" />
                ) : (
                  <Item key={item.label} item={item} onDone={close} />
                ),
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function Item({ item, onDone }: { item: Exclude<MenuItem, "separator">; onDone: () => void }) {
  const shared = {
    role: "menuitem",
    "data-menu-item": true,
    tabIndex: -1,
    "aria-disabled": item.disabled || undefined,
    className: `flex w-full items-center justify-between gap-6 whitespace-nowrap rounded px-3 py-1 text-left outline-none ${
      item.disabled ? "text-neutral-400" : "hover:bg-blue-600 hover:text-white focus:bg-blue-600 focus:text-white"
    }`,
  };
  const inside = (
    <>
      {item.label}
      {item.shortcut && <span className="opacity-60">{item.shortcut}</span>}
    </>
  );
  if (item.href) {
    return (
      <a {...shared} href={item.href} target="_blank" onClick={onDone}>
        {inside}
      </a>
    );
  }
  return (
    <button
      {...shared}
      type="button"
      onClick={() => {
        if (item.disabled) return;
        onDone(); // first, so a box the item opens can take the keyboard
        item.onSelect?.();
      }}
    >
      {inside}
    </button>
  );
}
