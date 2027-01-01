import { publishedDesign } from "@/lib/homepage/server";
import { DesignFonts } from "./DesignFonts";
import type { SiteSettingsWithLogo } from "@/lib/settings";
import { SiteFooterView } from "./SiteFooterView";
import { getHeaderData } from "./SiteHeader";

export async function SiteFooter({ settings }: { settings: SiteSettingsWithLogo }) {
  const [data, design] = await Promise.all([getHeaderData(), publishedDesign("footer")]);
  return (
    <>
      <DesignFonts designs={[design]} />
      <SiteFooterView settings={settings} {...data} design={design} />
    </>
  );
}
