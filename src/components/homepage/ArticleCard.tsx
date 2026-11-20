import Link from "next/link";
import { Fragment } from "react";
import type { ArticleBlock, CardArticle, CardSize } from "@/lib/homepage/types";

/**
 * One story on the front page. Used by the public renderer AND inside the
 * builder, so what the manager sees while editing is what visitors get.
 *
 * Sizing: the card fills its grid cell (h-full). On desktop the image box
 * grows to fill whatever height is left after the text, so resizing a card
 * in the builder changes the photo height, just like cropping on a paper.
 * The <img> is absolutely positioned so it never forces the cell taller.
 * Below 768px the cell is auto-height, so the image uses a fixed aspect ratio.
 */

const HEADLINE: Record<CardSize, string> = {
  sm: "text-lg leading-snug",
  md: "text-xl md:text-2xl leading-tight",
  lg: "text-2xl md:text-3xl leading-tight",
  xl: "text-3xl md:text-[2.75rem] md:leading-[1.08] leading-tight",
};

const DEK: Record<CardSize, string> = {
  sm: "text-sm",
  md: "text-[0.95rem]",
  lg: "text-base md:text-lg",
  xl: "text-lg md:text-xl",
};

export function ArticleCard({
  block,
  article,
  editing = false,
  eager = false,
}: {
  block: ArticleBlock;
  article: CardArticle;
  /** In the builder links are inert so clicking selects the card instead. */
  editing?: boolean;
  /** Load the image immediately (use for stories near the top of the page). */
  eager?: boolean;
}) {
  const size = block.size ?? "md";
  const show = block.show;
  const pos = block.imagePosition ?? "top";
  const hasImage = show.image && !!article.image;
  const showKicker = (show.kicker ?? true) && !!article.category;
  const href = `/article/${article.slug}`;
  const side = hasImage && pos !== "top";

  const image = hasImage && article.image && (
    <Link
      href={href}
      tabIndex={-1}
      aria-hidden
      className={[
        "relative block shrink-0 overflow-hidden bg-neutral-100",
        side ? "w-1/3 self-start aspect-[4/3] md:self-auto md:aspect-auto md:w-1/2 md:min-h-24" : "aspect-[3/2] md:aspect-auto md:min-h-24 md:flex-1",
      ].join(" ")}
    >
      {/* Plain <img>: uploads may live on Vercel Blob, which next/image would need configuring for. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={article.image.url}
        alt={article.image.alt}
        loading={eager ? "eager" : "lazy"}
        className="absolute inset-0 h-full w-full object-cover"
      />
    </Link>
  );

  return (
    <article
      className={[
        "flex h-full gap-3 py-3",
        side ? (pos === "left" ? "flex-row" : "flex-row-reverse") : "flex-col",
        editing ? "pointer-events-none select-none" : "",
      ].join(" ")}
    >
      {image}
      <div className={["flex min-w-0 flex-col gap-1.5", side ? "flex-1 md:justify-start" : ""].join(" ")}>
        {showKicker && article.category && (
          <p className="font-ui text-[0.7rem] font-semibold uppercase tracking-[0.12em] text-accent">
            <Link href={`/category/${article.category.slug}`} className="hover:underline">
              {article.category.name}
            </Link>
          </p>
        )}
        {show.title && (
          <h2 className={`font-heading font-bold text-primary ${HEADLINE[size]}`}>
            <Link href={href} className="hover:underline decoration-1 underline-offset-4">
              {article.title}
            </Link>
          </h2>
        )}
        {show.subtitle && article.subtitle && (
          <p className={`font-body leading-snug text-muted ${DEK[size]}`}>{article.subtitle}</p>
        )}
        {show.byline && article.writers.length > 0 && <Byline writers={article.writers} />}
      </div>
    </article>
  );
}

/** "By A, B and C" with each name linking to the writer's page. */
export function Byline({ writers }: { writers: CardArticle["writers"] }) {
  return (
    <p className="font-ui text-[0.7rem] font-medium uppercase tracking-[0.08em] text-muted">
      By{" "}
      {writers.map((w, i) => (
        <Fragment key={w.slug}>
          {i > 0 && (i === writers.length - 1 ? " and " : ", ")}
          <Link href={`/writer/${w.slug}`} className="text-ink hover:underline">
            {w.name}
          </Link>
        </Fragment>
      ))}
    </p>
  );
}
