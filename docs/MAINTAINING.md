# Taking over The 1600's website

Start here if you've inherited this project. It assumes you know a little
coding, not that you've seen this code.

## If you only do three things

1. **Back up after every edition.** Admin → Export & backup → The whole website.
   Keep the zip in two places, such as the school's Drive and a USB stick.
2. **Know where three things are:** this code, the server it runs on, and its
   `.env` file (passwords and keys, never stored in the code).
3. **Try restoring a backup once a year** (below). An untested backup is a guess.

## Running it on your computer

See README.md. In short, two programs must be running:

| Command | What it does |
|---|---|
| `npm run db:local` | starts the database, then returns |
| `npm run dev` | starts the site at http://localhost:3000; leave it open. The first visit to each page takes a moment longer, because pages are built when first opened. The school's server doesn't have this delay |

## Getting data out and back in

- **Out:** Admin → Export & backup. Also on each article, edition and section.
- **Back into this software:** Admin → Import → Backup. It shows what's inside
  before adding anything, and never deletes or replaces anything.
  For very large backups there's also a command, `npm run restore -- "backup.zip"`
  (add `--check` to only look). With Docker:

  ```sh
  docker compose cp backup.zip app:/tmp/backup.zip
  docker compose exec app npm run restore -- /tmp/backup.zip
  docker compose restart app
  ```

- **Into something else entirely:** every zip contains `rebuild_website.py`,
  which makes a plain website, a SQLite database and spreadsheets with only
  Python. The data itself is explained in [ARCHIVE-FORMAT.md](ARCHIVE-FORMAT.md).

Backups don't contain admin logins or AI keys. After restoring to a new server,
sign in with the `ADMIN_EMAIL` and `ADMIN_PASSWORD` from its settings and
re-enter the AI key. People in the Google Group get in as usual; anyone who was
invited has to be invited again. Roles start over too: see
[GOOGLE-SIGN-IN.md](GOOGLE-SIGN-IN.md#roles).

## Where to change things

It's a Next.js app: one TypeScript program that is both the public site and the
admin. A folder under `src/app` is a web address, and its `page.tsx` is the page.

| To change… | Look in |
|---|---|
| How a public page looks | `src/app/(site)/`, `src/components/site/` |
| An admin screen | `src/app/admin/(panel)/`, `src/components/admin/` |
| What gets stored | `prisma/schema.prisma`, then `npm run db:migrate` |
| Article web addresses | `src/lib/urls.ts` (the only place they're built) |
| PDF and Word importing | `src/lib/import/` |
| AI providers | `src/lib/ai/` |
| Homepage grid | `src/lib/homepage/`, `src/components/homepage/` |
| What the site editor can design, and its blocks | `src/lib/homepage/designs.ts`. Header and footer blocks: `src/components/site/SiteBlockContent.tsx`. Parts of article, section and other pages: `page-parts.tsx` and `PageBlockContent.tsx` beside it |
| Which built-in words can be typed over in the site editor, and the originals | `src/lib/homepage/wording.ts` |
| What can be colored in the site editor | `src/lib/homepage/colors.ts` (the list for each kind of block), `ColorsPanel.tsx` in `src/app/admin/(panel)/homepage/` |
| Fonts, sizes, bold and italic in the site editor | `src/lib/homepage/text-style.ts` (which controls each kind of block gets), `TextStyleBar.tsx` in `src/app/admin/(panel)/homepage/`. They apply to the elements marked `data-own` in a block |
| Bold, italic, underline and links on some words of a text block | `src/lib/homepage/rich.ts` (how they're stored), `TextEditor.tsx` in `src/app/admin/(panel)/homepage/` (typing), `src/components/homepage/RichWords.tsx` (on the page) |
| How a designed page fits each article's real content | `src/lib/homepage/flow.ts` (turns the grid into rows and columns that grow with the text) |
| The homepage editor's boxes (and how they take turns with the page) | `src/components/admin/Popout.tsx` |
| Keyboard shortcuts | `src/lib/shortcuts/list.ts` (add one there), `src/components/admin/Shortcuts.tsx` |
| Who can sign in | `src/lib/people.ts`, `src/lib/google/`; setup in [GOOGLE-SIGN-IN.md](GOOGLE-SIGN-IN.md) |
| What each role can do | `src/lib/roles.ts`. Every admin page and action calls `requireAdmin()`, which means “Homepage and article editor” or above; pass a role to ask for another |
| Fonts | `src/lib/fonts/`, `public/fonts/`, `scripts/update-fonts.ts` |
| Export, backup, restore | `src/lib/export/`, `scripts/` |

Folders in (parentheses) only group files; they aren't part of the address.

**If you add something new to the database**, add it to the export
(`src/lib/export/load.ts` and `archive.ts`), the restore (`restore.ts`) and
ARCHIVE-FORMAT.md, or backups will silently leave it out.

## Fonts

The site serves its own fonts, so it works where Google is blocked. Each font's
CSS lists our file first and Google's second; browsers only try the second if
the first fails to load.

- **28 fonts come with the code**, in `public/fonts`, each with its license.
- **Anyone can add more** in Admin → Appearance → Add a font. Those files are
  uploads, and the list is in the database (`Font`). Whole-site backups include them.

| Command | When |
|---|---|
| `npm run fonts -- list` | once a year or so: refresh the names people can search (`src/lib/fonts/google-fonts.json`) |
| `npm run fonts` | after changing the list in `src/lib/fonts.ts`: download the built-in fonts again |

Both need the internet but no key or account. Commit what they change.

If you store a font name somewhere new, save it with `saveWithFonts()` and add
it to `usesOf()`, both in `src/lib/fonts/library.ts`. Otherwise someone could
remove a font that's in use.

Designs from the site editor also name fonts (`textStyle`). `usesOf()` checks
drafts and published designs, but not snapshots. If a design names a font the
site no longer has, the page still works and uses a basic font instead.

## Before you publish a change

```sh
npm run typecheck
npm run lint
npm test
python3 scripts/test_rebuild_website.py
npm run build
```

Update packages one at a time, and never a major version (7 → 8) without
reading its upgrade guide and making a backup first.
