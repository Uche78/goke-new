"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";
import { NAV_LINKS } from "@/components/layout/nav-links";

/** The homepage's menu, plus Home, without the sign-in and sign-up buttons. */
const LINKS = [{ href: "/", label: "Home" }, ...NAV_LINKS];

export function AuthNav() {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  return (
    <>
      {/* Desktop: plain links, centred in the header */}
      <nav aria-label="Main" className="absolute left-1/2 hidden -translate-x-1/2 items-center gap-6 md:flex">
        {LINKS.map((l) => (
          <Link
            key={l.href}
            href={l.href}
            aria-current={pathname === l.href ? "page" : undefined}
            className="text-sm font-medium tracking-wide text-muted-foreground transition-colors hover:text-foreground"
          >
            {l.label}
          </Link>
        ))}
      </nav>

      {/* Mobile: menu button */}
      <div className="relative md:hidden">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-label={open ? "Close menu" : "Open menu"}
          aria-expanded={open}
          className="rounded-full p-2 text-foreground hover:bg-muted"
        >
          {open ? <X size={20} /> : <Menu size={20} />}
        </button>
        {open && (
          <nav
            aria-label="Main"
            className="absolute right-0 top-full z-20 mt-2 w-52 rounded-2xl border border-border bg-background p-2 shadow-lg"
          >
            {LINKS.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                onClick={() => setOpen(false)}
                className="block rounded-xl px-3 py-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                {l.label}
              </Link>
            ))}
          </nav>
        )}
      </div>
    </>
  );
}
