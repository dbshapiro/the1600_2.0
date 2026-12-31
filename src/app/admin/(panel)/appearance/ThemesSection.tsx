"use client";
import type { ReactNode } from "react";
import { deleteTheme, renameTheme, updateTheme } from "./actions";
import { activeTheme, themeValues, type SavedTheme, type ThemeValues } from "./theme";
import { btn, btnDark, focus, NameForm, ThemeBox, type ThemeBoxState } from "./theme-box";

const btnRed = "rounded bg-red-600 px-2.5 py-1 text-sm text-white hover:bg-red-700 disabled:opacity-50";

/**
 * Saved themes: click one to fill in the editor, "⋯" to change it. `themes`
 * comes straight from the server, which sends a new list after every change.
 * The button that saves a new theme is in Colors; see SaveTheme.
 */
export function ThemesSection({
  box,
  themes,
  values,
  clickedId,
  onPick,
  reset,
}: {
  box: ThemeBoxState;
  themes: SavedTheme[];
  /** The colors and fonts showing in the editor. */
  values: ThemeValues;
  clickedId: string | null;
  /** `look` is left out when the editor already shows this theme. */
  onPick: (id: string, look?: ThemeValues) => void;
  reset: ReactNode;
}) {
  const { pending, show, close, run } = box;
  const active = activeTheme(themes, values, clickedId);
  // The new-theme form shares `box` but shows in Colors, so ignore it here.
  const panel = box.panel?.kind === "create" ? null : box.panel;
  const target = panel?.theme;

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
        {/* tabIndex -1 lets code focus the heading (after a delete) without adding a Tab stop. */}
        <h2 id="themes-heading" tabIndex={-1} className="font-semibold">
          Themes
        </h2>
        {reset}
      </div>
      <p className="text-xs text-neutral-500">
        Click a theme to fill in the colors and fonts below. The live site only changes when you click Save at the top of the page.
      </p>

      {themes.length === 0 && (
        <p className="text-sm text-neutral-600">No themes yet. Choose colors and fonts below, then click “Save as new theme…” at the bottom of Colors.</p>
      )}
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
        <ThemeBox box={box} label={`Options for ${panel.theme.name}`}>
          {panel.kind === "options" && (
            <div key={panel.theme.id} className="space-y-2">
              <p className="wrap-anywhere font-medium">{panel.theme.name}</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" autoFocus className={btn} onClick={() => show({ ...panel, kind: "rename" })}>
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

          {panel.kind === "rename" && (
            <NameForm
              box={box}
              id="rename-theme"
              label="Rename theme"
              submit="Save name"
              startName={panel.theme.name}
              onSubmit={(name) => run(() => renameTheme({ id: panel.theme.id, name }), "Theme renamed.")}
            />
          )}

          {panel.kind === "update" &&
            confirm("update", <>Replace the colors and fonts saved in “{panel.theme.name}” with the ones showing now?</>, "Replace", btnDark, () =>
              run(() => updateTheme({ id: panel.theme.id, look: themeValues(values) }), "Theme updated. The live site hasn't changed.", onPick),
            )}

          {panel.kind === "delete" &&
            confirm("delete", <>Delete “{panel.theme.name}”? This can&apos;t be undone. The live site won&apos;t change.</>, "Delete", btnRed, () =>
              run(
                () => deleteTheme({ id: panel.theme.id }),
                "Theme deleted. The live site hasn't changed.",
                () => setTimeout(() => focus("themes-heading")), // its own button is about to disappear
              ),
            )}
        </ThemeBox>
      )}

      {/* Always on the page, so screen readers notice new text; -mt-3 cancels the gap above it while empty. */}
      <p role="status" className="text-sm text-green-700 empty:-mt-3">
        {box.done?.by === "themes" && box.done.text}
      </p>
    </section>
  );
}
