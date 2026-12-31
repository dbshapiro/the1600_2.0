"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { unstable_rethrow } from "next/navigation";
import { addGoogleFont, removeGoogleFont, type FontResult } from "./font-actions";

const btn = "rounded border border-neutral-300 bg-white px-2.5 py-1 text-sm hover:bg-neutral-50 disabled:opacity-50";
const SAMPLE = "Students Rally for Later School Start Times";
const SHOWN = 8;

type Listed = { name: string; kind: string };

/** Added fonts, with a way to find more on Google Fonts and to remove ones that aren't used. */
export function AddFont({ added, builtIn, usedBy }: { added: string[]; builtIn: string[]; usedBy: (font: string) => string | null }) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<Listed[]>([]);
  const [query, setQuery] = useState("");
  const [removing, setRemoving] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  /** What happened last, shown next to the button that did it. */
  const [result, setResult] = useState<{ at: string; r: FontResult } | null>(null);
  const [offline, setOffline] = useState(false);
  const [, start] = useTransition();
  const opener = useRef<HTMLButtonElement>(null);
  const here = new Set([...builtIn, ...added]);

  async function show() {
    setOpen(true);
    // About 1,800 names, so they're only downloaded when someone opens this.
    const file = await import("@/lib/fonts/google-fonts.json");
    setList(file.default.fonts.map(([name, kind]) => ({ name, kind })));
  }

  function close() {
    setOpen(false);
    opener.current?.focus();
  }

  function run(at: "add" | "remove", font: string, action: (font: string) => Promise<FontResult>, after?: () => void) {
    if (busy) return;
    const say = (r: FontResult) => setResult({ at: at === "add" ? font : "remove", r });
    setBusy(font);
    setResult(null);
    start(async () => {
      try {
        say(await action(font));
        after?.();
      } catch (e) {
        unstable_rethrow(e); // the redirect to the login page travels as an error; let Next.js handle it
        say({ ok: false, error: "Something went wrong. Reload the page to check what was saved." });
      } finally {
        setBusy(null);
      }
    });
  }

  const message = (at: string) =>
    result?.at === at && (
      <p role="alert" className={result.r.ok ? "text-green-700" : "text-red-600"}>
        {result.r.ok ? result.r.message : result.r.error}
      </p>
    );

  const typed = query.trim().replace(/\s+/g, " ");
  const matches = search(list, typed);
  const exact = list.some((f) => f.name.toLowerCase() === typed.toLowerCase());

  return (
    <div className="space-y-3 border-t border-neutral-200 pt-3 text-sm">
      {added.length > 0 && (
        <div>
          <h3 className="font-medium">Fonts you&apos;ve added</h3>
          <ul className="divide-y divide-neutral-100">
            {added.map((f) => {
              const use = usedBy(f);
              return (
                <li key={f} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-1.5">
                  <span className="min-w-0 wrap-anywhere">{f}</span>
                  {use ? (
                    <span className="text-xs text-neutral-500">In use: {use}</span>
                  ) : removing === f ? (
                    <span className="flex items-center gap-2">
                      Remove this font?
                      <button
                        type="button"
                        className="rounded bg-red-600 px-2.5 py-1 text-white hover:bg-red-700 disabled:opacity-50"
                        disabled={!!busy}
                        onClick={() =>
                          run("remove", f, removeGoogleFont, () => {
                            setRemoving(null);
                            opener.current?.focus(); // this button is about to disappear
                          })
                        }
                      >
                        {busy === f ? "Removing…" : "Remove"}
                      </button>
                      <button type="button" autoFocus className={btn} disabled={!!busy} onClick={() => setRemoving(null)}>
                        Cancel
                      </button>
                    </span>
                  ) : (
                    <button type="button" className="text-neutral-600 hover:underline" aria-label={`Remove ${f}`} onClick={() => {
                        setRemoving(f);
                        setResult(null);
                      }}>
                      Remove
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {message("remove")}

      <button ref={opener} type="button" className={btn} aria-expanded={open} onClick={() => (open ? close() : show())}>
        Add a font…
      </button>

      {open && (
        <div
          role="group"
          aria-label="Add a font"
          className="space-y-3 rounded border border-neutral-200 bg-neutral-50 p-3"
          onKeyDown={(e) => {
            if (e.key === "Escape") close();
          }}
        >
          <label className="block">
            <span className="mb-1 block font-medium">Search Google Fonts</span>
            <input
              type="search"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              value={query}
              maxLength={60}
              placeholder="e.g. Bitter"
              onChange={(e) => {
                setQuery(e.target.value);
                setResult(null);
              }}
              className="w-full rounded border border-neutral-300 bg-white px-2 py-1.5"
            />
          </label>
          <p className="text-xs text-neutral-500">
            Fonts are free. Adding one copies it to this site; nothing on the live site changes until you choose it and save.
          </p>
          {offline && (
            <p role="alert" className="rounded bg-amber-50 px-3 py-2 text-amber-800">
              Can&apos;t reach Google Fonts right now, so previews and new fonts won&apos;t work. The fonts already here still do.
            </p>
          )}
          <ul className="divide-y divide-neutral-200">
            {matches.map((f) => (
              <li key={f.name} className="space-y-1 py-2">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p>
                      <span className="font-medium">{f.name}</span> <span className="text-xs text-neutral-500">{f.kind}</span>
                    </p>
                    <Sample font={f.name} onLoad={() => setOffline(false)} onFail={() => setOffline(true)} />
                  </div>
                  <AddButton font={f.name} here={here.has(f.name)} busy={busy} onAdd={() => run("add", f.name, addGoogleFont)} />
                </div>
                {message(f.name)}
              </li>
            ))}
          </ul>
          {typed && !exact && matches.length === 0 && list.length > 0 && (
            <div className="space-y-2">
              <p>No font called “{typed}” in our list. If it&apos;s brand new, we can ask Google. Type its name exactly, with capital letters.</p>
              <button type="button" className={btn} disabled={!!busy} onClick={() => run("add", typed, addGoogleFont)}>
                {busy === typed ? "Adding…" : `Try to add “${typed}”`}
              </button>
              {message(typed)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Stays in place after adding, so the keyboard doesn't lose its spot. */
function AddButton({ font, here, busy, onAdd }: { font: string; here: boolean; busy: string | null; onAdd: () => void }) {
  return (
    <button
      type="button"
      aria-disabled={here || !!busy}
      aria-label={here ? `${font} is on this site` : `Add ${font}`}
      onClick={() => !here && onAdd()}
      className={`${btn} shrink-0 aria-disabled:opacity-50`}
    >
      {here ? "On this site" : busy === font ? "Adding…" : "Add"}
    </button>
  );
}

/** Best matches first: names starting with what was typed, then ones with a word starting with it, then the rest. */
function search(list: Listed[], typed: string): Listed[] {
  const q = typed.toLowerCase();
  if (!q) return list.slice(0, SHOWN); // the list starts with the most popular
  const rank = (name: string) => (name.startsWith(q) ? 0 : name.includes(` ${q}`) ? 1 : name.includes(q) ? 2 : 3);
  return list
    .map((font) => ({ font, r: rank(font.name.toLowerCase()) }))
    .filter((m) => m.r < 3)
    .sort((a, b) => a.r - b.r)
    .slice(0, SHOWN)
    .map((m) => m.font);
}

/**
 * A headline in the font itself. Asks Google for only the letters in the
 * headline (a few KB), and loads it under a made-up name so it can't get
 * mixed up with the full font once that's added.
 */
function Sample({ font, onLoad, onFail }: { font: string; onLoad: () => void; onFail: () => void }) {
  const [ready, setReady] = useState(false);
  const alias = `sample ${font}`;
  const report = useRef({ onLoad, onFail });
  useEffect(() => {
    let face: FontFace | null = null;
    let gone = false;
    // Wait a moment, so typing quickly doesn't load a font per keystroke.
    const timer = setTimeout(async () => {
      try {
        const css = await fetch(
          `https://fonts.googleapis.com/css2?family=${font.replace(/ /g, "+")}:ital,wght@0,300;0,400;0,500;0,700;1,400&text=${encodeURIComponent(SAMPLE)}`,
          { signal: AbortSignal.timeout(10_000) },
        ).then((r) => r.text());
        // Prefer the regular weight; a few fonts don't have one.
        const rule = css.match(/font-style: normal;\s*font-weight: 400;[^}]*?(url\(https:\/\/fonts\.gstatic\.com\/[^)]+\))/) ?? css.match(/(url\(https:\/\/fonts\.gstatic\.com\/[^)]+\))/);
        if (!rule) return;
        const loaded = await new FontFace(alias, rule[1]).load();
        if (gone) return;
        document.fonts.add((face = loaded));
        setReady(true);
        report.current.onLoad();
      } catch {
        if (!gone) report.current.onFail();
      }
    }, 250);
    return () => {
      gone = true;
      clearTimeout(timer);
      if (face) document.fonts.delete(face);
    };
  }, [font, alias]);
  return (
    <p aria-hidden className={`text-lg leading-snug ${ready ? "" : "text-neutral-300"}`} style={ready ? { fontFamily: `"${alias}"` } : undefined}>
      {SAMPLE}
    </p>
  );
}
