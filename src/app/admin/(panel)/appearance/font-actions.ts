"use server";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { FontError } from "@/lib/fonts/download";
import { addFont, removeFont } from "@/lib/fonts/library";

export type FontResult = { ok: true; message: string } | { ok: false; error: string };

async function change(work: () => Promise<string>): Promise<FontResult> {
  try {
    const message = await work();
    revalidatePath("/admin/appearance"); // sends the open page its new list, keeping unsaved changes
    return { ok: true, message };
  } catch (e) {
    if (e instanceof FontError) return { ok: false, error: e.message };
    throw e;
  }
}

export async function addGoogleFont(family: string): Promise<FontResult> {
  await requireAdmin("SITE_EDIT");
  return change(async () => {
    const { added } = await addFont(String(family));
    return added ? `Added “${family}”. Choose it in a menu above, then click Save.` : `“${family}” is already in the menus above.`;
  });
}

export async function removeGoogleFont(family: string): Promise<FontResult> {
  await requireAdmin("SITE_EDIT");
  return change(async () => {
    await removeFont(String(family));
    return `Removed “${family}”.`;
  });
}
