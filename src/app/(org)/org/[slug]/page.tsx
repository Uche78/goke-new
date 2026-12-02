import type { Metadata } from "next";
import Link from "next/link";
import { format } from "date-fns";
import { Coins, UserCheck, Users, type LucideIcon } from "lucide-react";
import { createAdminClient } from "@/lib/supabase/admin";
import { canManageMembers, requireOrgAccess } from "@/lib/org/access";
import { getOrgCredits } from "@/lib/org/credits";
import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { ButtonLink } from "@/components/ui/button-link";

export const metadata: Metadata = { title: "Overview" };

export default async function OrgOverviewPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const access = await requireOrgAccess(slug);
  const { org } = access;
  const admin = createAdminClient();
  const isManager = canManageMembers(access);

  const [{ count: adminCount }, { count: orgActiveClients }, { count: myActiveClients }, credits] = await Promise.all([
    admin
      .from("organization_members")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", org.id)
      .eq("role", "admin"),
    admin
      .from("clients")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", org.id)
      .eq("status", "active"),
    admin
      .from("clients")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", org.id)
      .eq("assigned_admin_id", access.userId)
      .eq("status", "active"),
    getOrgCredits(org),
  ]);

  const creditsUsedPct =
    org.monthly_credit_allowance > 0
      ? Math.min(100, Math.round(((org.monthly_credit_allowance - credits.balance) / org.monthly_credit_allowance) * 100))
      : 0;

  return (
    <div className="max-w-5xl mx-auto space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">{org.name}</h1>
          <p className="text-muted-foreground mt-1">
            {isManager
              ? "An overview of your organization's admins, clients and credits."
              : "An overview of your clients and your organization's credits."}
          </p>
        </div>
        <ButtonLink href={`/org/${org.slug}/clients`} variant="outline" size="sm">
          {isManager ? "View all clients" : "View my clients"}
        </ButtonLink>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {access.role === "admin" && (
          <StatCard
            icon={UserCheck}
            label="Your active clients"
            value={myActiveClients ?? 0}
            limit={org.clients_per_admin_limit}
          />
        )}
        {isManager && (
          <>
            <StatCard icon={Users} label="Admin seats used" value={adminCount ?? 0} limit={org.admin_seat_limit} />
            <StatCard icon={UserCheck} label="Active clients across the org" value={orgActiveClients ?? 0} />
          </>
        )}
        <Card>
          <CardContent className="space-y-3 py-5">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Coins size={16} className="text-accent" />
              Credits remaining this month
            </div>
            <p className="text-2xl font-semibold">
              {credits.balance.toLocaleString()}
              <span className="text-base font-normal text-muted-foreground">
                {" "}
                / {org.monthly_credit_allowance.toLocaleString()}
              </span>
            </p>
            <Progress value={creditsUsedPct} />
            {credits.resetAt && (
              <p className="text-xs text-muted-foreground">
                Resets to {org.monthly_credit_allowance.toLocaleString()} on{" "}
                {format(new Date(credits.resetAt), "MMMM d, yyyy")}
              </p>
            )}
            {isManager && (
              <Link href={`/org/${org.slug}/usage`} className="inline-block text-sm text-accent hover:underline">
                See usage by admin and tool
              </Link>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function StatCard({ icon: Icon, label, value, limit }: { icon: LucideIcon; label: string; value: number; limit?: number }) {
  return (
    <Card>
      <CardContent className="space-y-3 py-5">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Icon size={16} className="text-accent" />
          {label}
        </div>
        <p className="text-2xl font-semibold">
          {value.toLocaleString()}
          {limit !== undefined && (
            <span className="text-base font-normal text-muted-foreground"> / {limit.toLocaleString()}</span>
          )}
        </p>
        {limit !== undefined && <Progress value={Math.min(100, Math.round((value / limit) * 100))} />}
      </CardContent>
    </Card>
  );
}
