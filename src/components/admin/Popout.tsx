"use client";
import { useEffect, useId, useLayoutEffect, useRef, type PointerEvent, type ReactNode } from "react";
import { dragBox, keepInside, type Box, type Grab } from "./popout-box";

/** True while a pop-out is open. Keys that act on the page should check this first. */
export const popoutIsOpen = () => !!document.querySelector("dialog[open]");

/** Where each pop-out was last put, by title. Kept until the page is reloaded. */
const lastBox = new Map<string, Box>();

/** The edges and corners that resize a pop-out, along the inside of its border. */
const EDGES: { grab: Grab; className: string }[] = [
  { grab: { x: "left" }, className: "inset-y-0 left-0 w-1.5 cursor-ew-resize" },
  { grab: { x: "right" }, className: "inset-y-0 right-0 w-1.5 cursor-ew-resize" },
  { grab: { y: "bottom" }, className: "inset-x-0 bottom-0 h-1.5 cursor-ns-resize" },
  { grab: { x: "left", y: "bottom" }, className: "bottom-0 left-0 size-4 cursor-nesw-resize" },
  { grab: { x: "right", y: "bottom" }, className: "bottom-0 right-0 size-4 cursor-nwse-resize" },
];

/**
 * A window floating over the page, which can't be used until it closes. Drag
 * its title bar to move it and its edges to resize it.
 * Render it to open it; stop rendering it (in `onClose`) to close it.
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
  const view = () => ({ width: window.innerWidth, height: window.innerHeight });

  /** Put the window somewhere. Until this is first called, CSS centers it and fits it to its contents. */
  function place(box: Box) {
    const el = dialog.current!;
    lastBox.set(title, box);
    Object.assign(el.style, {
      margin: "0",
      left: `${box.left}px`,
      top: `${box.top}px`,
      // Scroll inside if what's in it grows, rather than run off the bottom.
      maxHeight: `calc(100dvh - ${box.top}px)`,
      ...(box.width && { width: `${box.width}px`, maxWidth: "100vw" }),
      ...(box.height && { height: `${box.height}px` }),
    });
  }

  function startDrag(e: PointerEvent<HTMLElement>, grab: Grab) {
    if (e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
    const handle = e.currentTarget;
    const { left, top, width, height } = dialog.current!.getBoundingClientRect();
    const { clientX, clientY } = e;
    const { width: setWidth, height: setHeight } = lastBox.get(title) ?? {};
    handle.setPointerCapture(e.pointerId); // keep following the pointer when it leaves the handle
    handle.onpointermove = (m) =>
      place(dragBox({ left, top, width, height }, grab, m.clientX - clientX, m.clientY - clientY, view(), { width: setWidth, height: setHeight }));
    handle.onlostpointercapture = () => (handle.onpointermove = null);
  }

  // A layout effect, because its cleanup runs while the dialog is still on the
  // page. Only then can close() give focus back.
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    el.querySelector<HTMLElement>("[data-focus]")?.focus();
    const fit = () => {
      const box = lastBox.get(title);
      if (!box) return;
      const size = { width: Math.min(box.width ?? el.offsetWidth, window.innerWidth), height: Math.min(box.height ?? el.offsetHeight, window.innerHeight) };
      place(keepInside({ ...box, width: box.width && size.width, height: box.height && size.height }, size, view()));
    };
    fit();
    window.addEventListener("resize", fit);
    return () => {
      window.removeEventListener("resize", fit);
      el.close();
    };
    // Once, when it opens. Each pop-out keeps one title.
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
      // The contents cover the whole dialog, so a press on the dialog itself is on the page around it.
      // Checking where the press began means selecting text and letting go outside doesn't count.
      onPointerDown={(e) => (pressedOutside.current = e.target === e.currentTarget)}
      onClick={(e) => {
        if (pressedOutside.current && e.target === e.currentTarget && !e.currentTarget.querySelector("[data-unsaved]")) close();
      }}
      className={`m-auto max-h-[calc(100dvh-4rem)] w-[calc(100%-2rem)] ${width} overflow-hidden rounded-lg border border-neutral-400 bg-white text-left text-sm text-neutral-800 shadow-2xl backdrop:bg-transparent`}
    >
      <div className="flex h-full max-h-[inherit] flex-col">
        <div
          className="flex cursor-move touch-none select-none items-start justify-between gap-3 p-5 pb-3"
          onPointerDown={(e) => startDrag(e, "move")}
        >
          <h2 id={titleId} className="text-lg font-semibold">
            {title}
          </h2>
          <button
            type="button"
            aria-label="Close"
            disabled={busy}
            className="cursor-pointer rounded px-2 py-1 text-neutral-500 hover:bg-neutral-100 disabled:opacity-50"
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
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-5">{children}</div>
      </div>
      {EDGES.map(({ grab, className }) => (
        <div key={className} className={`absolute z-20 touch-none select-none ${className}`} onPointerDown={(e) => startDrag(e, grab)} />
      ))}
      <svg aria-hidden width="10" height="10" viewBox="0 0 10 10" className="pointer-events-none absolute bottom-1 right-1 z-20 stroke-neutral-400">
        <path d="M9 1L1 9M9 5L5 9" />
      </svg>
    </dialog>
  );
}

/** Goes on whatever holds a pop-out's contents, so they fill a window that was made taller. */
export const fillPopout = "flex shrink-0 grow flex-col";

/** The row of buttons that ends a pop-out. It stays at the bottom, in view when the rest has to scroll. */
export function PopoutButtons({ children }: { children: ReactNode }) {
  return (
    <div className="pointer-events-none sticky bottom-0 z-10 -mx-5 mt-auto pt-4">
      <div className="pointer-events-auto flex flex-wrap items-center justify-end gap-2 border-t bg-white px-5 py-4">{children}</div>
    </div>
  );
}
