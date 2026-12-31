import type { SiteIdentity } from "@/components/site/SiteHeaderView";
import { themeValues, type AppearanceValues, type ThemeValues } from "./theme";

// The preview is a separate page in an <iframe>, so the editor can't pass it
// props. The two send each other messages with window.postMessage instead:
//   frame → editor: PREVIEW_READY, each time the frame (re)loads
//   editor → frame: PreviewLook, in answer to that and after every change

export const PREVIEW_URL = "/preview/appearance";
export const PREVIEW_READY = "appearance-preview-ready";

/** What the site should look like, saved or not. */
export type PreviewLook = { type: "appearance-preview-look"; theme: ThemeValues; identity: SiteIdentity };

/** Text is trimmed because saving trims it too. */
export function previewLook(values: AppearanceValues, logo: SiteIdentity["logo"]): PreviewLook {
  return {
    type: "appearance-preview-look",
    theme: themeValues(values),
    identity: {
      siteName: values.siteName.trim() || "Site name",
      tagline: values.tagline.trim(),
      footerText: values.footerText.trim(),
      logo,
    },
  };
}
