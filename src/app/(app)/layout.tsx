import { AppSidebar } from "@/components/layout/app-sidebar";
import { AppNavbar } from "@/components/layout/app-navbar";
import { PendingAnalysisHandler } from "@/components/app/pending-analysis-handler";
import { getSessionUser, getUserMemberships, isPlatformAdmin } from "@/lib/org/access";
import type { WorkspaceLink } from "@/components/layout/workspace-links";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  const workspaceLinks: WorkspaceLink[] = [];
  if (user) {
    const [memberships, platform] = await Promise.all([getUserMemberships(user.id), isPlatformAdmin(user.id)]);
    for (const { org } of memberships) workspaceLinks.push({ href: `/org/${org.slug}`, label: org.name, kind: "org" });
    if (platform) workspaceLinks.push({ href: "/platform", label: "Platform console", kind: "platform" });
  }

  return (
    <div className="flex min-h-screen">
      <PendingAnalysisHandler />
      <AppSidebar workspaceLinks={workspaceLinks} />
      <div className="flex flex-col flex-1 min-w-0">
        <AppNavbar workspaceLinks={workspaceLinks} />
        <main className="flex-1 p-6">{children}</main>
      </div>
    </div>
  );
}
