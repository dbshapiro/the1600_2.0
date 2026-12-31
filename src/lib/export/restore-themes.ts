import { z } from "zod";
import { THEME_NAME_MAX, themeName, themeNameKey, themeShape } from "@/lib/themes";

const themeRow = z.object({
  id: z.string().regex(/^[\w-]{1,64}$/),
  name: themeName,
  ...themeShape,
  createdAt: z.coerce.date().catch(() => new Date()),
});
export type ThemeRow = z.infer<typeof themeRow>;

/**
 * Decide what restoring a backup's themes should do, without doing it.
 * A site in use keeps its own themes and gains the missing ones. A new site
 * takes the backup's version of any theme both have (the starter ones).
 * `rows` is data/themes.json as found: null in backups from before themes
 * existed, and not to be trusted, since anyone can edit a zip.
 */
export function planThemes(rows: unknown, onSite: ThemeRow[], fresh: boolean) {
  const plan = { create: [] as ThemeRow[], update: [] as ThemeRow[], alreadyThere: 0, notes: [] as string[] };
  if (!Array.isArray(rows)) return plan;

  const incoming = new Map<string, ThemeRow>();
  for (const r of rows) {
    const theme = themeRow.safeParse(r);
    if (theme.success) {
      incoming.set(theme.data.id, theme.data);
      continue;
    }
    const name = themeName.safeParse(r?.name);
    plan.notes.push(name.success ? `The theme “${name.data}” was left out, because its details aren't valid.` : "A theme was left out, because its name isn't valid.");
  }

  // Names are handed out in order of who gets to keep theirs.
  const taken = new Set<string>();
  const claim = (name: string) => {
    let free = name;
    for (let n = 2; taken.has(themeNameKey(free)); n++) free = `${name.slice(0, THEME_NAME_MAX - 1 - String(n).length).trimEnd()} ${n}`;
    taken.add(themeNameKey(free));
    return free;
  };

  if (!fresh) onSite.forEach((t) => claim(t.name));
  for (const t of incoming.values()) {
    const exists = onSite.some((s) => s.id === t.id);
    if (exists) plan.alreadyThere++;
    if (exists && !fresh) continue;
    const name = claim(t.name);
    if (name !== t.name) plan.notes.push(`The theme “${t.name}” was added as “${name}”, because another theme already has that name.`);
    plan[exists ? "update" : "create"].push({ ...t, name });
  }
  if (fresh) {
    const extra = onSite.filter((t) => !incoming.has(t.id)).map((t) => ({ ...t, name: claim(t.name) }));
    plan.update.push(...extra);
    if (extra.length) plan.notes.push(`These themes weren't in the backup. Delete them in Admin → Appearance if you don't want them: ${extra.map((t) => t.name).join(", ")}.`);
  }
  return plan;
}
