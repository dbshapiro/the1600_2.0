"use client";
import { useEffect, useId, useLayoutEffect, useRef, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { dragBox, keepInside, type Box, type Grab } from "./popout-box";

/** True while a pop-out is open and it's the box's turn. Keys that act on the page should check this first. */
export const popoutIsActive = () => !!document.querySelector("dialog[data-active]");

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

/** Give the keyboard to the first of these that will take it. One that's gone, disabled or locked won't. */
function focusFirst(...choices: (HTMLElement | null | undefined)[]) {
  for (const el of choices) {
    el?.focus({ preventScroll: true });
    if (el && el === document.activeElement) return;
  }
}

/** Lock or unlock everything but the pop-out, the admin sidebar included: a stray click there would leave the page. */
function lockPage(popout: HTMLElement, locked: boolean) {
  for (const el of document.body.children) if (el !== popout) (el as HTMLElement).inert = locked;
}

/**
 * A window floating over the page. The two take turns, and `active` says whose
 * turn it is: true for the box, false for the page. The other one is locked.
 * A click on the locked one only switches to it. But the box's title bar,
 * edges and ✕ always work.
 * Render it to open it; stop rendering it (in `onClose`) to close it.
 *
 * Locking is the browser's `inert` attribute: no clicks, no keyboard, hidden
 * from screen readers. A click on something inert lands on whatever is around
 * it instead: <body> for the page, the <dialog> for the box's contents. That's
 * how the clicks that switch are noticed.
 *
 * The contents can mark one thing with `data-focus`: start the keyboard here.
 * Otherwise it starts on ✕.
 */
export function Popout({
  title,
  width = "max-w-md",
  aside = false,
  busy = false,
  message,
  active,
  onActiveChange,
  switchKeys,
  selected,
  onClose,
  children,
}: {
  title: string;
  width?: string;
  /** Open at the right of the window instead of the middle, to leave the page in view. */
  aside?: boolean;
  /** Something is being saved, so it can't be closed yet. */
  busy?: boolean;
  /** What just happened. The page's own messages are hard to see behind this. */
  message?: { kind: "ok" | "error"; text: string } | null;
  active: boolean;
  onActiveChange: (active: boolean) => void;
  /** The shortcut that switches, like "⌘J", to show in the hint. */
  switchKeys?: string;
  /** Finds what's selected on the page, so its keys (like Delete) work right after switching. */
  selected?: () => HTMLElement | null | undefined;
  onClose: () => void;
  children: ReactNode;
}) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const contents = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const pressedPage = useRef(false);
  const justSwitched = useRef(false);
  // What last had the keyboard on each side, to go back to.
  const pageFocus = useRef<HTMLElement | null>(null);
  const boxFocus = useRef<HTMLElement | null>(null);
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
    if (e.button !== 0 || closeButton.current!.contains(e.target as Node)) return;
    if (!active) onActiveChange(true);
    const handle = e.currentTarget;
    const { left, top, width, height } = dialog.current!.getBoundingClientRect();
    const { clientX, clientY } = e;
    const { width: setWidth, height: setHeight } = lastBox.get(title) ?? {};
    handle.setPointerCapture(e.pointerId); // keep following the pointer when it leaves the handle
    handle.onpointermove = (m) =>
      place(dragBox({ left, top, width, height }, grab, m.clientX - clientX, m.clientY - clientY, view(), { width: setWidth, height: setHeight }));
    handle.onlostpointercapture = () => (handle.onpointermove = null);
  }

  // A layout effect, because its cleanup runs while the box is still there.
  // Only then can it tell whether the box had the keyboard.
  useLayoutEffect(() => {
    const el = dialog.current!;
    pageFocus.current = document.activeElement as HTMLElement;
    const onFocus = (e: FocusEvent) => {
      const on = e.target as HTMLElement;
      if (contents.current!.contains(on)) boxFocus.current = on;
      else if (!el.contains(on)) pageFocus.current = on;
    };
    document.addEventListener("focusin", onFocus);
    const fit = () => {
      const box = lastBox.get(title);
      if (!box) return;
      el.style.maxHeight = "100dvh"; // place() may have cut it shorter, and its full height is what has to fit
      const size = { width: Math.min(box.width ?? el.offsetWidth, window.innerWidth), height: Math.min(box.height ?? el.offsetHeight, window.innerHeight) };
      place(keepInside({ ...box, width: box.width && size.width, height: box.height && size.height }, size, view()));
    };
    if (aside && !lastBox.has(title)) place({ left: window.innerWidth - el.offsetWidth - 24, top: 96 });
    fit();
    window.addEventListener("resize", fit);
    return () => {
      document.removeEventListener("focusin", onFocus);
      window.removeEventListener("resize", fit);
      lockPage(el, false);
      if (popoutIsActive() || el.contains(document.activeElement)) focusFirst(pageFocus.current);
    };
    // Once, when it opens. Each pop-out keeps one title.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Lock the other side and move the keyboard to this one.
  useLayoutEffect(() => {
    const el = dialog.current!;
    lockPage(el, active);
    (document.activeElement as HTMLElement | null)?.blur();
    if (active) return focusFirst(boxFocus.current, el.querySelector<HTMLElement>("[data-focus]"), closeButton.current);
    // A menu bar keeps the keys pressed in it from the page, so it's the last choice.
    const last = pageFocus.current;
    focusFirst(last?.closest("[role=menubar]") ? null : last, selected?.(), last);
    // Only on a switch, not whenever `selected` is a new function.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  const close = () => !busy && onClose();

  function switchByClick(toBox: boolean) {
    justSwitched.current = true;
    onActiveChange(toBox);
  }

  useEffect(() => {
    // Something inside that uses Escape itself (like an open list) calls preventDefault() to keep it.
    const onKey = (e: KeyboardEvent) => {
      if (!active || e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      close();
    };
    // Switch to the page when the click is over, not as it starts. By then it
    // can't also press something there. Where it started is what counts, so
    // dragging the box or selecting its text and letting go outside is fine.
    const onPointerDown = (e: globalThis.PointerEvent) => {
      pressedPage.current = active && e.button === 0 && !dialog.current!.contains(e.target as Node);
    };
    const onClick = (e: MouseEvent) => {
      if (pressedPage.current && !dialog.current!.contains(e.target as Node)) switchByClick(false);
      pressedPage.current = false;
    };
    // The second half of a double-click that switched does nothing, or it could press something like "Publish now".
    const onClickFirst = (e: MouseEvent) => {
      if (e.detail > 1 && justSwitched.current) {
        e.preventDefault();
        e.stopPropagation();
      } else justSwitched.current = false;
    };
    // Keep the keyboard where it is when something locked, or the box's frame, is pressed.
    const onMouseDown = (e: MouseEvent) => {
      const on = e.target as Node;
      if (active ? !contents.current!.contains(on) : dialog.current!.contains(on)) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("click", onClickFirst, true);
    window.addEventListener("click", onClick);
    window.addEventListener("mousedown", onMouseDown, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("click", onClickFirst, true);
      window.removeEventListener("click", onClick);
      window.removeEventListener("mousedown", onMouseDown, true);
    };
  });

  // Drawn straight into <body>, so everything beside it can be locked. Above
  // the editor's toolbar (z-40), or its title bar could get stuck underneath.
  return createPortal(
    <dialog
      ref={dialog}
      open
      data-active={active || undefined}
      aria-labelledby={titleId}
      onClick={() => !active && switchByClick(true)}
      className={`fixed inset-0 z-50 m-auto max-h-[calc(100dvh-4rem)] w-[calc(100%-2rem)] ${width} overflow-hidden rounded-lg border bg-white text-left font-sans text-sm text-neutral-800 ${active ? "border-neutral-400 shadow-2xl" : "border-neutral-300 shadow-md"}`}
    >
      <div className="flex h-full max-h-[inherit] flex-col">
        <div
          className="flex cursor-move touch-none select-none items-start justify-between gap-3 p-5 pb-3"
          onPointerDown={(e) => startDrag(e, "move")}
        >
          <h2 id={titleId} className={`text-lg font-semibold ${active ? "" : "text-neutral-500"}`}>
            {title}
          </h2>
          {!active && (
            // Its click reaches the <dialog> above, which does the switching.
            <button type="button" className="ml-auto min-w-0 cursor-pointer self-center truncate rounded bg-blue-50 px-2 py-0.5 text-xs text-blue-800">
              Click to use this box{switchKeys && ` (${switchKeys})`}
            </button>
          )}
          <button
            ref={closeButton}
            type="button"
            aria-label="Close"
            // While the box is locked, ✕ is for the mouse only.
            tabIndex={active ? undefined : -1}
            aria-hidden={!active || undefined}
            disabled={busy}
            className="cursor-pointer rounded px-2 py-1 text-neutral-500 hover:bg-neutral-100 disabled:opacity-50"
            onClick={close}
          >
            ✕
          </button>
        </div>
        <div ref={contents} inert={!active} className={`flex min-h-0 flex-1 flex-col ${active ? "" : "opacity-50"}`}>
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
      </div>
      {EDGES.map(({ grab, className }) => (
        <div key={className} className={`absolute z-20 touch-none select-none ${className}`} onPointerDown={(e) => startDrag(e, grab)} />
      ))}
      <svg aria-hidden width="10" height="10" viewBox="0 0 10 10" className="pointer-events-none absolute bottom-1 right-1 z-20 stroke-neutral-400">
        <path d="M9 1L1 9M9 5L5 9" />
      </svg>
    </dialog>,
    document.body,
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
