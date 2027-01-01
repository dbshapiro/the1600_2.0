"use client";
import { useState, useTransition } from "react";
import type { SnapshotSummary } from "./snapshots";

type Confirm = { id: string; kind: "restore" | "delete" } | null;

/**
 * Saved versions of the front page. Confirmation happens inline (a second
 * button appears) instead of window.confirm, which is easy to click through
 * and can't be styled.
 */
export function SnapshotsPanel({
  snapshots,
  dirty,
  busy,
  onRestore,
  onRename,
  onDelete,
}: {
  snapshots: SnapshotSummary[];
  dirty: boolean;
  /** The page is being saved or exported, so anything that changes the draft or snapshots waits. */
  busy: boolean;
  onRestore: (id: string) => Promise<void>;
  /** Says whether it worked. */
  onRename: (id: string, name: string) => Promise<boolean>;
  onDelete: (id: string) => Promise<void>;
}) {
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [working, start] = useTransition();
  const pending = working || busy;

  if (snapshots.length === 0) {
    return (
      <p className="pb-5 text-neutral-500">
        No snapshots yet. File → Save snapshot… stores the current layout; every Publish also saves one automatically.
      </p>
    );
  }

  return (
    <ul className="mb-5 divide-y rounded border border-neutral-200">
      {snapshots.map((s) => (
        <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
          <div className="min-w-0 flex-1">
            {editing?.id === s.id ? (
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  start(async () => {
                    // If it failed, keep the new name so it can be tried again.
                    if (await onRename(s.id, editing.name)) setEditing(null);
                  });
                }}
              >
                <input
                  autoFocus
                  aria-label="Snapshot name"
                  value={editing.name}
                  maxLength={120}
                  onChange={(e) => setEditing({ id: s.id, name: e.target.value })}
                  className="min-w-0 flex-1 rounded border border-neutral-300 px-2 py-1"
                />
                <button disabled={pending || !editing.name.trim()} className="rounded bg-neutral-900 px-2 py-1 text-white">
                  Save
                </button>
                <button type="button" disabled={pending} onClick={() => setEditing(null)} className="px-2 py-1 text-neutral-600">
                  Cancel
                </button>
              </form>
            ) : (
              <>
                <p className="truncate font-medium">{s.name}</p>
                <p className="text-xs text-neutral-500">
                  {new Date(s.createdAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })} ·{" "}
                  {s.blockCount} block{s.blockCount === 1 ? "" : "s"}
                </p>
              </>
            )}
          </div>

          {confirm?.id === s.id ? (
            // The key makes React draw new buttons instead of reusing the ones below, so autoFocus works.
            <div key="confirm" className="flex items-center gap-2">
              <span className="text-xs text-neutral-600">
                {confirm.kind === "restore"
                  ? dirty
                    ? "Replace the draft? Your unsaved changes will be lost."
                    : "Replace the current draft with this snapshot?"
                  : "Delete this snapshot permanently?"}
              </span>
              <button
                type="button"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    if (confirm.kind === "restore") await onRestore(s.id);
                    else await onDelete(s.id);
                    setConfirm(null);
                  })
                }
                className={`rounded px-2 py-1 text-white ${confirm.kind === "delete" ? "bg-red-600" : "bg-neutral-900"}`}
              >
                {working ? "Working…" : confirm.kind === "restore" ? "Restore" : "Delete"}
              </button>
              <button type="button" autoFocus disabled={pending} onClick={() => setConfirm(null)} className="px-2 py-1 text-neutral-600">
                Cancel
              </button>
            </div>
          ) : (
            editing?.id !== s.id && (
              <div className="flex items-center gap-1">
                <a
                  href={`/preview/homepage?snapshot=${s.id}`}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded px-2 py-1 hover:bg-neutral-100"
                >
                  Preview ↗
                </a>
                <button
                  type="button"
                  onClick={() => setConfirm({ id: s.id, kind: "restore" })}
                  className="rounded px-2 py-1 hover:bg-neutral-100"
                >
                  Restore to draft
                </button>
                <button
                  type="button"
                  onClick={() => setEditing({ id: s.id, name: s.name })}
                  className="rounded px-2 py-1 hover:bg-neutral-100"
                >
                  Rename
                </button>
                <button
                  type="button"
                  onClick={() => setConfirm({ id: s.id, kind: "delete" })}
                  className="rounded px-2 py-1 text-red-600 hover:bg-red-50"
                >
                  Delete
                </button>
              </div>
            )
          )}
        </li>
      ))}
    </ul>
  );
}
