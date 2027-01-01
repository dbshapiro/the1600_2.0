import type { CSSProperties, ReactNode } from "react";
import { colorVars, PAGE_SLOTS, type Colors } from "@/lib/homepage/colors";

/** Colors chosen for a whole header or footer, for its own style attribute. */
export const pageStyle = (colors: Colors | undefined) => (colorVars(colors, PAGE_SLOTS) ?? undefined) as CSSProperties | undefined;

/** Gives a page the colors chosen for it, from edge to edge and down to the footer (see .page-colors in globals.css). */
export function PageColors({ colors, children }: { colors: Colors | undefined; children: ReactNode }) {
  const style = pageStyle(colors);
  if (!style) return children;
  return (
    <div className="page-colors bg-site" style={style}>
      {children}
    </div>
  );
}
