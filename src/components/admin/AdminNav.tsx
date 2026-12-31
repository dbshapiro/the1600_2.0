"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

// Sidebar links. Each one is a folder under src/app/admin/(panel)/.
const LINKS = [
  { href: "/admin", label: "Dashboard" },
  { href: "/admin/articles", label: "Articles" },
  { href: "/admin/import", label: "Import" },
  { href: "/admin/media/pdf-images", label: "PDF images" },
  { href: "/admin/homepage", label: "Homepage" },
  { href: "/admin/categories", label: "Categories" },
  { href: "/admin/editions", label: "Editions" },
  { href: "/admin/writers", label: "Writers" },
  { href: "/admin/fields", label: "Article fields" },
  { href: "/admin/appearance", label: "Appearance" },
  { href: "/admin/settings/ai", label: "AI settings" },
  { href: "/admin/export", label: "Export & backup" },
];

export function AdminNav() {
  const path = usePathname();
  return (
    <nav className="p-2 flex md:flex-col gap-1 overflow-x-auto text-sm">
      {LINKS.map((l) => {
        const active = l.href === "/admin" ? path === "/admin" : path.startsWith(l.href);
        return (
          <Link
            key={l.href}
            href={l.href}
            className={`whitespace-nowrap rounded px-3 py-2 ${active ? "bg-neutral-900 text-white" : "hover:bg-neutral-100"}`}
          >
            {l.label}
          </Link>
        );
      })}
    </nav>
  );
}
