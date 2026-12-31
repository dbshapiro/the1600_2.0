import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";

/**
 * Run a merge as one all-or-nothing transaction. "Serializable" makes Postgres
 * refuse it if someone else changed the same rows meanwhile (say, two people
 * merging the same writers in opposite directions), instead of mixing the two.
 *
 * Inside `work`, use only `tx`: the local database has a single connection, so
 * calling `db` there would wait for itself forever.
 */
export async function runMerge<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  try {
    return await db.$transaction(work, { isolationLevel: "Serializable", timeout: 30_000 });
  } catch (e) {
    // P2034 = conflict with another change; P2025 = a row vanished; P2003 = something it points to vanished.
    if (e instanceof Prisma.PrismaClientKnownRequestError && ["P2034", "P2025", "P2003"].includes(e.code)) {
      throw new Error("Nothing was merged, because someone else was changing these at the same moment. Try again.");
    }
    throw e;
  }
}
