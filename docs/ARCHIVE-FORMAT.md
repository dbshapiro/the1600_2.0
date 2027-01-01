# The 1600 archive format (version 1)

This describes the .zip made by **Admin → Export & backup**. It is written for
someone who has the zip but not the software that made it.

Everything is an ordinary file: UTF-8 text, JSON, JPEG/PNG and PDF. No special
program is needed to read any of it.

## Two scripts read it

| You want to… | Use |
|---|---|
| Get a website and a database out of it, with no CMS | `python3 rebuild_website.py` (included in the zip; needs only Python 3) |
| Load it back into The 1600 CMS | Admin → Import → Backup, or `npm run restore -- archive.zip` in a terminal |

## Folder layout

All files sit inside one top-level folder in the zip.

```
READ ME FIRST.txt         what this is, in plain English
manifest.json             format version, scope, counts, checksum of every file
rebuild_website.py        turns this folder into a website
ARCHIVE-FORMAT.md         this document
text/<edition>/<slug>.txt   \
rtf/<edition>/<slug>.rtf     } for reading and printing (present if chosen)
pdf/<edition>/<slug>.pdf    /
data/articles/<edition>/<slug>.json   one file per article: the master copy
data/editions.json
data/categories.json      sections of the paper
data/writers.json
data/fields.json          the article form: built-in and custom fields, in order
data/images.json          photo details
data/files.json           which web address each file in uploads/ had
data/site.json            site name, colors, fonts, logo
data/homepage.json        whole-site exports only
data/themes.json          whole-site exports only: saved themes (missing from older exports)
data/fonts.json           whole-site exports only: fonts added to the site (missing from older exports)
data/flags.json           whole-site exports only: editors' "check this" notes
data/imports.json         only if import files were included
uploads/...               the photo files, added fonts (and original PDFs, if included)
```

`<edition>` is the edition's slug, or `no-edition`.

An export of one edition or section holds only the editions, writers, sections
and photos its articles use. `scope.type` in the manifest says which it is:
`all`, `edition`, `category`, `articles`, or `article`.

**Not included:** admin accounts, passwords and AI keys.

## manifest.json

```json
{
  "format": "the-1600-archive",
  "formatVersion": 1,
  "exportedAt": "2026-12-30T20:00:00.000Z",
  "siteName": "The 1600",
  "scope": { "type": "edition", "label": "Fall 2026" },
  "includesDrafts": true,
  "counts": { "articles": 17, "editions": 1, "categories": 6, "writers": 20, "images": 12 },
  "problems": ["Photo file missing: /uploads/media/x.jpg"],
  "files": [ { "path": "data/editions.json", "bytes": 210, "sha256": "…" } ]
}
```

`files` lists everything except manifest.json itself. A reader should refuse a
`formatVersion` higher than it knows.

## Articles

```json
{
  "id": "cmw…", "slug": "hooked", "path": "/fall-2026/article/hooked",
  "status": "PUBLISHED",
  "title": "Hooked", "subtitle": "",
  "publishedAt": "2026-…Z", "showDate": false, "createdAt": "…", "updatedAt": "…",
  "edition": { "id": "…", "slug": "fall-2026", "label": "Fall 2026" },
  "categories": [ { "id": "…", "slug": "opinion", "name": "Opinion", "type": "STANDARD" } ],
  "writers": [ { "id": "…", "slug": "jane-doe", "name": "Jane Doe" } ],
  "image": { "id": "…", "url": "/uploads/media/x.jpg", "file": "uploads/media/x.jpg" },
  "imageCaption": "", "imageAttribution": "",
  "body":      { "html": "<p>…</p>", "text": "…", "doc": { "type": "doc" } },
  "citations": { "html": "", "text": "", "doc": null },
  "embedHtml": "",
  "customFields": [ { "key": "custom_x", "label": "Location", "type": "TEXT", "value": "Gym", "html": "Gym", "text": "Gym" } ]
}
```

- `status` is `PUBLISHED` or `DRAFT`. **Drafts were never public**; don't publish them by accident.
- `path` is where the article lived on the site: `/<edition>/article/<slug>`,
  `/<edition>/game/<slug>`, or without the edition part if it has none.
- `edition`, `image` and `publishedAt` can be `null`. `image.file` is `null` if the photo file was missing.
- `publishedAt` is the publication date. Its day, read in UTC, is the day the paper chose or
  published on; the time of day only breaks ties in the order (newest first). A draft can have one too.
- `showDate` says whether readers saw that date on the article. Most articles hide it, and a public
  website should follow it. If it's missing (older exports), treat it as `false`.
- The **first** category is the main one. Writers are in byline order.
- Rich text comes three ways. `html` is what to use for a new website. `text` is
  plain. `doc` is the CMS editor's own format (Tiptap/ProseMirror JSON), used by the restore script.
- `html` can contain `<img src="…">` with an old web address; look it up in `data/files.json`.
- `embedHtml` is code pasted from a game or crossword site. Treat it as
  untrusted: the CMS shows it inside a sandboxed `<iframe>`.
- In `customFields`, `value` is the stored value (for type `IMAGE`, an id in
  `data/images.json`; for `RICHTEXT`, an editor document). `html` and `text` are
  that value ready to show. Dates and numbers are left as stored (`2026-12-30`).
- **`customFields` includes fields hidden from the public page** (`showOnArticlePage: false`
  in `data/fields.json`), such as private notes. A public website should skip them.
- Links in `html` to the paper's own pages look like `/fall-2026/article/hooked`.

## The other data files

Each is an array of objects, except `site.json`, `homepage.json` and `imports.json` (single objects).
Dates are ISO 8601 in UTC. In a partial export an id can point to something
that isn't included; treat it as empty. `id`s are random strings, unique across the archive.

- **editions**: `id, slug, season (FALL|WINTER|SPRING|SUMMER), year, label, sortOrder (higher = newer), createdAt`
- **categories**: `id, slug, name, description, type (STANDARD|GAMES), showInNav, sortOrder (lower = first), parentId (null = top level), createdAt`
- **writers**: `id, slug, name, bio, photoId (→ images), createdAt`
- **images**: `id, url, file (path in this archive, or null), mime, width, height, alt, createdAt`
- **files**: `url` (old address), `file` (path in this archive). Covers every file in `uploads/`.
- **fields**: `id, key, label, type, builtIn, required, sortOrder, showOnArticlePage, helpText, createdAt`
- **site**: `siteName, tagline, footerText, logoId (→ images), colorPrimary, colorAccent, colorBg, colorText, colorMuted, colorBorder, headingFont, bodyFont, uiFont`
- **homepage**: `{ layout, designs, snapshots }`. `designs` holds everything else designed in the site editor: `header`, `footer`, one per kind of page (`article`, `game`, `section`, `edition`, `writer`, `notFound`), and designs for a single page (`article-<article id>`, `section-<category id>`), which win over the shared one. `publishedAt` empty = the site used its original one. Blocks sit on a 12-column grid (`x, y, w, h`; one row = 40px); article blocks point to articles by `articleId`. Any other block with `text` shows those words instead of its usual ones. A layout, and each block in it, can have `colors`: `{ hex, theme, linked }` for each of `primary, accent, bg, text, muted, border, line`. `hex` is the color; if `linked` is true, use the site's color named by `theme` instead (`primary` = `colorPrimary`, and so on). A block can also have `textStyle`: `fonts` (by part: `heading`, `body`, `ui`), `size` in pixels, `bold` and `italic`; anything missing is as usual. A text block's `marks` format some of its words: `{ from, to, bold, italic, underline, href }`, where `from` and `to` count characters of `text` from 0, and `to` isn't included.
- **themes**: `id, name, createdAt`, and the same six colors and three fonts as **site**. Choices offered
  in the CMS's Appearance editor; what the website actually used is in **site**.
- **fonts**: `family, createdAt, faces`. Google Fonts someone added; the font files are in `uploads/`. Each of `faces` is one file:
  `style (normal|italic), weight, subset, range (letters it covers, as CSS unicode-range), url (old address), file (path in this archive, or null), google (Google's copy)`.
  The 28 fonts that come with the CMS aren't included; any font named in **site** can be downloaded free from fonts.google.com.
- **flags**, **imports**: working data copied as stored, useful only to the CMS.

## A single article saved as JSON

Exporting one article as JSON gives one .json file instead of a zip:

```json
{
  "format": "the-1600-article", "formatVersion": 1, "exportedAt": "…",
  "article": { },
  "editions": [], "categories": [], "writers": [], "images": [], "fields": [], "site": { },
  "files": [ { "url": "/uploads/media/x.jpg", "file": "uploads/media/x.jpg", "dataBase64": "…" } ]
}
```

The parts are the same objects as above, with photos stored inside the file as
base64 text. Both scripts accept this file too.
