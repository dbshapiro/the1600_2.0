"use client";
import { useState, useTransition, type ReactNode } from "react";
import { unstable_rethrow } from "next/navigation";
import type { SavedTheme } from "./theme";

export const btn = "rounded border border-neutral-300 bg-white px-2.5 py-1 text-sm hover:bg-neutral-50 disabled:opacity-50";
export const btnDark = "rounded bg-neutral-900 px-2.5 py-1 text-sm text-white hover:bg-neutral-700 disabled:opacity-50";

/** The open box: one theme's options (in Themes), or the form for a new theme (in Colors). */
type Panel = { kind: "create" } | { kind: "options" | "rename" | "update" | "delete"; theme: SavedTheme };

export const focus = (id: string) => document.getElementById(id)?.focus();

/**
 * What the Themes panel and the "Save as new theme…" button share. The editor
 * calls this once and hands the result to both, so there is only one `panel`:
 * opening a box in one place closes the box in the other.
 */
export function useThemeBox() {
  const [panel, setPanel] = useState<Panel | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The last success message, and whether it belongs by the "Save as new theme…" button or in Themes. */
  const [done, setDone] = useState<{ text: string; by: "create" | "themes" } | null>(null);
  const [pending, start] = useTransition();

  function show(next: Panel) {
    setPanel(next);
    setError(null);
    setDone(null);
  }

  /** Close the box and put the keyboard back on the button that opened it. */
  function close() {
    setPanel(null);
    setError(null);
    if (panel) focus(panel.kind === "create" ? "new-theme" : `theme-options-${panel.theme.id}`);
  }

  function run(action: () => Promise<{ ok: true; id: string } | { ok: false; error: string }>, message: string, after?: (id: string) => void) {
    setError(null);
    start(async () => {
      try {
        const r = await action();
        if (!r.ok) return setError(r.error);
        after?.(r.id);
        close();
        setDone({ text: message, by: panel?.kind === "create" ? "create" : "themes" });
      } catch (e) {
        unstable_rethrow(e); // redirect() to the login page travels as an error; let Next.js handle it
        setError("Something went wrong, so this may not have been saved. Reload the page to check.");
      }
    });
  }

  return { panel, error, done, pending, show, close, run };
}

export type ThemeBoxState = ReturnType<typeof useThemeBox>;

/** The gray box itself: Escape closes it, and any error shows at the bottom. */
export function ThemeBox({ box, label, children }: { box: ThemeBoxState; label: string; children: ReactNode }) {
  return (
    <div
      role="group"
      aria-label={label}
      className="space-y-2 rounded border border-neutral-200 bg-neutral-50 p-3 text-sm"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !box.pending) box.close();
      }}
    >
      {children}
      {box.error && (
        <p id="theme-error" role="alert" className="text-red-600">
          {box.error}
        </p>
      )}
    </div>
  );
}

/** One text box for a theme's name, used for both a new theme and a rename. */
export function NameForm({
  box,
  id,
  label,
  submit,
  startName = "",
  onSubmit,
}: {
  box: ThemeBoxState;
  id: string;
  label: string;
  submit: string;
  startName?: string;
  onSubmit: (name: string) => void;
}) {
  const [name, setName] = useState(startName);
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(name);
      }}
    >
      <label htmlFor={id} className="block font-medium">
        {label}
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <input
          id={id}
          autoFocus
          onFocus={(e) => e.target.select()}
          autoComplete="off"
          value={name}
          maxLength={60}
          aria-invalid={!!box.error}
          aria-describedby={box.error ? "theme-error" : undefined}
          onChange={(e) => setName(e.target.value)}
          className="min-w-0 flex-1 basis-40 rounded border border-neutral-300 bg-white px-2 py-1"
        />
        <button disabled={box.pending} className={btnDark}>
          {box.pending ? "Saving…" : submit}
        </button>
        <button type="button" className={btn} disabled={box.pending} onClick={box.close}>
          Cancel
        </button>
      </div>
    </form>
  );
}
