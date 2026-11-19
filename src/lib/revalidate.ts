import "server-only";
import { revalidatePath } from "next/cache";

/**
 * Public pages are cached. After any admin change that could show up on the
 * public site, call this so the next visitor sees fresh content.
 * Revalidating the root layout covers every public route (nav, theme, pages).
 */
export function revalidateSite() {
  revalidatePath("/", "layout");
}
