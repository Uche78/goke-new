import Link from "next/link";
import { Building2, Shield } from "lucide-react";

export interface WorkspaceLink {
  href: string;
  label: string;
  kind: "org" | "platform";
}

/** Links from the personal app to org workspaces and the platform console. */
export function WorkspaceLinks({ links, onNavigate }: { links: WorkspaceLink[]; onNavigate?: () => void }) {
  if (!links.length) return null;
  return (
    <div className="space-y-1">
      {links.map((link) => {
        const Icon = link.kind === "org" ? Building2 : Shield;
        return (
          <Link
            key={link.href}
            href={link.href}
            onClick={onNavigate}
            className="flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium text-sidebar-foreground hover:bg-sidebar-accent/50 hover:text-sidebar-accent-foreground transition-colors"
          >
            <Icon size={18} />
            <span className="truncate">{link.label}</span>
          </Link>
        );
      })}
    </div>
  );
}
