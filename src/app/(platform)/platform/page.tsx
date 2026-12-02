import type { Metadata } from "next";
import Link from "next/link";
import { Building2, ChevronRight, Plus } from "lucide-react";
import { createAdminClient } from "@/lib/supabase/admin";
import { requirePlatformAdmin } from "@/lib/org/access";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button-link";
import type { Organization } from "@/types/database";

export const metadata: Metadata = { title: "Organizations" };

export default async function PlatformHomePage() {
  await requirePlatformAdmin();
  const admin = createAdminClient();

  const [{ data: orgs }, { data: members }, { data: clients }] = await Promise.all([
    admin.from("organizations").select("*").order("created_at", { ascending: false }),
    admin.from("organization_members").select("organization_id, role"),
    admin.from("clients").select("organization_id").eq("status", "active"),
  ]);

  const adminCounts = new Map<string, number>();
  const ownerCounts = new Map<string, number>();
  for (const m of members ?? []) {
    const map = m.role === "admin" ? adminCounts : ownerCounts;
    map.set(m.organization_id, (map.get(m.organization_id) ?? 0) + 1);
  }
  const clientCounts = new Map<string, number>();
  for (const c of clients ?? []) clientCounts.set(c.organization_id, (clientCounts.get(c.organization_id) ?? 0) + 1);

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Organizations</h1>
          <p className="text-muted-foreground mt-1">Create organizations, set their limits and credits, and invite their owners.</p>
        </div>
        <ButtonLink href="/platform/orgs/new" size="sm">
          <Plus size={14} className="mr-1.5" />
          New organization
        </ButtonLink>
      </div>

      {!orgs?.length ? (
        <div className="text-center py-16 space-y-4 border border-dashed border-border rounded-xl">
          <Building2 size={28} strokeWidth={1.5} className="mx-auto text-accent" />
          <p className="text-muted-foreground">No organizations yet.</p>
          <ButtonLink href="/platform/orgs/new">Create the first one</ButtonLink>
        </div>
      ) : (
        <div className="space-y-3">
          {(orgs as Organization[]).map((org) => (
            <Link key={org.id} href={`/platform/orgs/${org.id}`} className="block">
              <Card className="hover:shadow-md transition-shadow hover:border-accent/40">
                <CardContent className="flex items-center justify-between gap-4 py-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-medium">{org.name}</p>
                      {org.status === "suspended" && <Badge variant="destructive">Suspended</Badge>}
                      {!ownerCounts.get(org.id) && <Badge variant="outline">No owner yet</Badge>}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      /{org.slug} · {adminCounts.get(org.id) ?? 0}/{org.admin_seat_limit} admins ·{" "}
                      {clientCounts.get(org.id) ?? 0} active clients · {org.credit_balance.toLocaleString()}/
                      {org.monthly_credit_allowance.toLocaleString()} credits
                    </p>
                  </div>
                  <ChevronRight size={16} className="text-muted-foreground shrink-0" />
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
