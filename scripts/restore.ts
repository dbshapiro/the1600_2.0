// The same thing as Admin → Import → Backup, for when a terminal is easier
// (very large backups, or setting up a server).
// Load a backup made in Admin → Export & backup into this site's database.
//   npm run restore -- "path/to/backup.zip"
//   npm run restore -- "path/to/backup.zip" --check    (look, but change nothing)
// Also accepts an unzipped folder, or one article saved as .json.
import "dotenv/config";
import path from "path";
import { createInterface } from "readline/promises";
import { db } from "../src/lib/db";
import { describeCounts as describe } from "../src/lib/export/counts";
import { closeArchive, openArchive, restoreArchive, type Archive } from "../src/lib/export/restore";
import { storeRestoredFile as store } from "../src/lib/export/store";

async function main() {
  const args = process.argv.slice(2);
  const check = args.includes("--check");
  const input = args.find((a) => !a.startsWith("--"));
  if (!input) {
    console.log('Which backup? For example:\n\n  npm run restore -- "path/to/backup.zip"\n\nAdd --check to see what it would do without changing anything.');
    process.exitCode = 1;
    return;
  }

  console.log("Reading the backup…");
  const archive = await openArchive(path.resolve(input));
  try {
    await load(archive, check, args.includes("--yes"));
  } finally {
    await closeArchive(archive);
  }
}

async function load(archive: Archive, check: boolean, yes: boolean) {
  console.log(`Found: ${archive.label}, exported ${new Date(archive.exportedAt).toLocaleDateString()}`);
  if (archive.damaged.length) {
    console.log(`\nWARNING: ${archive.damaged.length} file(s) in this backup are damaged or were changed after it was made:`);
    for (const f of archive.damaged.slice(0, 10)) console.log(`  ${f}`);
    console.log("If you have another copy of the backup, use that one.");
  }

  const plan = await restoreArchive(archive, db, store, { dryRun: true });
  console.log(`\nThis will add:      ${describe(plan.added)}`);
  console.log(`Already on the site: ${describe(plan.alreadyThere)} (${plan.fresh ? "will be updated to match the backup, because this site is new" : "these won't be changed"})`);
  console.log(`Into the database:  ${databaseName()}`);
  if (check) return console.log("\nThis was only a check. Nothing was changed.");

  if (!yes) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const answer = await rl.question("\nGo ahead? Type yes and press Enter: ");
    rl.close();
    if (!/^y(es)?$/i.test(answer.trim())) return console.log("Stopped. Nothing was changed.");
  }
  const done = await restoreArchive(archive, db, store);
  console.log(`\nDone. Added: ${describe(done.added)}`);
  for (const n of done.notes) console.log(`- ${n}`);
  console.log("If the site is running, restart it so every page shows the restored content.");
}

/** Host and database name only: the full address contains a password. */
function databaseName() {
  try {
    const u = new URL(process.env.DATABASE_URL ?? "");
    return u.host + u.pathname;
  } catch {
    return "(DATABASE_URL is not set)";
  }
}

main()
  .catch((e) => {
    console.error(`\nCouldn't restore: ${e instanceof Error ? e.message : e}`);
    console.error("The database was not changed.");
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
