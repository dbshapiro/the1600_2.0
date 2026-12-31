"use server";
import { revalidatePath } from "next/cache";
import { attempt, type ActionResult } from "@/lib/articles/result";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { clashWith, readCustom, withCustom, type CustomKeys } from "@/lib/shortcuts/keys";
import { SHORTCUTS } from "@/lib/shortcuts/list";

/** Replaces the signed-in person's changes. {} puts everything back to the starting keys. */
export async function saveShortcutsAction(input: CustomKeys): Promise<ActionResult> {
  const session = await requireAdmin();
  return attempt(async () => {
    const custom = readCustom(input);
    const keys = withCustom(custom);
    if (SHORTCUTS.some((s) => clashWith(s.id, keys[s.id], keys))) return { ok: false, message: "Two shortcuts can’t use the same keys." };
    // updateMany, because it reports 0 instead of failing if this login's account no longer exists.
    const { count } = await db.user.updateMany({ where: { id: session.userId }, data: { shortcuts: custom } });
    if (!count) return { ok: false, message: "Your account wasn’t found, so nothing was saved. Sign out, then sign in again." };
    revalidatePath("/admin", "layout"); // the shortcuts are loaded there, for every admin page
    return { ok: true };
  });
}
