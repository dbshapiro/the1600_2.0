"use client";
import { useEffect, useState } from "react";
import { EXPORT_DRAWN, EXPORT_READY, type ExportLayout } from "@/app/admin/(panel)/homepage/export-message";
import { PageColors } from "@/components/site/PageColors";
import { fontsHref } from "@/app/admin/(panel)/appearance/theme";
import { fontsIn } from "@/lib/homepage/text-style";
import { HomepageGrid } from "@/components/homepage/HomepageGrid";

/** Draws the layout the homepage editor sends, saved or not. */
export function ExportFrame() {
  const [layout, setLayout] = useState<ExportLayout | null>(null);
  const [fontsLoaded, setFontsLoaded] = useState(false);
  const fonts = layout ? fontsIn(layout) : [];
  const ready = !!layout && (fontsLoaded || !fonts.length);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      // Only listen to the editor this frame sits in, on this same site.
      if (e.origin !== location.origin || e.source !== window.parent) return;
      if (e.data?.type === "homepage-export-layout") setLayout(e.data);
    };
    window.addEventListener("message", onMessage);
    window.parent.postMessage(EXPORT_READY, location.origin);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  useEffect(() => {
    if (!ready) return;
    const tell = () => window.parent.postMessage(EXPORT_DRAWN, location.origin);
    // Until "load", the stylesheets may still be on their way.
    if (document.readyState === "complete") return tell();
    window.addEventListener("load", tell, { once: true });
    return () => window.removeEventListener("load", tell);
  }, [ready]);

  if (!layout) return null;
  return (
    <PageColors colors={layout.colors}>
      {/* If they can't be loaded, the picture is made with the spare fonts. */}
      {fonts.length > 0 && <link rel="stylesheet" href={fontsHref(fonts)} onLoad={() => setFontsLoaded(true)} onError={() => setFontsLoaded(true)} />}
      <div className="mx-auto max-w-[1152px] px-4 py-6">
        <HomepageGrid blocks={layout.blocks} cards={layout.cards} />
      </div>
    </PageColors>
  );
}
