"use client";
import { useEffect, useState, type ReactNode } from "react";
import { fontsHref } from "@/app/admin/(panel)/appearance/theme";
import { PREVIEW_READY, type PreviewLook } from "@/app/admin/(panel)/appearance/preview-message";
import { SiteFooterView } from "@/components/site/SiteFooterView";
import { SiteHeaderView, type HeaderData } from "@/components/site/SiteHeaderView";
import { SiteShell } from "@/components/site/SiteShell";
import type { HomepageLayoutData } from "@/lib/homepage/types";
import { themeVars } from "@/lib/theme-vars";

/** Draws the site with the settings the Appearance editor sends. Nothing is stored. */
export function PreviewFrame({
  edition,
  items,
  header,
  footer,
  children,
}: HeaderData & { header: HomepageLayoutData | null; footer: HomepageLayoutData | null; children: ReactNode }) {
  const [look, setLook] = useState<PreviewLook | null>(null);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      // Only listen to the editor this frame sits in, on this same site.
      if (e.origin !== location.origin || e.source !== window.parent) return;
      if (e.data?.type === "appearance-preview-look") setLook(e.data);
    };
    window.addEventListener("message", onMessage);
    window.parent.postMessage(PREVIEW_READY, location.origin);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  // Blank until the editor answers, so the saved colors never flash first.
  if (!look) return null;
  const { theme, identity } = look;
  return (
    // `inert` turns off clicks and Tab stops for everything inside. The page still scrolls.
    <div inert style={themeVars(theme)}>
      {/* React 19 hoists this <link> into <head>; a new href loads the newly chosen fonts. */}
      <link rel="stylesheet" href={fontsHref([theme.headingFont, theme.bodyFont, theme.uiFont])} precedence="default" />
      <SiteShell
        header={<SiteHeaderView settings={identity} edition={edition} items={items} design={header} />}
        footer={<SiteFooterView settings={identity} edition={edition} items={items} design={footer} />}
      >
        {children}
      </SiteShell>
    </div>
  );
}
