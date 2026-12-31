"use client";
import { useEffect, useState, useTransition, type CSSProperties } from "react";
import { ImageUpload, type UploadedMedia } from "@/components/admin/ImageUpload";
import { AddFont } from "./AddFont";
import { SaveTheme } from "./SaveTheme";
import { ThemesSection } from "./ThemesSection";
import { resetTheme, saveAppearance } from "./actions";
import {
  COLOR_FIELDS,
  fontsHref,
  normalizeHex,
  type AppearanceValues,
  type SavedTheme,
  type ThemeValues,
} from "./theme";
import { useThemeBox } from "./theme-box";

const input = "w-full rounded border border-neutral-300 bg-white px-2 py-1.5 text-sm";
const btn = "rounded border border-neutral-300 bg-white px-3 py-1.5 text-sm hover:bg-neutral-50 disabled:opacity-50";

export function AppearanceEditor({
  initial,
  initialLogo,
  themes,
  fonts,
}: {
  initial: AppearanceValues;
  initialLogo: UploadedMedia | null;
  themes: SavedTheme[];
  fonts: { serif: string[]; sans: string[]; added: string[] };
}) {
  const [values, setValues] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [logo, setLogo] = useState<UploadedMedia | null>(initialLogo);
  // Only for telling identical themes apart; see activeTheme().
  const [clickedTheme, setClickedTheme] = useState<string | null>(null);
  const [savedTheme, setSavedTheme] = useState<string | null>(null);
  const [status, setStatus] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [pending, start] = useTransition();
  const themeBox = useThemeBox(); // shared by Themes and the "Save as new theme…" button in Colors
  const dirty = JSON.stringify(values) !== JSON.stringify(saved);

  const set = <K extends keyof AppearanceValues>(key: K, v: AppearanceValues[K]) =>
    setValues((prev) => ({ ...prev, [key]: v }));

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function save() {
    start(async () => {
      setStatus(null);
      const r = await saveAppearance(values);
      if (!r.ok) return setStatus({ kind: "error", text: r.error });
      setValues(r.values);
      setSaved(r.values);
      setSavedTheme(clickedTheme);
      setStatus({ kind: "ok", text: "Saved. The public site now uses these settings." });
    });
  }

  /** Where an added font is used, or null. The server checks again before removing one. */
  function fontUse(font: string) {
    const uses = (look: ThemeValues) => [look.headingFont, look.bodyFont, look.uiFont].includes(font);
    if (uses(saved)) return "the live site";
    if (uses(values)) return "chosen above";
    const theme = themes.find(uses);
    return theme ? `theme “${theme.name}”` : null;
  }

  function undo() {
    setValues(saved);
    setClickedTheme(savedTheme);
  }

  function reset() {
    start(async () => {
      const r = await resetTheme();
      const next = { ...saved, ...r.theme };
      setValues((prev) => ({ ...prev, ...r.theme }));
      setSaved(next);
      setClickedTheme(null);
      setSavedTheme(null);
      setConfirmReset(false);
      setStatus({ kind: "ok", text: "Colors and fonts reset to the defaults." });
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Appearance</h1>
          <p className="text-sm text-neutral-500">Name, logo, colors and fonts of the public site.</p>
        </div>
        <div className="flex items-center gap-2">
          {dirty && (
            <span className="flex items-center gap-1.5 text-sm text-amber-700">
              <span className="h-2 w-2 rounded-full bg-amber-500" /> Unsaved changes
            </span>
          )}
          <button type="button" className={btn} disabled={!dirty || pending} onClick={undo}>
            Undo changes
          </button>
          <button
            type="button"
            onClick={save}
            disabled={!dirty || pending}
            className="rounded bg-neutral-900 px-4 py-1.5 text-sm text-white hover:bg-neutral-700 disabled:opacity-50"
          >
            {pending ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
      {status && (
        <p role="status" className={`text-sm ${status.kind === "error" ? "text-red-600" : "text-green-700"}`}>
          {status.text}
        </p>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className="space-y-6">
          <section className="space-y-3 rounded-lg border bg-white p-4">
            <h2 className="font-semibold">Identity</h2>
            <label className="block text-sm">
              <span className="mb-1 block font-medium">Site name</span>
              <input className={input} value={values.siteName} maxLength={100} onChange={(e) => set("siteName", e.target.value)} />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block font-medium">Tagline</span>
              <input
                className={input}
                value={values.tagline}
                maxLength={200}
                placeholder="e.g. The student newspaper of …"
                onChange={(e) => set("tagline", e.target.value)}
              />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block font-medium">Footer text</span>
              <textarea
                className={`${input} min-h-16`}
                value={values.footerText}
                maxLength={1000}
                placeholder="Defaults to © year + site name"
                onChange={(e) => set("footerText", e.target.value)}
              />
            </label>
            <div className="text-sm">
              <span className="mb-1 block font-medium">Logo</span>
              <p className="mb-2 text-xs text-neutral-500">PNG or JPEG. Shown in the masthead instead of the site name.</p>
              <ImageUpload
                value={logo}
                label="Upload logo"
                onChange={(m) => {
                  setLogo(m);
                  set("logoId", m?.id ?? null);
                }}
              />
            </div>
          </section>

          <ThemesSection
            box={themeBox}
            themes={themes}
            values={values}
            clickedId={clickedTheme}
            onPick={(id, look) => {
              setClickedTheme(id);
              if (look) setValues((prev) => ({ ...prev, ...look }));
            }}
            reset={
              confirmReset ? (
                <span className="flex flex-wrap items-center gap-2 text-sm">
                  Reset the live site&apos;s colors and fonts?
                  <button type="button" className="rounded bg-red-600 px-2 py-1 text-white" disabled={pending} onClick={reset}>
                    Reset
                  </button>
                  <button type="button" className="px-2 py-1 text-neutral-600" onClick={() => setConfirmReset(false)}>
                    Cancel
                  </button>
                </span>
              ) : (
                <button type="button" className="text-sm text-neutral-600 hover:underline" onClick={() => setConfirmReset(true)}>
                  Reset to defaults
                </button>
              )
            }
          />

          <section className="space-y-3 rounded-lg border bg-white p-4">
            <h2 className="font-semibold">Colors</h2>
            <div className="grid gap-3 2xl:grid-cols-2">
              {COLOR_FIELDS.map((f) => (
                <ColorField key={f.key} label={f.label} help={f.help} value={values[f.key]} onChange={(v) => set(f.key, v)} />
              ))}
            </div>
            <SaveTheme box={themeBox} values={values} onPick={setClickedTheme} />
          </section>

          <section className="space-y-3 rounded-lg border bg-white p-4">
            <h2 className="font-semibold">Fonts</h2>
            <FontSelect label="Headlines" help="Masthead, headlines" value={values.headingFont} fonts={fonts} onChange={(v) => set("headingFont", v)} />
            <FontSelect label="Body" help="Article text, subtitles" value={values.bodyFont} fonts={fonts} onChange={(v) => set("bodyFont", v)} />
            <FontSelect label="Interface" help="Navigation, bylines, labels" value={values.uiFont} fonts={fonts} onChange={(v) => set("uiFont", v)} />
            <AddFont added={fonts.added} builtIn={[...fonts.serif, ...fonts.sans]} usedBy={fontUse} />
          </section>
        </div>

        <div className="xl:sticky xl:top-4 xl:self-start">
          <h2 className="mb-2 text-sm font-semibold text-neutral-700">Live preview</h2>
          <ThemePreview values={values} logoUrl={logo?.url ?? null} />
        </div>
      </div>
    </div>
  );
}

/** Native color picker + hex text box kept in sync. */
function ColorField({
  label,
  help,
  value,
  onChange,
}: {
  label: string;
  help: string;
  value: string;
  onChange: (v: string) => void;
}) {
  // The text box keeps its own draft so half-typed values ("#3a") don't get rejected mid-typing.
  const [text, setText] = useState(value);
  const [synced, setSynced] = useState(value);
  if (synced !== value) {
    // Parent changed the color (picker, theme): refresh the text box. This
    // "adjust state during render" pattern avoids an extra effect pass.
    setSynced(value);
    setText(value);
  }
  const invalid = normalizeHex(text) === null;
  return (
    <label className="flex items-center gap-3 text-sm">
      <input
        type="color"
        value={normalizeHex(value) ?? "#000000"}
        onChange={(e) => onChange(e.target.value)}
        className="h-9 w-12 shrink-0 cursor-pointer rounded border border-neutral-300 bg-white p-0.5"
        aria-label={`${label} color`}
      />
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{label}</span>
        <span className="block truncate text-xs text-neutral-500">{help}</span>
      </span>
      <input
        value={text}
        maxLength={7}
        spellCheck={false}
        onChange={(e) => {
          setText(e.target.value);
          const hex = normalizeHex(e.target.value);
          if (hex) {
            setSynced(hex);
            onChange(hex);
          }
        }}
        onBlur={() => setText(value)}
        aria-invalid={invalid}
        className={`w-24 rounded border px-2 py-1 font-mono text-xs ${invalid ? "border-red-500" : "border-neutral-300"}`}
      />
    </label>
  );
}

function FontSelect({
  label,
  help,
  value,
  fonts,
  onChange,
}: {
  label: string;
  help: string;
  value: string;
  fonts: { serif: string[]; sans: string[]; added: string[] };
  onChange: (v: string) => void;
}) {
  return (
    <label className="grid grid-cols-[8rem_1fr] items-center gap-3 text-sm">
      <span>
        <span className="block font-medium">{label}</span>
        <span className="block text-xs text-neutral-500">{help}</span>
      </span>
      <select className={input} value={value} onChange={(e) => onChange(e.target.value)}>
        {fonts.added.length > 0 && (
          <optgroup label="Added fonts">
            {fonts.added.map((f) => (
              <option key={f}>{f}</option>
            ))}
          </optgroup>
        )}
        <optgroup label="Serif">
          {fonts.serif.map((f) => (
            <option key={f}>{f}</option>
          ))}
        </optgroup>
        <optgroup label="Sans-serif">
          {fonts.sans.map((f) => (
            <option key={f}>{f}</option>
          ))}
        </optgroup>
      </select>
    </label>
  );
}

/**
 * Mini front page using the chosen settings. The theme variables are set on
 * this element only (CSS custom properties inherit to children), so the
 * site's utility classes like text-primary / font-heading pick them up here
 * without affecting the admin UI around it.
 */
function ThemePreview({ values, logoUrl }: { values: AppearanceValues; logoUrl: string | null }) {
  const q = (f: string) => `"${f.replace(/"/g, "")}"`;
  const style = {
    "--c-primary": values.colorPrimary,
    "--c-accent": values.colorAccent,
    "--c-bg": values.colorBg,
    "--c-text": values.colorText,
    "--c-muted": values.colorMuted,
    "--c-border": values.colorBorder,
    "--f-heading": `${q(values.headingFont)}, Georgia, serif`,
    "--f-body": `${q(values.bodyFont)}, Georgia, serif`,
    "--f-ui": `${q(values.uiFont)}, system-ui, sans-serif`,
  } as CSSProperties;
  const today = new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });

  return (
    <div style={style} className="overflow-hidden rounded-lg border border-neutral-300 bg-site text-ink shadow-sm">
      {/* React 19 hoists this <link> into <head>; a new href loads the newly chosen fonts. */}
      <link rel="stylesheet" href={fontsHref([values.headingFont, values.bodyFont, values.uiFont])} precedence="default" />
      <header className="border-b border-rule px-6 pb-3 pt-5 text-center">
        <p className="font-ui text-[0.65rem] uppercase tracking-[0.15em] text-muted">{today}</p>
        {logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={logoUrl} alt={values.siteName} className="mx-auto my-2 max-h-16 object-contain" />
        ) : (
          <p className="my-1 font-heading text-4xl font-bold text-primary">{values.siteName || "Site name"}</p>
        )}
        {values.tagline && <p className="font-body text-sm italic text-muted">{values.tagline}</p>}
      </header>
      <nav className="flex justify-center gap-5 border-b-2 border-primary px-4 py-2 font-ui text-xs font-semibold text-primary">
        {["News", "Opinion", "Features", "Arts & Culture", "Sports", "Games"].map((n) => (
          <span key={n} className="hover:text-accent">
            {n}
          </span>
        ))}
      </nav>
      <div className="grid grid-cols-3 gap-6 px-6 py-5">
        <article className="col-span-2 space-y-2">
          <p className="font-ui text-[0.65rem] font-semibold uppercase tracking-[0.12em] text-accent">Campus</p>
          <h3 className="font-heading text-3xl font-bold leading-tight text-primary">
            Students Rally for Later School Start Times
          </h3>
          <p className="font-body text-base leading-snug text-muted">
            A petition with more than 800 signatures goes before the board next week.
          </p>
          <p className="font-ui text-[0.65rem] font-medium uppercase tracking-[0.08em] text-muted">
            By <span className="text-ink">Jordan Lee</span> and <span className="text-ink">Sam Patel</span>
          </p>
          <p className="font-body text-sm leading-relaxed text-ink">
            When the first bell rang at 7:25 on Monday, half of the junior class was still in the parking lot. The
            organizers say that is exactly the point: research on teenage sleep suggests a later start would improve
            attendance and grades. <span className="text-accent underline">Read the proposal</span>.
          </p>
        </article>
        <aside className="relative space-y-2 pl-0">
          <span aria-hidden className="absolute -left-3 inset-y-0 border-l border-rule" />
          <p className="font-ui text-[0.65rem] font-semibold uppercase tracking-[0.12em] text-accent">Sports</p>
          <h4 className="font-heading text-lg font-bold leading-snug text-primary">Varsity Soccer Clinches Division Title</h4>
          <p className="font-ui text-[0.65rem] uppercase tracking-[0.08em] text-muted">By Ava Chen</p>
          <div className="border-t border-rule pt-2">
            <h4 className="font-heading text-lg font-bold leading-snug text-primary">Opinion: Bring Back the Library Hours</h4>
          </div>
        </aside>
      </div>
      <footer className="border-t border-rule px-6 py-3 text-center font-ui text-xs text-muted">
        {values.footerText || `© ${new Date().getFullYear()} ${values.siteName}`}
      </footer>
    </div>
  );
}
