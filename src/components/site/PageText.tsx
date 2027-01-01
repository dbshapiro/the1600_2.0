import Link from "next/link";
import type { ReactNode } from "react";
import type { PageBlockType } from "@/lib/homepage/types";

export const kickerClass = "font-ui text-xs font-semibold tracking-[0.14em] text-accent uppercase";

/**
 * The parts of a page that are just words, in their style. Used for the usual
 * words, for ones written in the site editor, and while typing them there.
 */
export function PageText({ type, typing = false, children }: { type: PageBlockType; typing?: boolean; children: ReactNode }) {
  switch (type) {
    case "pageKicker":
      return <p data-own className={kickerClass}>{children}</p>;
    case "pageTitle":
      return <h1 data-own className="font-heading leading-tight font-bold text-primary">{children}</h1>;
    case "pageSummary":
      return <p data-own className="font-body leading-snug whitespace-pre-line text-muted">{children}</p>;
    case "pageHomeLink": {
      const look = "inline-block border border-rule px-5 py-2 font-ui text-sm text-primary";
      // Not a link while it's being typed in, or a click would leave the editor.
      if (typing) return <span data-own className={look}>{children}</span>;
      return (
        <Link href="/" data-own className={`${look} hover:border-accent hover:text-accent`}>
          {children}
        </Link>
      );
    }
    default:
      return children;
  }
}
