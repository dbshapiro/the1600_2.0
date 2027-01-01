"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";

export type NavItem = {
  id: string;
  name: string;
  slug: string;
  children: { id: string; name: string; slug: string }[];
};

/**
 * Section navigation. Desktop (>=768px): horizontal bar; dropdowns open on
 * hover and on keyboard focus purely via CSS (group-hover / group-focus-within, named "section" because the site editor has a "group" of its own around it),
 * and the chevron button toggles them for touch screens. Mobile: a hamburger
 * reveals a vertical list with expandable children.
 */
export function SectionNav({ items, align = "center" }: { items: NavItem[]; align?: "left" | "center" | "right" }) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const navRef = useRef<HTMLElement>(null);
  const baseId = useId();

  // Close menus after navigating.
  useEffect(() => {
    setMobileOpen(false);
    setOpenId(null);
  }, [pathname]);

  // Close a tapped-open dropdown on outside click or Escape.
  useEffect(() => {
    const onPointer = (e: PointerEvent) => {
      if (navRef.current && !navRef.current.contains(e.target as Node)) setOpenId(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpenId(null);
        setMobileOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  const isActive = (slug: string) => pathname === `/category/${slug}`;
  const linkCls = "font-ui text-[0.8rem] font-semibold tracking-[0.1em] uppercase text-primary hover:text-accent";

  return (
    <nav ref={navRef} aria-label="Sections" className="border-y border-rule bg-(--menu-bg)">
      {/* Mobile toggle */}
      <div className="flex items-center justify-between px-4 md:hidden">
        <button
          type="button"
          aria-expanded={mobileOpen}
          aria-controls={`${baseId}-mobile`}
          onClick={() => setMobileOpen((o) => !o)}
          className="flex items-center gap-2 py-3 font-ui text-xs font-semibold tracking-[0.12em] text-primary uppercase"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="2">
            {mobileOpen ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M3 6h18M3 12h18M3 18h18" />}
          </svg>
          {mobileOpen ? "Close" : "Sections"}
        </button>
      </div>

      {/* Mobile menu */}
      <ul id={`${baseId}-mobile`} hidden={!mobileOpen} className="border-t border-rule px-4 pb-2 md:hidden">
        {items.map((item) => {
          const subId = `${baseId}-m-${item.id}`;
          const expanded = openId === item.id;
          return (
            <li key={item.id} className="border-b border-rule last:border-b-0">
              <div className="flex items-center justify-between">
                <Link
                  href={`/category/${item.slug}`}
                  aria-current={isActive(item.slug) ? "page" : undefined}
                  data-own
                  className={`${linkCls} block flex-1 py-3`}
                >
                  {item.name}
                </Link>
                {item.children.length > 0 && (
                  <button
                    type="button"
                    aria-expanded={expanded}
                    aria-controls={subId}
                    aria-label={`${expanded ? "Hide" : "Show"} ${item.name} subsections`}
                    onClick={() => setOpenId(expanded ? null : item.id)}
                    className="p-3 text-primary"
                  >
                    <Chevron open={expanded} />
                  </button>
                )}
              </div>
              {item.children.length > 0 && (
                <ul id={subId} hidden={!expanded} className="pb-2 pl-4">
                  {item.children.map((c) => (
                    <li key={c.id}>
                      <Link href={`/category/${c.slug}`} className="block py-2 font-ui text-sm text-ink hover:text-accent">
                        {c.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>

      {/* Desktop bar */}
      <ul
        className={`mx-auto hidden max-w-6xl flex-wrap items-center gap-x-1 px-4 md:flex ${{ left: "justify-start", center: "justify-center", right: "justify-end" }[align]}`}
      >
        {items.map((item) => {
          const hasChildren = item.children.length > 0;
          const subId = `${baseId}-d-${item.id}`;
          const expanded = openId === item.id;
          return (
            <li key={item.id} className="group/section relative flex items-center">
              <Link
                href={`/category/${item.slug}`}
                aria-current={isActive(item.slug) ? "page" : undefined}
                data-own
                className={`${linkCls} block py-3 ${hasChildren ? "pr-0.5 pl-3" : "px-3"} aria-[current=page]:text-accent`}
              >
                {item.name}
              </Link>
              {hasChildren && (
                <>
                  <button
                    type="button"
                    aria-expanded={expanded}
                    aria-controls={subId}
                    aria-label={`${item.name} subsections`}
                    onClick={() => setOpenId(expanded ? null : item.id)}
                    className="py-3 pr-2 pl-1 text-muted hover:text-accent"
                  >
                    <Chevron open={expanded} />
                  </button>
                  <ul
                    id={subId}
                    className={`absolute top-full left-1/2 z-30 min-w-48 -translate-x-1/2 border border-rule bg-site py-2 text-left shadow-sm group-focus-within/section:block group-hover/section:block ${expanded ? "block" : "hidden"}`}
                  >
                    {item.children.map((c) => (
                      <li key={c.id}>
                        <Link
                          href={`/category/${c.slug}`}
                          className="block px-4 py-2 font-ui text-sm whitespace-nowrap text-ink hover:bg-rule/30 hover:text-accent focus:bg-rule/30 focus:text-accent"
                        >
                          {c.name}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      aria-hidden
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      className={`transition-transform ${open ? "rotate-180" : ""}`}
    >
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}
