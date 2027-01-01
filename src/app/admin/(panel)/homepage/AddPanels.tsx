"use client";
import { useState, useTransition } from "react";

const btn = "rounded border border-neutral-300 bg-white px-3 py-1.5 text-sm hover:bg-neutral-50 disabled:opacity-50";
const primary = "rounded bg-neutral-900 px-3 py-1.5 text-sm text-white hover:bg-neutral-700 disabled:opacity-50";

/** Name prompt for "Save snapshot…". */
export function SnapshotNamePanel({
  defaultName,
  onSave,
  onClose,
}: {
  defaultName: string;
  onSave: (name: string) => Promise<string | null>;
  onClose: () => void;
}) {
  const [name, setName] = useState(defaultName);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="space-y-2 text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => setError(await onSave(name)));
      }}
    >
      <label className="block">
        <span className="mb-1 block font-medium">Snapshot name</span>
        <input
          autoFocus
          value={name}
          maxLength={120}
          onChange={(e) => setName(e.target.value)}
          className="w-full rounded border border-neutral-300 px-2 py-1.5"
        />
      </label>
      <p className="text-xs text-neutral-500">Saves the layout currently on the canvas so you can restore it later.</p>
      {error && <p className="text-red-600">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={pending || !name.trim()} className={primary}>
          {pending ? "Saving…" : "Save snapshot"}
        </button>
        <button type="button" onClick={onClose} className={btn}>
          Cancel
        </button>
      </div>
    </form>
  );
}
