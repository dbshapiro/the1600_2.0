"use client";
import { useEffect, useState, useTransition } from "react";
import type { FlagView } from "@/lib/import/flags";
import { resolveFlag } from "@/app/admin/(panel)/flags/actions";
import { findInRichText, findInTextarea, highlightAnchors } from "./find";

/**
 * Review flags ("text may be missing here"). Admin-only. Each flag shows why
 * it was raised and the text just before the problem spot; "Show me" jumps to
 * that spot. "Mark resolved" is saved to the database right away, so flags
 * stay until someone resolves them — closing the tab doesn't lose them.
 *
 * target tells "Show me" where the text lives:
 *  - { kind: "textarea", get } for the import review screen's plain textareas
 *  - { kind: "rich", containerId } for the article editor (Tiptap); unresolved
 *    anchors are also highlighted in yellow there.
 */
export type FlagTarget =
  | { kind: "textarea"; get: (field: string) => HTMLTextAreaElement | null }
  | { kind: "rich"; containerId: (field: string) => string };

export function FlagList({
  flags: initial,
  target,
  title = "Things to check",
  compact = false,
  onChange,
}: {
  flags: FlagView[];
  target?: FlagTarget;
  title?: string;
  compact?: boolean;
  onChange?: (flags: FlagView[]) => void;
}) {
  const [flags, setFlags] = useState(initial);
  const [showResolved, setShowResolved] = useState(false);
  const [notFound, setNotFound] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  useEffect(() => setFlags(initial), [initial]);

  const open = flags.filter((f) => !f.resolvedAt);
  const resolved = flags.filter((f) => f.resolvedAt);

  // Yellow highlights in the rich-text editor for every open flag.
  const richTarget = target?.kind === "rich" ? target : null;
  const anchorsKey = open.map((f) => `${f.field}:${f.anchorText}`).join("|");
  useEffect(() => {
    if (!richTarget) return;
    return highlightAnchors(open.filter((f) => f.anchorText).map((f) => ({ containerId: richTarget.containerId(f.field), anchor: f.anchorText })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anchorsKey]);

  function toggle(f: FlagView) {
    setError(null);
    startTransition(async () => {
      try {
        const updated = await resolveFlag(f.id, !f.resolvedAt);
        const next = flags.map((x) => (x.id === f.id ? updated : x));
        setFlags(next);
        onChange?.(next);
      } catch (e) {
        setError((e as Error).message);
      }
    });
  }

  function show(f: FlagView) {
    setNotFound(null);
    if (!target || !f.anchorText) return;
    const ok = target.kind === "textarea" ? findInTextarea(target.get(f.field), f.anchorText) : findInRichText(target.containerId(f.field), f.anchorText);
    if (!ok) setNotFound(f.id);
  }

  if (!flags.length) return null;
  return (
    <section className={`rounded border ${open.length ? "border-amber-300 bg-amber-50" : "border-neutral-200 bg-neutral-50"} ${compact ? "p-2" : "p-3"} space-y-2`}>
      <div className="flex items-center gap-2 text-sm">
        <span className="font-medium">{open.length ? `⚑ ${title}: ${open.length}` : `✓ All ${flags.length} flag${flags.length === 1 ? "" : "s"} resolved`}</span>
        {resolved.length > 0 && (
          <button type="button" className="ml-auto text-xs underline text-neutral-600" onClick={() => setShowResolved(!showResolved)}>
            {showResolved ? "Hide" : "Show"} {resolved.length} resolved
          </button>
        )}
      </div>
      {error && <p className="text-xs text-red-700">{error}</p>}
      <ul className="space-y-2">
        {[...open, ...(showResolved ? resolved : [])].map((f) => (
          <li key={f.id} className={`rounded bg-white/80 px-3 py-2 text-sm ${f.resolvedAt ? "opacity-60" : ""}`}>
            <div className="flex flex-wrap items-start gap-2">
              <span className="rounded bg-neutral-100 px-1.5 py-0.5 text-[11px] uppercase tracking-wide text-neutral-600">
                {f.kind === "UNPLACED_TEXT" ? "unplaced text" : f.kind === "MISSING_TEXT" ? `missing? · ${f.field}` : f.field}
              </span>
              <p className="flex-1 min-w-48">{f.message}</p>
              <div className="flex gap-2 text-xs">
                {target && f.anchorText && f.kind !== "UNPLACED_TEXT" && (
                  <button type="button" className="rounded border bg-white px-2 py-0.5 hover:bg-neutral-50" onClick={() => show(f)}>
                    Show me
                  </button>
                )}
                <button
                  type="button"
                  disabled={pending}
                  className={`rounded px-2 py-0.5 ${f.resolvedAt ? "border bg-white" : "bg-neutral-900 text-white"} disabled:opacity-50`}
                  onClick={() => toggle(f)}
                >
                  {f.resolvedAt ? "Reopen" : "Mark resolved"}
                </button>
              </div>
            </div>
            {f.anchorText && (
              <p className="mt-1 font-serif text-xs text-neutral-600">
                {f.kind === "UNPLACED_TEXT" ? (
                  <span className="whitespace-pre-wrap">“{f.anchorText}”</span>
                ) : (
                  <>
                    …{f.anchorText.split("\n").pop()}
                    <span className="ml-1 rounded bg-amber-200 px-1 font-sans text-[10px] text-amber-900">⚑ here</span>
                  </>
                )}
              </p>
            )}
            {notFound === f.id && <p className="mt-1 text-xs text-neutral-500">That text has changed since the flag was raised, so it can&apos;t be located any more.</p>}
            {f.resolvedAt && <p className="mt-1 text-xs text-neutral-500">Resolved {new Date(f.resolvedAt).toLocaleString()} by {f.resolvedBy}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}
