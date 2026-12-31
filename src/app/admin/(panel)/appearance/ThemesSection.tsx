"use client";
import { useState, useTransition, type ReactNode } from "react";
import { unstable_rethrow } from "next/navigation";
import { createTheme, deleteTheme, renameTheme, updateTheme } from "./actions";
import { activeTheme, themeValues, type SavedTheme, type ThemeValues } from "./theme";

const btn = "rounded border border-neutral-300 bg-white px-2.5 py-1 text-sm hover:bg-neutral-50 disabled:opacity-50";
const btnDark = "rounded bg-neutral-900 px-2.5 py-1 text-sm text-white hover:bg-neutral-700 disabled:opacity-50";
const btnRed = "rounded bg-red-600 px-2.5 py-1 text-sm text-white hover:bg-red-700 disabled:opacity-50";

/** The box open under the list: one theme's options, or the form for a new theme. */
type Panel = { kind: "create" } | { kind: "options" | "rename" | "update" | "delete"; theme: SavedTheme };

const focus = (id: string) => document.getElementById(id)?.focus();

/**
 * Saved themes: click one to fill in the editor, "⋯" to change it. `themes`
 * comes straight from the server, which sends a new list after every change.
 */
export function ThemesSection({
  themes,
  values,
  clickedId,
  onPick,
  reset,
}: {
  themes: SavedTheme[];
  /** The colors and fonts showing in the editor. */
  values: ThemeValues;
  clickedId: string | null;
  /** `look` is left out when the editor already shows this theme. */
  onPick: (id: string, look?: ThemeValues) => void;
  reset: ReactNode;
}) {
  const [panel, setPanel] = useState<Panel | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState("");
  const [pending, start] = useTransition();
  const active = activeTheme(themes, values, clickedId);
  const target = panel && panel.kind !== "create" ? panel.theme : null;

  function show(next: Panel, startName = "") {
    setPanel(next);
    setName(startName);
    setError(null);
    setDone("");
  }

  /** Close the box and put the keyboard back on the button that opened it. */
  function close() {
    setPanel(null);
    setError(null);
    focus(target ? `theme-options-${target.id}` : "new-theme");
  }

  function run(action: () => Promise<{ ok: true; id: string } | { ok: false; error: string }>, message: string, after?: (id: string) => void) {
    setError(null);
    start(async () => {
      try {
        const r = await action();
        if (!r.ok) return setError(r.error);
        after?.(r.id);
        close();
        setDone(message);
      } catch (e) {
        unstable_rethrow(e); // redirect() to the login page travels as an error; let Next.js handle it
        setError("Something went wrong, so this may not have been saved. Reload the page to check.");
      }
    });
  }

  const nameForm = (id: string, label: string, submit: string, onSubmit: () => void) => (
    <form
      key={id}
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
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
          aria-invalid={!!error}
          aria-describedby={error ? "theme-error" : undefined}
          onChange={(e) => setName(e.target.value)}
          className="min-w-0 flex-1 basis-40 rounded border border-neutral-300 bg-white px-2 py-1"
        />
        <button disabled={pending} className={btnDark}>
          {pending ? "Saving…" : submit}
        </button>
        <button type="button" className={btn} disabled={pending} onClick={close}>
          Cancel
        </button>
      </div>
    </form>
  );

  const confirm = (kind: string, question: ReactNode, button: string, className: string, onConfirm: () => void) => (
    <div key={kind} className="space-y-2">
      <p id="theme-question" className="wrap-anywhere">
        {question}
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={className} disabled={pending} aria-describedby="theme-question" onClick={onConfirm}>
          {pending ? "Working…" : button}
        </button>
        <button type="button" autoFocus className={btn} disabled={pending} aria-describedby="theme-question" onClick={close}>
          Cancel
        </button>
      </div>
    </div>
  );

  return (
    <section className="space-y-3 rounded-lg border bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Themes</h2>
        {reset}
      </div>
      <p className="text-xs text-neutral-500">
        Click a theme to fill in the colors and fonts below. The live site only changes when you click Save at the top of the page.
      </p>

      {themes.length === 0 && <p className="text-sm text-neutral-600">No themes yet. Choose colors and fonts below, then save them as a theme.</p>}
      <ul className="flex flex-wrap gap-2">
        {themes.map((t) => (
          <li
            key={t.id}
            className={`flex max-w-full items-stretch rounded border text-sm ${
              active?.id === t.id ? "border-neutral-900 ring-1 ring-neutral-900" : "border-neutral-300"
            }`}
          >
            <button
              type="button"
              onClick={() => onPick(t.id, themeValues(t))}
              aria-pressed={active?.id === t.id}
              className="flex min-w-0 items-center gap-2 rounded-l py-1.5 pl-3 pr-2 text-left hover:bg-neutral-50"
            >
              <span className="flex shrink-0">
                {[t.colorPrimary, t.colorAccent, t.colorBg].map((c, i) => (
                  <span key={i} className="-ml-1 h-4 w-4 rounded-full border border-neutral-300 first:ml-0" style={{ background: c }} />
                ))}
              </span>
              <span className="min-w-0 wrap-anywhere">{t.name}</span>
            </button>
            <button
              type="button"
              id={`theme-options-${t.id}`}
              aria-label={`Options for ${t.name}`}
              title="Rename, update or delete"
              aria-expanded={target?.id === t.id}
              onClick={() => !pending && (target?.id === t.id ? close() : show({ kind: "options", theme: t }))}
              className={`shrink-0 rounded-r border-l border-neutral-200 px-2 text-neutral-600 hover:bg-neutral-100 ${target?.id === t.id ? "bg-neutral-100" : ""}`}
            >
              <span aria-hidden>⋯</span>
            </button>
          </li>
        ))}
      </ul>

      {panel && (
        <div
          role="group"
          aria-label={target ? `Options for ${target.name}` : "New theme"}
          className="space-y-2 rounded border border-neutral-200 bg-neutral-50 p-3 text-sm"
          onKeyDown={(e) => {
            if (e.key === "Escape" && !pending) close();
          }}
        >
          {panel.kind === "create" && (
            <>
              {nameForm("new-theme-name", "Name this theme", "Save theme", () =>
                run(() => createTheme({ name, look: themeValues(values) }), "Theme saved. The live site hasn't changed.", onPick),
              )}
              <p className="text-xs text-neutral-500">Keeps the colors and fonts showing now, to use again later. This doesn&apos;t change the live site.</p>
            </>
          )}

          {panel.kind === "options" && (
            <div key={panel.theme.id} className="space-y-2">
              <p className="wrap-anywhere font-medium">{panel.theme.name}</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" autoFocus className={btn} onClick={() => show({ ...panel, kind: "rename" }, panel.theme.name)}>
                  Rename
                </button>
                {activeTheme([panel.theme], values, null) === null && (
                  <button type="button" className={btn} onClick={() => show({ ...panel, kind: "update" })}>
                    Update to the colors and fonts showing now
                  </button>
                )}
                <button type="button" className={`${btn} text-red-600`} onClick={() => show({ ...panel, kind: "delete" })}>
                  Delete
                </button>
                <button type="button" className="px-2 py-1 text-neutral-600 hover:underline" onClick={close}>
                  Close
                </button>
              </div>
              {activeTheme([panel.theme], values, null) !== null && (
                <p className="text-xs text-neutral-500">To update this theme, first change the colors or fonts below, then come back here.</p>
              )}
            </div>
          )}

          {panel.kind === "rename" &&
            nameForm("rename-theme", "Rename theme", "Save name", () => run(() => renameTheme({ id: panel.theme.id, name }), "Theme renamed."))}

          {panel.kind === "update" &&
            confirm("update", <>Replace the colors and fonts saved in “{panel.theme.name}” with the ones showing now?</>, "Replace", btnDark, () =>
              run(() => updateTheme({ id: panel.theme.id, look: themeValues(values) }), "Theme updated. The live site hasn't changed.", onPick),
            )}

          {panel.kind === "delete" &&
            confirm("delete", <>Delete “{panel.theme.name}”? This can&apos;t be undone. The live site won&apos;t change.</>, "Delete", btnRed, () =>
              run(
                () => deleteTheme({ id: panel.theme.id }),
                "Theme deleted. The live site hasn't changed.",
                () => setTimeout(() => focus("new-theme")), // its own button is about to disappear
              ),
            )}

          {error && (
            <p id="theme-error" role="alert" className="text-red-600">
              {error}
            </p>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" id="new-theme" className={btn} aria-expanded={panel?.kind === "create"} onClick={() => !pending && (panel?.kind === "create" ? close() : show({ kind: "create" }))}>
          Save as new theme…
        </button>
        <p role="status" className="text-sm text-green-700">
          {done}
        </p>
      </div>
    </section>
  );
}
