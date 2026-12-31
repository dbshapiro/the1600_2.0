import { PublicHomepage } from "@/components/homepage/PublicHomepage";

// Re-render at most every 5 minutes; admin actions (publish, appearance, article
// edits) also call revalidateSite() so changes show up immediately.
export const revalidate = 300;

export default function HomePage() {
  return <PublicHomepage />;
}
