import { fontsIn } from "@/lib/homepage/text-style";
import type { HomepageLayoutData } from "@/lib/homepage/types";
import { Fonts } from "./SiteFonts";

/** Loads the fonts chosen for blocks in these designs, on top of the site's three. Goes wherever a design is shown. */
export const DesignFonts = ({ designs }: { designs: (Pick<HomepageLayoutData, "blocks"> | null)[] }) => <Fonts families={fontsIn(...designs)} />;
