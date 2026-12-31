"use client";
import { createTheme } from "./actions";
import { themeValues, type ThemeValues } from "./theme";
import { btn, NameForm, ThemeBox, type ThemeBoxState } from "./theme-box";

/** "Save as new theme…" at the bottom of Colors. The name form opens just above the button. */
export function SaveTheme({
  box,
  values,
  onPick,
}: {
  box: ThemeBoxState;
  /** The colors and fonts showing in the editor. */
  values: ThemeValues;
  /** Marks the new theme as the selected one. */
  onPick: (id: string) => void;
}) {
  const open = box.panel?.kind === "create";
  return (
    <>
      {open && (
        <ThemeBox box={box} label="New theme">
          <NameForm
            box={box}
            id="new-theme-name"
            label="Name this theme"
            submit="Save theme"
            onSubmit={(name) => box.run(() => createTheme({ name, look: themeValues(values) }), "Theme saved. The live site hasn't changed.", onPick)}
          />
          <p className="text-xs text-neutral-500">Keeps the colors and fonts showing now, to use again later. This doesn&apos;t change the live site.</p>
        </ThemeBox>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" id="new-theme" className={btn} aria-expanded={open} onClick={() => !box.pending && (open ? box.close() : box.show({ kind: "create" }))}>
          Save as new theme…
        </button>
        <p role="status" className="text-sm text-green-700">
          {box.done?.by === "create" && box.done.text}
        </p>
      </div>
    </>
  );
}
