import { getPublicHomepage } from "@/lib/homepage/server";
import { DesignFonts } from "@/components/site/DesignFonts";
import { PageColors } from "@/components/site/PageColors";
import { HomepageGrid } from "./HomepageGrid";

/** The front page visitors see, without the header and footer. Also shown in the Appearance preview. */
export async function PublicHomepage() {
  const { blocks, colors, cards } = await getPublicHomepage();
  return (
    <PageColors colors={colors}>
      <DesignFonts designs={[{ blocks }]} />
      <div className="mx-auto max-w-[1152px] px-4 py-6">
        {blocks.length > 0 ? (
          <HomepageGrid blocks={blocks} cards={cards} />
        ) : (
          <p className="py-16 text-center font-ui text-muted">No stories have been published yet.</p>
        )}
      </div>
    </PageColors>
  );
}
