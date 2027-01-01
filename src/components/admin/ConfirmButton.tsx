"use client";
import { useState } from "react";

/**
 * A destructive button with an inline "Are you sure?" step (instead of
 * window.confirm). First click reveals Yes/Cancel; Yes runs onConfirm.
 */
export function ConfirmButton({
  onConfirm,
  children,
  question = "Are you sure?",
  confirmLabel = "Yes, delete",
  disabled,
  pending,
  label,
  className = "text-sm text-red-600 hover:underline",
}: {
  onConfirm: () => void;
  children: React.ReactNode;
  question?: React.ReactNode;
  confirmLabel?: string;
  disabled?: boolean;
  pending?: boolean;
  /** The accessible name, for when `children` is only an icon. */
  label?: string;
  className?: string;
}) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button
        type="button"
        aria-label={pending ? undefined : label} // while pending, the text is its name
        disabled={disabled || pending}
        onClick={() => setAsking(true)}
        className={`${className} disabled:opacity-50`}
      >
        {pending ? "Working…" : children}
      </button>
    );
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-2 rounded border border-red-200 bg-red-50 px-2 py-1 text-sm">
      <span className="text-red-800">{question}</span>
      <button
        type="button"
        onClick={() => {
          setAsking(false);
          onConfirm();
        }}
        className="rounded bg-red-600 px-2 py-0.5 text-white hover:bg-red-700"
      >
        {confirmLabel}
      </button>
      <button type="button" onClick={() => setAsking(false)} className="text-neutral-600 hover:underline">
        Cancel
      </button>
    </span>
  );
}
