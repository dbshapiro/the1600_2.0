import Link from "next/link";
import { Fragment } from "react";

type BylineWriter = { writer: { name: string; slug: string } };

/** "By A", "By A and B", "By A, B and C" — each name links to the writer page. */
export function Byline({
  writers,
  className = "",
  linkNames = true,
}: {
  writers: BylineWriter[];
  className?: string;
  /** Set false when the byline sits inside another link (e.g. a card). */
  linkNames?: boolean;
}) {
  if (writers.length === 0) return null;
  return (
    <span className={className}>
      By{" "}
      {writers.map(({ writer }, i) => (
        <Fragment key={writer.slug}>
          {i > 0 && (i === writers.length - 1 ? " and " : ", ")}
          {linkNames ? (
            <Link href={`/writer/${writer.slug}`} className="font-semibold text-ink hover:text-accent hover:underline">
              {writer.name}
            </Link>
          ) : (
            <span className="font-semibold text-ink">{writer.name}</span>
          )}
        </Fragment>
      ))}
    </span>
  );
}
