import type { Metadata } from "next";
import "./globals.css";
import { getSiteSettings } from "@/lib/settings";

// Render every page on request instead of at build time. Pages read the
// database (settings, articles), and a Docker image is built before any
// database exists. Admin edits show up immediately this way, too.
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const s = await getSiteSettings();
  return {
    title: { default: s.siteName, template: `%s | ${s.siteName}` },
    description: s.tagline || `${s.siteName}, the student newspaper`,
  };
}

// Root layout shared by the public site and the admin area.
// Theme variables and fonts are injected by the (site) layout; admin has its own look.
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
