// Makes someone a quettaadmin (the site's owner), for when nobody who is one can sign in any more.
// Run on the server: npm run quettaadmin -- name@your-school.org
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";

const email = (process.argv[2] ?? "").trim().toLowerCase();
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });

async function main() {
  if (!/^\S+@\S+\.\S+$/.test(email)) throw new Error("Say who: npm run quettaadmin -- name@your-school.org");
  // An invitation too, so they can get in with Google. Clearing googleSub means whoever has the address now.
  const data = { role: "QUETTAADMIN", access: "INVITE", googleSub: null } as const;
  await db.user.upsert({ where: { email }, update: data, create: { ...data, email, name: email } });
  console.log(`${email} is now a quettaadmin.`);
}

main()
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
