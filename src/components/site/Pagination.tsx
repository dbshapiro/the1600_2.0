import Link from "next/link";

/** Simple prev / "Page X of Y" / next pagination using ?page=N. */
export function Pagination({ basePath, page, pageCount }: { basePath: string; page: number; pageCount: number }) {
  if (pageCount <= 1) return null;
  const href = (p: number) => (p <= 1 ? basePath : `${basePath}?page=${p}`);
  const btn = "border border-rule px-4 py-2 hover:border-accent hover:text-accent";
  return (
    <nav aria-label="Pagination" className="mt-10 flex items-center justify-between font-ui text-sm text-muted">
      {page > 1 ? (
        <Link href={href(page - 1)} rel="prev" className={btn}>
          ← Newer
        </Link>
      ) : (
        <span />
      )}
      <span>
        Page {Math.min(page, pageCount)} of {pageCount}
      </span>
      {page < pageCount ? (
        <Link href={href(page + 1)} rel="next" className={btn}>
          Older →
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}
