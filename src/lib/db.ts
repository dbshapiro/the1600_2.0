import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { Prisma, PrismaClient } from "@/generated/prisma/client";
import * as enums from "@/generated/prisma/enums";

// Prisma 7 talks to Postgres through a "driver adapter" (here: node-postgres).
// In development Next.js reloads modules on every edit, which would open a new
// connection pool each time; caching the client on globalThis prevents that.
// `shape` lists the tables' fields and choices, so that after an update changes
// them (`prisma generate`), a running site swaps in the new client by itself.
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient; prismaShape?: string };
const shape = JSON.stringify([Object.entries(Prisma).filter(([name]) => name.endsWith("ScalarFieldEnum")), enums]);

function createClient() {
  const url = process.env.DATABASE_URL ?? "";
  // The local `prisma dev` server can't handle several connections sending
  // queries at once (queries fail or come back empty). Locally, use a single
  // connection; real Postgres (Neon etc.) gets a normal pool.
  const isLocal = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
  const adapter = new PrismaPg({ connectionString: url, ...(isLocal ? { max: 1 } : {}) });
  return new PrismaClient({ adapter });
}

const old = globalForPrisma.prisma;
const reuse = old && globalForPrisma.prismaShape === shape;
export const db = reuse ? old : createClient();
// Don't $disconnect() the old client: pages still waiting on it would hang forever.
// Its connection closes by itself once it's been unused for a few seconds.

if (process.env.NODE_ENV !== "production") Object.assign(globalForPrisma, { prisma: db, prismaShape: shape });
