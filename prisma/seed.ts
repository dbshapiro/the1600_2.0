// Run with: npm run db:seed
// Safe to re-run: everything is upserted, existing data is left alone.
import "dotenv/config";
import bcrypt from "bcryptjs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { BUILT_IN_FIELDS } from "../src/lib/fields";
import { editionLabel, editionSlug, editionSortKey } from "../src/lib/editions";
import type { Season } from "../src/generated/prisma/enums";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });

async function main() {
  // Admin user
  const email = (process.env.ADMIN_EMAIL ?? "admin@the1600.local").toLowerCase();
  const password = process.env.ADMIN_PASSWORD ?? "change-me-please";
  await db.user.upsert({
    where: { email },
    update: {},
    create: { email, name: "Site Manager", role: "QUETTAADMIN", passwordHash: await bcrypt.hash(password, 12) },
  });

  // Built-in fields (keep existing order/labels if the manager changed them)
  for (const [i, f] of BUILT_IN_FIELDS.entries()) {
    await db.fieldDefinition.upsert({
      where: { key: f.key },
      update: { builtIn: true, type: f.type },
      create: {
        key: f.key,
        label: f.label,
        type: f.type,
        builtIn: true,
        required: f.required ?? false,
        helpText: f.helpText ?? "",
        sortOrder: i,
      },
    });
  }

  await db.siteSettings.upsert({ where: { id: "site" }, update: {}, create: { id: "site" } });
  await db.homepageLayout.upsert({ where: { id: "home" }, update: {}, create: { id: "home" } });

  // Starter categories – the manager can rename/delete/rearrange these.
  const tree: { name: string; slug: string; type?: "GAMES"; children?: { name: string; slug: string }[] }[] = [
    { name: "News", slug: "news", children: [{ name: "Campus", slug: "campus" }, { name: "Politics", slug: "politics" }] },
    {
      name: "Opinion",
      slug: "opinion",
      children: [
        { name: "Editorials", slug: "editorials" },
        { name: "Letters", slug: "letters" },
      ],
    },
    { name: "Features", slug: "features" },
    { name: "Arts & Culture", slug: "arts-culture" },
    { name: "Sports", slug: "sports" },
    { name: "Games", slug: "games", type: "GAMES" },
  ];
  for (const [i, c] of tree.entries()) {
    const parent = await db.category.upsert({
      where: { slug: c.slug },
      update: {},
      create: { name: c.name, slug: c.slug, sortOrder: i, type: c.type ?? "STANDARD" },
    });
    for (const [j, child] of (c.children ?? []).entries()) {
      await db.category.upsert({
        where: { slug: child.slug },
        update: {},
        create: { name: child.name, slug: child.slug, sortOrder: j, parentId: parent.id },
      });
    }
  }

  // The two example editions
  for (const [season, year] of [
    ["WINTER", 2025],
    ["SPRING", 2025],
  ] as [Season, number][]) {
    await db.edition.upsert({
      where: { season_year: { season, year } },
      update: {},
      create: {
        season,
        year,
        slug: editionSlug(season, year),
        label: editionLabel(season, year),
        sortOrder: editionSortKey(season, year),
      },
    });
  }

  // Never print a password someone chose; only remind them of the default.
  const pw = password === "change-me-please" ? "change-me-please (the default; change it!)" : "the ADMIN_PASSWORD you set";
  console.log(`Seeded. Admin login: ${email} / ${pw}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
