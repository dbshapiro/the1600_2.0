import { z } from "zod";

/** Return shape of every admin server action in the content screens. */
export type ActionResult<T = undefined> = { ok: true; message?: string; data?: T } | { ok: false; message: string };

/** Turn a zod failure into a single readable message. */
export function zodMessage(err: z.ZodError) {
  const first = err.issues[0];
  if (!first) return "Invalid input";
  const where = first.path.length ? `${first.path.join(".")}: ` : "";
  return `${where}${first.message}`;
}

/**
 * Run a mutation and turn thrown errors into { ok:false, message } so the UI
 * can show them. Note: Next.js redirect() works by throwing a special error,
 * so callers must call requireAdmin() *before* this wrapper, not inside it.
 */
export async function attempt<T>(fn: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  try {
    return await fn();
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    // Prisma unique-constraint violation
    if (/Unique constraint/i.test(msg)) return { ok: false, message: "That slug or name is already in use." };
    console.error(e);
    return { ok: false, message: msg.split("\n").filter(Boolean).pop() ?? "Something went wrong" };
  }
}
