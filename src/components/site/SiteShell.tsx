/** The page around every public page's content. Also used by the Appearance preview. */
export function SiteShell({ header, footer, children }: { header: React.ReactNode; footer: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-site text-ink font-body flex flex-col">
      {header}
      <main className="flex-1">{children}</main>
      {footer}
    </div>
  );
}
