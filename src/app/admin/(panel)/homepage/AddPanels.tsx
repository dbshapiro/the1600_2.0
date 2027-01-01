"use client";
import { useState } from "react";
import { fillPopout, PopoutButtons } from "@/components/admin/Popout";
import { btnPrimary, btnSecondary } from "@/components/admin/ui";

/** Name prompt for "Save snapshot…". */
export function SnapshotNamePanel({
  defaultName,
  busy,
  onSave,
  onClose,
}: {
  defaultName: string;
  busy: boolean;
  onSave: (name: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(defaultName);
  return (
    <form
      data-unsaved={name !== defaultName || undefined}
      className={`${fillPopout} space-y-2`}
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) onSave(name);
      }}
    >
      <label className="block">
        <span className="mb-1 block font-medium">Name</span>
        <input
          data-focus
          value={name}
          maxLength={120}
          onChange={(e) => setName(e.target.value)}
          className="w-full rounded border border-neutral-300 px-2 py-1.5"
        />
      </label>
      <p className="text-xs text-neutral-500">Saves the layout currently on the canvas so you can restore it later.</p>
      <PopoutButtons>
        <button type="button" disabled={busy} onClick={onClose} className={btnSecondary}>
          Cancel
        </button>
        <button type="submit" disabled={busy || !name.trim()} className={btnPrimary}>
          {busy ? "Saving…" : "Save snapshot"}
        </button>
      </PopoutButtons>
    </form>
  );
}
