// Keeps the fonts that come with the site up to date. Needs the internet.
//   npm run fonts            download every font listed in src/lib/fonts.ts again
//   npm run fonts -- list    refresh the list of names people can search in Appearance
//
// To build another font in for good: add its name to src/lib/fonts.ts, run
// `npm run fonts`, and commit what changed. (For everyday use there's no need:
// Admin → Appearance → Add a font does it without code.)
import { createHash } from "crypto";
import { mkdir, rm, writeFile } from "fs/promises";
import path from "path";
import { ALL_FONTS } from "../src/lib/fonts";
import { downloadFamily } from "../src/lib/fonts/download";
import { FONT_NAME, type FontFace } from "../src/lib/fonts/faces";

const root = path.join(__dirname, "..");
const out = path.join(root, "public", "fonts");

/** Each font's licence must travel with its files. Google keeps them in this public repository. */
async function licence(family: string) {
  const folder = family.toLowerCase().replace(/ /g, "");
  for (const file of [`ofl/${folder}/OFL.txt`, `apache/${folder}/LICENSE.txt`, `ufl/${folder}/UFL.txt`]) {
    const res = await fetch(`https://raw.githubusercontent.com/google/fonts/main/${file}`);
    if (res.ok) return { name: path.basename(file), text: await res.text() };
  }
  throw new Error(`No licence found for ${family}`);
}

async function builtIn() {
  // Download everything before touching the folder, so a failure changes nothing.
  const all = await Promise.all(ALL_FONTS.map(async (family) => ({ family, ...(await downloadFamily(family)), licence: await licence(family) })));
  await rm(out, { recursive: true, force: true });
  const manifest: Record<string, FontFace[]> = {};
  let total = 0;
  for (const f of all) {
    const slug = f.family.toLowerCase().replace(/ /g, "-");
    await mkdir(path.join(out, slug), { recursive: true });
    await writeFile(path.join(out, slug, f.licence.name), f.licence.text);
    manifest[f.family] = [];
    for (const face of f.faces) {
      const data = f.files.get(face.google)!;
      // The name includes a fingerprint of the contents, so browsers can keep
      // a file forever: a new version of the font gets a new name.
      const name = `${face.subset}-${createHash("sha256").update(data).digest("hex").slice(0, 10)}.woff2`;
      await writeFile(path.join(out, slug, name), data);
      manifest[f.family].push({ ...face, url: `/fonts/${slug}/${name}` });
    }
    total += f.bytes;
    console.log(`${f.family.padEnd(20)} ${String(Math.round(f.bytes / 1024)).padStart(4)} KB  ${[...new Set(f.faces.map((x) => x.weight + (x.style === "italic" ? "i" : "")))].join(" ")}`);
  }
  await writeFile(path.join(root, "src/lib/fonts/builtin.json"), JSON.stringify(manifest, null, 1) + "\n");
  console.log(`${all.length} fonts, ${(total / 1024 / 1024).toFixed(2)} MB`);
}

type Listed = { family: string; category: string; subsets: string[]; popularity: number; size: number; isOpenSource: boolean };

async function list() {
  const res = await fetch("https://fonts.google.com/metadata/fonts"); // public, no key needed
  const all = ((await res.json()) as { familyMetadataList: Listed[] }).familyMetadataList;
  // Google sends the few enormous ones (over 30 MB, all Chinese) in a format the site can't use.
  const fonts = all
    .filter((f) => f.isOpenSource && f.size < 30_000_000 && f.subsets.includes("latin") && FONT_NAME.test(f.family))
    .sort((a, b) => a.popularity - b.popularity)
    .map((f) => [f.family, f.category]);
  if (fonts.length < 1000) throw new Error("Google's list looks wrong, so the old one was kept.");
  const rows = fonts.map((f) => JSON.stringify(f)).join(",\n");
  await writeFile(path.join(root, "src/lib/fonts/google-fonts.json"), `{"updated":"${new Date().toISOString().slice(0, 10)}","fonts":[\n${rows}\n]}\n`);
  console.log(`${fonts.length} names saved.`);
}

(process.argv[2] === "list" ? list() : builtIn()).catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
