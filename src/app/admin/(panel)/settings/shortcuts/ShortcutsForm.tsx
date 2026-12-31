"use client";
import { useEffect, useState, useTransition } from "react";
import { useAllKeys, useIsMac } from "@/components/admin/Shortcuts";
import { clashWith, keysOf, keysProblem, showKeys, type CustomKeys } from "@/lib/shortcuts/keys";
import { SHORTCUTS, type ShortcutId } from "@/lib/shortcuts/list";
import { saveShortcutsAction } from "./actions";

type Note = { id: ShortcutId | null; kind: "ok" | "error"; text: string; /** Keys another shortcut has, offered as "Use it here instead". */ take?: string };

const link = "rounded px-2 py-1 text-neutral-600 hover:bg-neutral-100 disabled:opacity-40";

export function ShortcutsForm() {
  const saved = useAllKeys();
  const isMac = useIsMac();
  const [recording, setRecording] = useState<ShortcutId | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [pending, start] = useTransition();

  const groups = [...new Set(SHORTCUTS.map((s) => s.group))];
  const changed = SHORTCUTS.some((s) => saved[s.id] !== s.keys);

  /** Save these changes on top of what's there now. */
  function save(changes: CustomKeys, done: Note) {
    const next = { ...saved, ...changes };
    // Keep only what differs, so people get better starting keys if those ever change.
    const custom = Object.fromEntries(SHORTCUTS.filter((s) => next[s.id] !== s.keys).map((s) => [s.id, next[s.id]])) as CustomKeys;
    setNote(null);
    start(async () => {
      const r = await saveShortcutsAction(custom).catch(() => ({ ok: false as const, message: "Couldn’t reach the site, so nothing was saved. Try again." }));
      setNote(r.ok ? done : { id: done.id, kind: "error", text: r.message });
    });
  }

  function choose(id: ShortcutId, keys: string) {
    setRecording(null);
    const problem = keysProblem(keys);
    if (problem) return setNote({ id, kind: "error", text: `${showKeys(keys, isMac)}: ${problem}` });
    const other = clashWith(id, keys, saved);
    if (other) return setNote({ id, kind: "error", text: `${showKeys(keys, isMac)} is already used for “${other.label}”.`, take: keys });
    if (keys !== saved[id]) save({ [id]: keys }, { id, kind: "ok", text: "Saved." });
  }

  // While recording, catch every key before the page or the menus see it.
  useEffect(() => {
    if (!recording) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Tab") return setRecording(null);
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") return setRecording(null);
      if (["Meta", "Control", "Shift", "Alt"].includes(e.key)) return; // the rest is still coming
      const keys = keysOf(e, isMac);
      if (keys) choose(recording, keys);
      else setNote({ id: recording, kind: "error", text: `Hold ${isMac ? "⌘" : "Ctrl"} and press another key.` });
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  return (
    <div className="space-y-6 text-sm">
      {groups.map((group) => (
        <section key={group}>
          <h2 className="mb-2 font-semibold text-neutral-700">{group}</h2>
          <ul className="divide-y rounded-lg border bg-white">
            {SHORTCUTS.filter((s) => s.group === group).map((s) => {
              const keys = saved[s.id];
              const mine = note?.id === s.id ? note : null;
              const other = mine?.take ? clashWith(s.id, mine.take, saved) : undefined;
              return (
                <li key={s.id} className="px-4 py-2">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="min-w-40 flex-1">{s.label}</span>
                    {keys !== s.keys && (
                      <button
                        type="button"
                        className={link}
                        disabled={pending}
                        aria-label={`Reset ${s.label}`}
                        onClick={() => choose(s.id, s.keys)}
                      >
                        Reset{s.keys && ` to ${showKeys(s.keys, isMac)}`}
                      </button>
                    )}
                    {keys && (
                      <button type="button" className={link} disabled={pending} aria-label={`Turn off ${s.label}`} onClick={() => choose(s.id, "")}>
                        Turn off
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={pending}
                      aria-label={`Change ${s.label}, now ${showKeys(keys, isMac) || "none"}`}
                      onClick={() => {
                        setNote(null);
                        setRecording(recording === s.id ? null : s.id);
                      }}
                      onBlur={() => setRecording((r) => (r === s.id ? null : r))}
                      className={`w-32 rounded border px-3 py-1.5 text-center disabled:opacity-50 ${
                        recording === s.id ? "border-blue-600 bg-blue-50 text-blue-700" : "border-neutral-300 hover:bg-neutral-50"
                      }`}
                    >
                      {recording === s.id ? "Press keys…" : showKeys(keys, isMac) || <span className="text-neutral-400">None</span>}
                    </button>
                  </div>
                  {mine && (
                    <p role="status" className={`mt-1 ${mine.kind === "error" ? "text-red-600" : "text-green-700"}`}>
                      {mine.text}{" "}
                      {other && (
                        <button
                          type="button"
                          className="underline disabled:opacity-50"
                          disabled={pending}
                          onClick={() => save({ [s.id]: mine.take, [other.id]: "" }, { id: s.id, kind: "ok", text: `Saved. “${other.label}” no longer has a shortcut.` })}
                        >
                          Use it here instead
                        </button>
                      )}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      <div className="flex flex-wrap items-center gap-2">
        {confirmReset ? (
          <>
            <span>Put every shortcut back to how it started?</span>
            <button
              type="button"
              className="rounded bg-neutral-900 px-3 py-1.5 text-white disabled:opacity-50"
              disabled={pending}
              onClick={() => {
                setConfirmReset(false);
                save(Object.fromEntries(SHORTCUTS.map((s) => [s.id, s.keys])), { id: null, kind: "ok", text: "All shortcuts are back to how they started." });
              }}
            >
              Reset all
            </button>
            <button type="button" className={link} onClick={() => setConfirmReset(false)}>
              Cancel
            </button>
          </>
        ) : (
          <button type="button" className="rounded border border-neutral-300 bg-white px-3 py-1.5 hover:bg-neutral-50 disabled:opacity-50" disabled={!changed || pending} onClick={() => setConfirmReset(true)}>
            Reset all…
          </button>
        )}
        {note && note.id === null && (
          <p role="status" className={note.kind === "error" ? "text-red-600" : "text-green-700"}>
            {note.text}
          </p>
        )}
      </div>
      <p className="text-neutral-500">While choosing, press Esc to cancel. Some keys, like {showKeys("mod+w", isMac)}, belong to your browser and can’t be used.</p>
    </div>
  );
}
