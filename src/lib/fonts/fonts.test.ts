import { existsSync, readFileSync } from "fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ rows: [] as { family: string }[], stored: new Set<string>(), uses: 0, designs: [] as { id: string; draft: unknown; published: unknown }[] }));
vi.mock("@/lib/db", () => {
  const db: Record<string, unknown> = {
    font: {
      findMany: async () => h.rows,
      findUnique: async ({ where }: { where: { family: string } }) => h.rows.find((r) => r.family === where.family) ?? null,
      create: async ({ data }: { data: { family: string } }) => h.rows.push(data),
      delete: async ({ where }: { where: { family: string } }) => (h.rows = h.rows.filter((r) => r.family !== where.family)),
    },
    siteSettings: { count: async () => h.uses },
    theme: { findMany: async () => (h.uses ? [{ name: "Navy" }] : []) },
    homepageLayout: { findMany: async () => h.designs },
    $executeRaw: async () => 0,
  };
  // Run one at a time, as the real lock makes them.
  let last: Promise<unknown> = Promise.resolve();
  db.$transaction = (work: (tx: unknown) => Promise<unknown>) => (last = last.catch(() => {}).then(() => work(db)));
  return { db };
});
vi.mock("@/lib/storage", () => ({
  storeFile: async () => {
    const url = `/uploads/fonts/file-${Math.random().toString(36).slice(2)}.woff2`;
    h.stored.add(url);
    return url;
  },
}));
vi.mock("@/lib/import/files", () => ({ deleteStoredFile: async (u: string) => void h.stored.delete(u) }));

import { ALL_FONTS } from "@/lib/fonts";
import { checkFonts, withKnownFonts } from "./backup";
import builtin from "./builtin.json";
import { FontError, downloadFamily } from "./download";
import { FONT_NAME, facesToCss, isSafeFace, isWoff2, parseGoogleCss, type FontFace } from "./faces";
import { addFont, fontCss, removeFont, saveWithFonts } from "./library";
import list from "./google-fonts.json";

const url = (file: string) => `https://fonts.gstatic.com/s/bitter/v40/${file}.woff2`;
const rule = (subset: string, weight: number, src = url(`${subset}${weight}`), style = "normal", range = "U+0000-00FF, U+0131") =>
  `/* ${subset} */\n@font-face {\n  font-family: 'Bitter';\n  font-style: ${style};\n  font-weight: ${weight};\n  font-stretch: 100%;\n  font-display: swap;\n  src: url(${src}) format('woff2');\n  unicode-range: ${range};\n}\n`;
const woff2 = (size = 100) => {
  const b = Buffer.alloc(size);
  b.write("wOF2");
  b.writeUInt32BE(size, 8);
  return new Uint8Array(b);
};
const face: FontFace = { style: "normal", weight: 400, subset: "latin", range: "U+0000-00FF", url: "/uploads/fonts/a.woff2", google: url("a") };

describe("built-in fonts", () => {
  it("has every file for every font, with its licence", () => {
    expect(Object.keys(builtin).sort()).toEqual([...ALL_FONTS].sort());
    for (const [family, faces] of Object.entries(builtin) as [string, FontFace[]][]) {
      expect(faces.some((f) => f.weight === 400 && f.style === "normal" && f.subset === "latin"), family).toBe(true);
      for (const f of faces) {
        expect(isSafeFace(f), f.url).toBe(true);
        expect(isWoff2(new Uint8Array(readFileSync(`public${f.url}`))), f.url).toBe(true);
      }
      const folder = `public/fonts/${family.toLowerCase().replace(/ /g, "-")}`;
      expect(existsSync(`${folder}/OFL.txt`) || existsSync(`${folder}/LICENSE.txt`), family).toBe(true);
    }
  });

  it("only lists names that can be added", () => {
    expect(list.fonts.length).toBeGreaterThan(1000);
    expect(list.fonts.filter(([name]) => !FONT_NAME.test(name))).toEqual([]);
  });
});

describe("reading Google's stylesheet", () => {
  it("keeps the letters and weights the site uses", () => {
    const css = rule("cyrillic", 400) + [300, 400, 500, 600, 700].map((w) => rule("latin", w)).join("") + rule("latin-ext", 400, url("i"), "italic");
    expect(parseGoogleCss(css, "Bitter")!.map((f) => `${f.subset} ${f.weight} ${f.style}`)).toEqual(["latin 400 normal", "latin 600 normal", "latin 700 normal", "latin-ext 400 italic"]);
  });

  it("uses the nearest weight when there's no regular", () => {
    expect(parseGoogleCss(rule("latin", 300) + rule("latin", 700), "Bitter")!.map((f) => f.weight)).toEqual([300, 700]);
  });

  it("refuses the whole answer rather than half a font", () => {
    for (const src of ["https://fonts.gstatic.com/l/font?kit=abc&skey=1", "https://evil.test/a.woff2", url("a").replace("https", "http"), url('a");}body{')]) {
      expect(parseGoogleCss(rule("latin", 400) + rule("latin", 700, src), "Bitter")).toBeNull();
    }
    expect(parseGoogleCss(rule("latin", 400, url("a"), "normal", "U+0; color: red"), "Bitter")).not.toContainEqual(expect.objectContaining({ range: expect.stringContaining("red") }));
  });
});

it("never writes anything unsafe into a stylesheet", () => {
  const bad = ['";}</style><script>', "a.woff2)", "../../x", "https://evil.test/a.woff2", "/uploads/../../.env"];
  for (const b of bad) {
    expect(facesToCss("Bitter", [{ ...face, url: b }, { ...face, google: b }, { ...face, range: b }, { ...face, subset: b }, { ...face, style: b as "normal" }])).toBe("");
    expect(facesToCss(b, [face])).toBe("");
  }
  expect(facesToCss("Bitter", [face])).toMatch(/src:url\("\/uploads\/fonts\/a\.woff2"\) format\("woff2"\),url\("https:\/\/fonts\.gstatic\.com/);
});

describe("adding and removing", () => {
  const files = new Map<string, () => Response>();
  beforeEach(() => {
    h.rows = [];
    h.stored.clear();
    h.uses = 0;
    files.clear();
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", async (u: URL) => {
      if (u.host === "fonts.googleapis.com") return u.searchParams.get("family")!.startsWith("Bitter:") ? new Response(rule("latin", 400) + rule("latin", 700)) : new Response("", { status: 400 });
      return files.get(u.href)?.() ?? new Response(woff2());
    });
  });

  it("adds once, even when two people click together", async () => {
    const done = await Promise.all([addFont("Bitter"), addFont("Bitter")]);
    expect(done.filter((d) => d.added)).toHaveLength(1);
    expect(h.rows).toHaveLength(1);
    expect(h.stored.size).toBe(2); // the loser's copies are cleaned up
    expect(await addFont("Bitter")).toEqual({ added: false });
    expect(await fontCss(["Bitter", "Missing"])).toContain('"Bitter"');
  });

  it("adds nothing if one file fails, is damaged or is too big", async () => {
    for (const bad of [() => new Response("", { status: 500 }), () => new Response("<html>"), () => new Response(woff2(1024 * 1024 + 1)), () => { throw new TypeError("offline"); }]) {
      files.set(url("latin700"), bad);
      await expect(addFont("Bitter")).rejects.toThrow(FontError);
    }
    expect(h.rows).toEqual([]);
    expect(h.stored.size).toBe(0);
  });

  it("explains made-up and unsafe names", async () => {
    await expect(addFont("Nope")).rejects.toThrow(/no font called “Nope”/);
    await expect(addFont('Bitter";}')).rejects.toThrow(/letters, numbers and spaces/);
    await expect(downloadFamily("Nope")).rejects.toThrow(FontError);
  });

  it("only removes added fonts nothing uses, and only saves fonts the site has", async () => {
    await addFont("Bitter");
    const look = { headingFont: "Bitter", bodyFont: "Lora", uiFont: "Inter" };
    expect(await saveWithFonts(look, async () => "saved")).toBe("saved");
    h.uses = 1;
    await expect(removeFont("Bitter")).rejects.toThrow("the live site and the theme “Navy”");
    h.uses = 0;
    const block = { id: "a", type: "text", text: "Hi", x: 0, y: 0, w: 4, h: 1, textStyle: { fonts: { body: "Bitter" } } };
    h.designs = [{ id: "footer", draft: { blocks: [] }, published: { blocks: [block] } }];
    await expect(removeFont("Bitter")).rejects.toThrow("the footer in the site editor");
    h.designs = [];
    await expect(removeFont("Lora")).rejects.toThrow(/can’t be removed/);
    h.uses = 0;
    await removeFont("Bitter");
    expect(h.stored.size).toBe(0);
    await expect(saveWithFonts(look, async () => "saved")).rejects.toThrow(/doesn’t have the font “Bitter”/);
  });
});

describe("fonts in a backup", () => {
  const row = (changes: object = {}, family = "Bitter") => ({ family, createdAt: "2026-12-30T00:00:00Z", faces: [{ ...face, file: "uploads/fonts/a.woff2", ...changes }] });
  const read = async (f: string) => (f.endsWith("a.woff2") ? woff2() : f.endsWith("html.woff2") ? new TextEncoder().encode("<html>".repeat(20)) : null);

  it("keeps good ones and ignores older backups without any", async () => {
    expect((await checkFonts([row()], read)).good.map((f) => f.family)).toEqual(["Bitter"]);
    expect(await checkFonts(null, read)).toEqual({ good: [], notes: [] });
  });

  it("leaves out anything tampered with", async () => {
    const evil = [
      row({}, 'x";}</style><script>'),
      row({ file: "uploads/fonts/html.woff2" }),
      row({ file: "uploads/fonts/gone.woff2" }),
      row({ file: "uploads/../../.env" }),
      row({ file: "uploads/media/a.woff2" }),
      row({ url: "https://evil.test/a.woff2" }),
      row({ google: "https://evil.test/a.woff2" }),
      row({ range: "U+0;}body{display:none" }),
      { family: "Empty", faces: [] },
      null,
    ];
    const { good, notes } = await checkFonts(evil, read);
    expect(good).toEqual([]);
    expect(notes).toHaveLength(evil.length);
  });

  it("swaps a missing font for the standard one, once per font in the notes", () => {
    const notes: string[] = [];
    const known = new Set(["Inter"]);
    const look = { headingFont: "Gone", bodyFont: "Gone", uiFont: "Inter" };
    expect(withKnownFonts(look, known, notes)).toEqual({ headingFont: "Playfair Display", bodyFont: "Source Serif 4", uiFont: "Inter" });
    withKnownFonts(look, known, notes);
    expect(notes).toHaveLength(2);
  });
});
