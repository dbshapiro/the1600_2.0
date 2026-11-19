/**
 * Renders pasted game/crossword embed code inside a sandboxed iframe.
 *
 * `srcDoc` makes the iframe load the HTML directly. The sandbox deliberately
 * omits `allow-same-origin`, so the embedded code runs in an opaque origin:
 * it can run its own scripts but cannot read our cookies, localStorage or DOM.
 */
export function GameEmbed({ html, title }: { html: string; title: string }) {
  return (
    <div className="w-full">
      <iframe
        srcDoc={html}
        title={title}
        sandbox="allow-scripts allow-popups allow-forms allow-popups-to-escape-sandbox"
        loading="lazy"
        referrerPolicy="no-referrer"
        className="block h-[80vh] min-h-[600px] w-full border border-rule bg-white"
      />
    </div>
  );
}
