"use client";
import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import type { Role } from "@/generated/prisma/enums";
import { atLeast } from "@/lib/roles";

// Sidebar links. Each one is a folder under src/app/admin/(panel)/. Editors see those without a `needs`.
// This only hides links; the pages check for themselves who may open them.
const LINKS: { href: string; label: string; needs?: Role }[] = [
  { href: "/admin", label: "Dashboard" },
  { href: "/admin/articles", label: "Articles" },
  { href: "/admin/import", label: "Import" },
  { href: "/admin/media/pdf-images", label: "PDF images" },
  { href: "/admin/homepage", label: "Homepage" },
  { href: "/admin/categories", label: "Categories" },
  { href: "/admin/editions", label: "Editions" },
  { href: "/admin/writers", label: "Writers" },
  { href: "/admin/fields", label: "Article fields", needs: "SITE_EDIT" },
  { href: "/admin/appearance", label: "Appearance", needs: "SITE_EDIT" },
  { href: "/admin/settings/people", label: "People", needs: "EDIT_SHARE" },
  { href: "/admin/settings/ai", label: "AI settings", needs: "EDIT_SHARE" },
  { href: "/admin/settings/shortcuts", label: "Keyboard shortcuts" },
  { href: "/admin/export", label: "Export & backup" },
];

/** Marks the clicked link straight away, so a click never looks ignored while its page loads. */
function Pending() {
  const { pending } = useLinkStatus();
  if (!pending) return null;
  return <span role="status" aria-label="Loading" className="absolute inset-0 animate-pulse rounded bg-neutral-900/15 ring-1 ring-neutral-400" />;
}

const DRAFTS = [{ href: "/admin/drafts", label: "Drafts" }];

export function AdminNav({ role }: { role: Role }) {
  const path = usePathname();
  const links = role === "VIEW_DRAFTS" ? DRAFTS : LINKS.filter((l) => atLeast(role, l.needs ?? "EDIT"));
  return (
    <nav className="p-2 flex md:flex-col gap-1 overflow-x-auto text-sm">
      {links.map((l) => {
        const active = l.href === "/admin" ? path === "/admin" : path.startsWith(l.href);
        return (
          <Link
            key={l.href}
            href={l.href}
            className={`relative whitespace-nowrap rounded px-3 py-2 ${active ? "bg-neutral-900 text-white" : "hover:bg-neutral-100"}`}
          >
            {l.href === "/admin/homepage" && atLeast(role, "SITE_EDIT") ? "Site editor" : l.label}
            <Pending />
          </Link>
        );
      })}
    </nav>
  );
}
