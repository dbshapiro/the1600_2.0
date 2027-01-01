/**
 * The admin's icons, drawn by hand on a 24×24 grid. They take the color of the
 * text around them (currentColor) and are hidden from screen readers, so the
 * button or link they sit in needs its own aria-label.
 */
function Icon({ d }: { d: string }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}

export const TrashIcon = () => (
  <Icon d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1L5 6M10 11v6M14 11v6" />
);
export const PencilIcon = () => <Icon d="M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19l-4 1zM14 7l3 3" />;
/** An arrow down into a tray. */
export const DownloadIcon = () => <Icon d="M12 3v12M7 10l5 5 5-5M4 20h16" />;
/** An arrow left to a line: move out one level. */
export const OutdentIcon = () => <Icon d="M4 5v14M21 12H8M13 7l-5 5 5 5" />;

/** A chain link, and a broken one. */
export const LinkIcon = () => (
  <Icon d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.8 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.8-1.7" />
);
export const UnlinkIcon = () => (
  <Icon d="M18.8 12.3l1.7-1.8a5 5 0 0 0-7-7l-1.8 1.7M5.2 11.7l-1.7 1.8a5 5 0 0 0 7 7l1.8-1.7M8 2v3M2 8h3M16 19v3M19 16h3" />
);

/** Classes for a button or link that shows only an icon. Put a <Tip> inside it. */
export const iconBtn =
  "has-tip relative inline-flex h-8 min-w-8 items-center justify-center rounded text-neutral-500 focus-visible:outline-2 focus-visible:outline-neutral-900 pointer-coarse:h-10 pointer-coarse:min-w-10";
export const iconBtnNeutral = `${iconBtn} hover:bg-neutral-200 hover:text-neutral-900 focus-visible:text-neutral-900`;
export const iconBtnDanger = `${iconBtn} hover:bg-red-50 hover:text-red-700 focus-visible:text-red-700`;

/** The word shown above an icon button on hover or keyboard focus (see .has-tip in globals.css). */
export function Tip({ children }: { children: string }) {
  return (
    <span
      aria-hidden
      className="tip pointer-events-none absolute bottom-full left-1/2 z-20 mb-1 -translate-x-1/2 whitespace-nowrap rounded bg-neutral-900 px-2 py-1 text-xs text-white"
    >
      {children}
    </span>
  );
}
