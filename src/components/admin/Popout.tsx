"use client";
import { useEffect, useId, useLayoutEffect, useRef, type ReactNode } from "react";

/** True while a pop-out is open. Keys that act on the page should check this first. */
export const popoutIsOpen = () => !!document.querySelector("dialog[open]");

/**
 * A window floating over the page, which is dimmed and can't be used until it
 * closes. Render it to open it; stop rendering it (in `onClose`) to close it.
 * <dialog> is the browser's own modal: it keeps the Tab key inside and gives
 * focus back to whatever had it before.
 *
 * Two things the contents can mark:
 * - `data-focus`: start the keyboard here. Otherwise it starts on ✕.
 * - `data-unsaved`: there's work here, so a stray click outside won't close it.
 */
export function Popout({
  title,
  width = "max-w-md",
  busy = false,
  message,
  onClose,
  children,
}: {
  title: string;
  width?: string;
  /** Something is being saved, so it can't be closed yet. */
  busy?: boolean;
  /** What just happened. The page's own messages are hard to see behind this. */
  message?: { kind: "ok" | "error"; text: string } | null;
  onClose: () => void;
  children: ReactNode;
}) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const pressedOutside = useRef(false);

  // A layout effect, because its cleanup runs while the dialog is still on the
  // page. Only then can close() give focus back.
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    el.querySelector<HTMLElement>("[data-focus]")?.focus();
    return () => el.close();
  }, []);

  const close = () => !busy && onClose();

  // Escape is handled here and not left to the browser, which closes a dialog
  // on the second press even when told not to. Something inside that uses
  // Escape itself (like an open list) calls preventDefault() to keep it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      // Other ways to ask for it to close, like Android's Back button.
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      // The contents cover the whole dialog, so a press on the dialog itself is on the dimmed page around it.
      // Checking where the press began means selecting text and letting go outside doesn't count.
      onPointerDown={(e) => (pressedOutside.current = e.target === e.currentTarget)}
      onClick={(e) => {
        if (pressedOutside.current && e.target === e.currentTarget && !e.currentTarget.querySelector("[data-unsaved]")) close();
      }}
      className={`m-auto w-[calc(100%-2rem)] ${width} rounded-lg border bg-white text-left text-sm text-neutral-800 shadow-lg backdrop:bg-black/40`}
    >
      <div className="flex max-h-[calc(100dvh-4rem)] flex-col">
        <div className="flex items-start justify-between gap-3 p-5 pb-3">
          <h2 id={titleId} className="text-lg font-semibold">
            {title}
          </h2>
          <button
            type="button"
            aria-label="Close"
            disabled={busy}
            className="rounded px-2 py-1 text-neutral-500 hover:bg-neutral-100 disabled:opacity-50"
            onClick={close}
          >
            ✕
          </button>
        </div>
        {message && (
          <p
            role={message.kind === "error" ? "alert" : "status"}
            className={`mx-5 mb-3 rounded border p-3 ${message.kind === "error" ? "border-red-200 bg-red-50 text-red-800" : "border-green-200 bg-green-50 text-green-800"}`}
          >
            {message.text}
          </p>
        )}
        <div className="overflow-y-auto overscroll-contain px-5">{children}</div>
      </div>
    </dialog>
  );
}

/** The row of buttons that ends a pop-out. It stays in view when the rest has to scroll. */
export function PopoutButtons({ children }: { children: ReactNode }) {
  return <div className="sticky bottom-0 -mx-5 mt-4 flex flex-wrap items-center justify-end gap-2 border-t bg-white px-5 py-4">{children}</div>;
}
