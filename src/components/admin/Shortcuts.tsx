"use client";
import { createContext, useContext, useEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from "react";
import { keysOf, showKeys, withCustom, type CustomKeys } from "@/lib/shortcuts/keys";
import type { ShortcutId } from "@/lib/shortcuts/list";

const Keys = createContext(withCustom({}));

/** Gives every admin page the signed-in person's shortcuts. */
export function ShortcutsProvider({ custom, children }: { custom: CustomKeys; children: ReactNode }) {
  const keys = useMemo(() => withCustom(custom), [custom]);
  return <Keys value={keys}>{children}</Keys>;
}

/** The keys as saved, like "mod+s". For showing them to people, use useKeysFor. */
export const useAllKeys = () => useContext(Keys);

const never = () => () => {};
/** The server can't tell, so it assumes a Mac; other computers correct it as the page loads. */
export function useIsMac() {
  return useSyncExternalStore(never, () => /Mac|iP(hone|ad)/.test(navigator.platform), () => true);
}

/** What to show next to a button or menu item: keysFor("homepage.save") → "⌘S", or "" if turned off. */
export function useKeysFor() {
  const keys = useContext(Keys);
  const isMac = useIsMac();
  return (id: ShortcutId) => showKeys(keys[id], isMac);
}

/**
 * Run something when its keys are pressed:
 *   useShortcuts({ "homepage.save": dirty && save })
 * Give false for something that can't be done right now. The keys then do
 * nothing, rather than what the browser would do with them (⌘S saves the web page).
 */
export function useShortcuts(handlers: Partial<Record<ShortcutId, (() => unknown) | false>>) {
  const keys = useContext(Keys);
  const isMac = useIsMac();
  // Always the newest handlers, without re-attaching the listener on every render.
  const latest = useRef(handlers);
  useEffect(() => {
    latest.current = handlers;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const pressed = keysOf(e, isMac);
      const id = pressed && (Object.keys(latest.current) as ShortcutId[]).find((i) => keys[i] === pressed);
      if (!id) return;
      // On many European Windows keyboards, AltGr types characters like @ and }, and looks like Ctrl+Alt.
      if (!isMac && e.getModifierState("AltGraph")) return;
      e.preventDefault();
      const run = latest.current[id];
      if (run && !e.repeat) run(); // `repeat`: the keys are being held down
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [keys, isMac]);
}
