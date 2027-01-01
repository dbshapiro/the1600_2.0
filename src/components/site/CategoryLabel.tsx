import Link from "next/link";

/** Small uppercase accent-colored section label, linking to the category page. */
export function CategoryLabel({
  category,
  size = "md",
  className = "",
}: {
  category: { name: string; slug: string };
  size?: "sm" | "md";
  className?: string;
}) {
  const sizing = size === "sm" ? "text-[0.65rem] tracking-[0.12em]" : "text-xs tracking-[0.14em]";
  return (
    <Link
      data-own
      href={`/category/${category.slug}`}
      className={`font-ui font-semibold uppercase text-accent hover:underline ${sizing} ${className}`}
    >
      {category.name}
    </Link>
  );
}
