/**
 * Publication dates. `Article.publishedAt` holds a calendar day plus a time
 * that only breaks ties in the order. The day is always read in UTC, by the
 * site, the exports and scripts/rebuild_website.py, so nobody sees a
 * different day because of where they (or the server) are.
 */
export const SCHOOL_TIME_ZONE = "America/Los_Angeles";

/** The day a publication date falls on, as "2026-12-30"; null if there's no date. */
export function dayOf(date: Date | null | undefined): string | null {
  return date ? date.toISOString().slice(0, 10) : null;
}

/**
 * The date for something published right now: the school's clock, written down
 * as if it were UTC. Plain `new Date()` would already be tomorrow in UTC when
 * someone publishes in the evening in California.
 */
export function schoolNow(now = new Date()): Date {
  const clock = now.toLocaleString("sv-SE", { timeZone: SCHOOL_TIME_ZONE }); // Swedish dates look like 2026-12-30 18:00:00
  const date = new Date(clock.replace(" ", "T") + "Z");
  date.setUTCMilliseconds(now.getUTCMilliseconds());
  return date;
}

/** Is this "YYYY-MM-DD" a real day (not February 31), from 1900 to the end of next year? */
export function isPublicationDay(day: string): boolean {
  const date = new Date(`${day}T00:00:00Z`);
  // JavaScript turns February 31 into March 3, so check that the day comes back unchanged.
  if (Number.isNaN(date.getTime()) || dayOf(date) !== day) return false;
  const year = date.getUTCFullYear();
  return year >= 1900 && year <= new Date().getUTCFullYear() + 1;
}
