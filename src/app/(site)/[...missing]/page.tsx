import { notFound } from "next/navigation";

/** Any address nothing else answers. Without this, visitors get Next.js's own plain 404 instead of (site)/not-found.tsx. */
export default function Missing() {
  notFound();
}
