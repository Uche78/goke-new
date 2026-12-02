"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { BarChart3, LayoutDashboard, Link2, Settings, LogOut, Menu, Shield, User, UserCog, Users, X, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { createClient } from "@/lib/supabase/client";

interface Props {
  slug: string;
  orgName: string;
  logoUrl: string | null;
  roleLabel: string;
  canManageMembers: boolean;
  showPersonalLink: boolean;
  showPlatformLink: boolean;
}

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  exact?: boolean;
}

export function OrgSidebar(props: Props) {
  const { slug, orgName, logoUrl, roleLabel, canManageMembers, showPersonalLink, showPlatformLink } = props;
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);

  const base = `/org/${slug}`;
  const items: NavItem[] = [
    { href: base, label: "Overview", icon: LayoutDashboard, exact: true },
    { href: `${base}/clients`, label: canManageMembers ? "All clients" : "My clients", icon: Users },
    { href: `${base}/intake`, label: "Intake links", icon: Link2 },
    ...(canManageMembers
      ? [
          { href: `${base}/admins`, label: "Admins", icon: UserCog },
          { href: `${base}/usage`, label: "Usage", icon: BarChart3 },
          { href: `${base}/settings`, label: "Settings", icon: Settings },
        ]
      : []),
  ];
  const footerLinks: NavItem[] = [
    ...(showPersonalLink ? [{ href: "/dashboard", label: "My Goke account", icon: User }] : []),
    ...(showPlatformLink ? [{ href: "/platform", label: "Platform console", icon: Shield }] : []),
  ];

  const signOut = async () => {
    await createClient().auth.signOut();
    router.push("/login");
  };

  const isActive = (item: NavItem) =>
    item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`);

  const brand = (
    <Link href={base} className="flex items-center gap-3 min-w-0" onClick={() => setOpen(false)}>
      {logoUrl ? (
        <Image src={logoUrl} alt={orgName} width={160} height={40} className="h-9 w-auto max-w-[160px] object-contain" />
      ) : (
        <span className="text-lg font-bold text-primary truncate">{orgName}</span>
      )}
    </Link>
  );

  const nav = (
    <>
      <nav className="flex-1 p-4 space-y-1">
        {items.map((item) => (
          <NavLink key={item.href} item={item} active={isActive(item)} onClick={() => setOpen(false)} />
        ))}
      </nav>
      <div className="p-4 border-t border-sidebar-border space-y-1">
        {footerLinks.map((item) => (
          <NavLink key={item.href} item={item} active={false} onClick={() => setOpen(false)} />
        ))}
        <button
          onClick={signOut}
          className="flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium text-sidebar-foreground hover:bg-destructive/10 hover:text-destructive transition-colors w-full"
        >
          <LogOut size={18} />
          Sign Out
        </button>
        <p className="px-3 pt-3 text-xs text-muted-foreground">Powered by Goke</p>
      </div>
    </>
  );

  return (
    <>
      {/* Desktop */}
      <aside className="hidden md:flex flex-col w-64 min-h-screen border-r border-border bg-sidebar">
        <div className="p-6 border-b border-sidebar-border space-y-1">
          {brand}
          {logoUrl && <p className="text-sm font-medium truncate">{orgName}</p>}
          <p className="text-xs text-muted-foreground">{roleLabel}</p>
        </div>
        {nav}
      </aside>

      {/* Mobile */}
      <header className="md:hidden sticky top-0 z-50 border-b border-border bg-background/95 backdrop-blur">
        <div className="flex h-14 items-center justify-between px-4">
          {brand}
          <button onClick={() => setOpen(!open)} aria-label="Toggle menu">
            {open ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
        {open && <div className="border-t border-border bg-background flex flex-col">{nav}</div>}
      </header>
    </>
  );
}

function NavLink({ item, active, onClick }: { item: NavItem; active: boolean; onClick: () => void }) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      onClick={onClick}
      className={cn(
        "flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors",
        active
          ? "bg-[#FBF8F1] text-sidebar-accent-foreground"
          : "text-sidebar-foreground hover:bg-sidebar-accent/50 hover:text-sidebar-accent-foreground"
      )}
    >
      <Icon size={18} />
      {item.label}
    </Link>
  );
}
