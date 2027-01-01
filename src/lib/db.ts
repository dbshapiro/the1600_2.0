import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

// Prisma 7 talks to Postgres through a "driver adapter" (here: node-postgres).
// In development Next.js reloads modules on every edit, which would open a new
// connection pool each time; caching the client on globalThis prevents that.
// After an update changes the tables (`prisma generate`), a running site swaps in
// the new client by itself. `shape` reads the tables a client was really built
// with: a label kept beside it can be wrong if a page loads mid-`generate`.
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };
const shape = (client: PrismaClient) => JSON.stringify((client as unknown as { _runtimeDataModel?: unknown })._runtimeDataModel);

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
const fresh = createClient(); // doesn't connect until it's first used
export const db = old && shape(old) === shape(fresh) ? old : fresh;
// Don't $disconnect() the old client: pages still waiting on it would hang forever.
// Its connection closes by itself once it's been unused for a few seconds.

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = db;
