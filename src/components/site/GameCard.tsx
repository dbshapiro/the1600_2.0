import Link from "next/link";
import type { ArticleWithRelations } from "@/lib/queries";
import { MediaImage } from "./MediaImage";
import { articlePathFor } from "@/lib/urls";

/** Card for the Games section grid. */
export function GameCard({ article }: { article: ArticleWithRelations }) {
  return (
    <Link href={articlePathFor(article)} className="group block border border-rule p-4 transition-colors hover:border-accent">
      {article.image ? (
        <MediaImage media={article.image} alt="" className="mb-4 aspect-[4/3] w-full object-cover" />
      ) : (
        <div className="mb-4 flex aspect-[4/3] w-full items-center justify-center bg-rule/40 font-heading text-4xl text-muted" aria-hidden>
          {article.title.slice(0, 1)}
        </div>
      )}
      <h3 className="font-heading text-xl font-bold text-primary group-hover:underline">{article.title}</h3>
      {article.subtitle && <p className="mt-1 font-body text-sm text-muted">{article.subtitle}</p>}
      <span className="mt-3 inline-block font-ui text-xs font-semibold tracking-[0.12em] text-accent uppercase">Play →</span>
    </Link>
  );
}

export function GameGrid({ articles }: { articles: ArticleWithRelations[] }) {
  if (articles.length === 0) return <p className="py-10 font-ui text-sm text-muted">No games yet.</p>;
  return (
    <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
      {articles.map((a) => (
        <GameCard key={a.id} article={a} />
      ))}
    </div>
  );
}
