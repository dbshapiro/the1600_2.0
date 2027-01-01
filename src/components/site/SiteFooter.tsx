import { publishedDesign } from "@/lib/homepage/server";
import type { SiteSettingsWithLogo } from "@/lib/settings";
import { SiteFooterView } from "./SiteFooterView";
import { getHeaderData } from "./SiteHeader";

export async function SiteFooter({ settings }: { settings: SiteSettingsWithLogo }) {
  const [data, blocks] = await Promise.all([getHeaderData(), publishedDesign("footer")]);
  return <SiteFooterView settings={settings} {...data} blocks={blocks} />;
}
