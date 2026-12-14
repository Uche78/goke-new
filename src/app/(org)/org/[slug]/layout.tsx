import type { Metadata } from "next";
import { CircleAlert } from "lucide-react";
import { createAdminClient } from "@/lib/supabase/admin";
import { canManageMembers, requireOrgAccess } from "@/lib/org/access";
import { orgThemeStyle } from "@/lib/org/branding";
import { OrgSidebar } from "@/components/org/org-sidebar";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const { data } = await createAdminClient()
    .from("organizations")
    .select("name, logo_url")
    .eq("slug", slug)
    .maybeSingle();
  return {
    title: { template: `%s · ${data?.name ?? "Organization"}`, default: data?.name ?? "Organization" },
    robots: { index: false, follow: false },
    // The org's logo as the tab icon; Goke's default icon otherwise
    ...(data?.logo_url ? { icons: { icon: data.logo_url } } : {}),
  };
}

export default async function OrgLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const access = await requireOrgAccess(slug);
  const { org } = access;

  const { data: profile } = await createAdminClient()
    .from("profiles")
    .select("onboarding_completed")
    .eq("id", access.userId)
    .maybeSingle();

  const roleLabel =
    access.role === "owner" ? "Organization owner" : access.role === "admin" ? (access.fullAccess ? "Admin · Full access" : "Admin") : "Goke platform admin";

  return (
    <div className="flex flex-col md:flex-row min-h-screen" style={orgThemeStyle(org.brand_color)}>
      <OrgSidebar
        slug={org.slug}
        orgName={org.name}
        logoUrl={org.logo_url}
        roleLabel={roleLabel}
        canManageMembers={canManageMembers(access)}
        showPersonalLink={!!profile?.onboarding_completed}
        showPlatformLink={access.isPlatformAdmin}
      />
      <div className="flex flex-col flex-1 min-w-0">
        {org.status === "suspended" && (
          <div className="flex items-center gap-2 border-b border-destructive/20 bg-destructive/10 px-6 py-2 text-sm text-destructive">
            <CircleAlert size={16} />
            This organization is suspended.
            {access.isPlatformAdmin ? " Members can view but not make changes." : " Contact Goke to reactivate it."}
          </div>
        )}
        <main className="flex-1 p-6">{children}</main>
      </div>
    </div>
  );
}
