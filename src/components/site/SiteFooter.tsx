import type { SiteSettingsWithLogo } from "@/lib/settings";
import { navCategories } from "./articles";
import { SiteFooterView } from "./SiteFooterView";

export async function SiteFooter({ settings }: { settings: SiteSettingsWithLogo }) {
  return <SiteFooterView settings={settings} categories={await navCategories()} />;
}
