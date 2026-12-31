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
    await db.user.update({ where: { id: session.userId }, data: { shortcuts: custom } });
    revalidatePath("/admin", "layout"); // the shortcuts are loaded there, for every admin page
    return { ok: true };
  });
}
