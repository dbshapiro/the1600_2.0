import { HomepageGrid } from "@/components/homepage/HomepageGrid";
import { getPublicHomepage } from "@/lib/homepage/server";

// Re-render at most every 5 minutes; admin actions (publish, appearance, article
// edits) also call revalidateSite() so changes show up immediately.
export const revalidate = 300;

export default async function HomePage() {
  const { blocks, cards } = await getPublicHomepage();
  return (
    <div className="mx-auto max-w-[1152px] px-4 py-6">
      {blocks.length > 0 ? (
        <HomepageGrid blocks={blocks} cards={cards} />
      ) : (
        <p className="py-16 text-center font-ui text-muted">No stories have been published yet.</p>
      )}
    </div>
  );
}
