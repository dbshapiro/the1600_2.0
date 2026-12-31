"use client";
import { MAX_MERGE } from "@/lib/merge/plan";
import { btnPrimary, card } from "./ui";

/**
 * Sits above a list with tick boxes: shows what's ticked and the Merge button.
 * It follows you down a long list, but only once something is ticked.
 */
export function MergeBar({
  plural,
  hint,
  ticked,
  onMerge,
  onClear,
}: {
  plural: string;
  hint: string;
  ticked: { id: string; name: string }[];
  onMerge: () => void;
  onClear: () => void;
}) {
  const n = ticked.length;
  const tooMany = n > MAX_MERGE;
  return (
    <div className={`${card} flex flex-wrap items-center gap-x-3 gap-y-2 p-3 text-sm ${n ? "sticky top-2 z-20 shadow-sm" : ""}`}>
      <p aria-live="polite" className="min-w-0 flex-1 basis-60 break-words text-neutral-600">
        {n === 0 ? (
          hint
        ) : (
          <>
            <span className="font-medium text-neutral-900">{n} ticked:</span> {ticked.map((t) => t.name).join(", ")}.{" "}
            {n === 1 && "Tick at least one more to merge."}
            {tooMany && `You can merge up to ${MAX_MERGE} at a time.`}
          </>
        )}
      </p>
      {n > 0 && (
        <button type="button" onClick={onClear} className="text-neutral-600 hover:underline">
          Clear
        </button>
      )}
      <button type="button" disabled={n < 2 || tooMany} onClick={onMerge} className={btnPrimary}>
        {n < 2 ? `Merge ${plural}…` : `Merge ${n} ${plural}…`}
      </button>
    </div>
  );
}
