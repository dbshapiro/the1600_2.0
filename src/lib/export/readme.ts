import type { ReadableFormat } from "./types";

/** The first file someone opens, maybe years from now, maybe without knowing what a CMS is. */
export function readMe(o: {
  siteName: string;
  label: string;
  articles: number;
  date: Date;
  formats: ReadableFormat[];
  whole: boolean;
  imports: boolean;
}): string {
  const date = o.date.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
  const read = [
    o.formats.includes("pdf") && "  pdf      Printable copies. Double-click to open.",
    o.formats.includes("rtf") && "  rtf      Editable copies. Open in Word, Google Docs or Pages.",
    o.formats.includes("txt") && "  text     Plain text. Opens in anything.",
  ].filter(Boolean);
  return `${o.siteName.toUpperCase()}
${o.label}, saved on ${date}
${o.articles} article${o.articles === 1 ? "" : "s"}


TO READ THE ARTICLES
${
  read.length
    ? `
Open one of these folders. Inside, articles are grouped by edition.

${read.join("\n")}
`
    : `
This export has no PDF, Word or text copies, only data. Follow the next
section to turn it into a website you can read.
`
}

TO TURN THIS INTO A WEBSITE

You don't need the software that made this. You need a computer with
Python 3, which is free from python.org (many computers already have it).

  1. Unzip this file, if you haven't.
  2. Open a terminal in this folder.
       Mac:      right-click the folder, then Services > New Terminal at Folder.
       Windows:  open the folder, type cmd in the address bar, press Enter.
  3. Type this and press Enter:

       python3 rebuild_website.py

     On Windows, if that isn't found, type:  py rebuild_website.py

It makes a new folder called "rebuilt-website" next to this one. Inside are a
complete website you can open or put online, a database (the1600.sqlite) and
spreadsheets (csv).


TO LOAD THIS BACK INTO THE 1600'S OWN SOFTWARE

In the software's folder, with its database running:

       npm run restore -- "path/to/this.zip"

It only adds what's missing. It never deletes or replaces anything.


WHAT ELSE IS IN HERE

  data                Every article and setting, in JSON. This is the master
                      copy: everything else can be made again from it.
  uploads             ${o.imports ? "Photos, and the original files that were imported." : "Photos."}
  ARCHIVE-FORMAT.md   Exact details, for a programmer.
  manifest.json       A list of every file, used to detect damage.


GOOD TO KNOW

  * Keep this zip whole, and keep copies in two or more places.
  * Articles marked DRAFT were never published. Check before sharing them.
  * Fields the paper hid from its article pages (such as private notes) are in
    the data folder. Check before sharing it.
  * Admin logins, passwords and AI keys are not in here.${o.whole ? "" : `
  * This is only part of the website (${o.label}).`}
  * If there is a PROBLEMS.txt, it lists anything that couldn't be saved.
`;
}
