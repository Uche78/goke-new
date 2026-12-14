import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { createAdminClient } from "@/lib/supabase/admin";
import { requirePlatformAdmin } from "@/lib/org/access";
import { getOrgMembersData } from "@/lib/org/members";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button-link";
import { OrgSettingsForm } from "@/components/platform/org-settings-form";
import { OrgLogoUploader } from "@/components/platform/org-logo-uploader";
import { OrgCreditsPanel } from "@/components/platform/org-credits-panel";
import { MembersPanel } from "@/components/org/members-panel";
import type { Organization, OrgCreditLedgerEntry } from "@/types/database";

export const metadata: Metadata = { title: "Organization" };

export default async function PlatformOrgPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePlatformAdmin();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const admin = createAdminClient();
  const [{ data: org }, { data: ledger }, members] = await Promise.all([
    admin.from("organizations").select("*").eq("id", id).maybeSingle(),
    admin
      .from("org_credit_ledger")
      .select("*")
      .eq("organization_id", id)
      .order("created_at", { ascending: false })
      .limit(10),
    getOrgMembersData(id),
  ]);
  if (!org) notFound();
  const o = org as Organization;

  return (
    <div className="space-y-6">
      <Link href="/platform" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft size={14} />
        Organizations
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold">{o.name}</h1>
            {o.status === "suspended" && <Badge variant="destructive">Suspended</Badge>}
          </div>
          <p className="text-muted-foreground mt-1">/org/{o.slug}</p>
        </div>
        <ButtonLink href={`/org/${o.slug}`} variant="outline" size="sm">
          <ExternalLink size={14} className="mr-1.5" />
          Open workspace
        </ButtonLink>
      </div>

      <div className="grid gap-6 lg:grid-cols-[3fr_2fr]">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Settings</CardTitle>
          </CardHeader>
          <CardContent>
            <OrgSettingsForm org={o} />
          </CardContent>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Logo</CardTitle>
            </CardHeader>
            <CardContent>
              <OrgLogoUploader orgId={o.id} orgName={o.name} logoUrl={o.logo_url} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Credits</CardTitle>
            </CardHeader>
            <CardContent>
              <OrgCreditsPanel
                orgId={o.id}
                balance={o.credit_balance}
                allowance={o.monthly_credit_allowance}
                resetAt={o.credits_reset_at}
                ledger={(ledger ?? []) as OrgCreditLedgerEntry[]}
              />
            </CardContent>
          </Card>
        </div>
      </div>

      <div>
        <h2 className="text-lg font-semibold mb-4">Owners and admins</h2>
        <MembersPanel
          orgId={o.id}
          members={members.members}
          invites={members.invites}
          seatLimit={o.admin_seat_limit}
          adminCount={members.adminCount}
          pendingAdminInvites={members.pendingAdminInvites}
          currentUserId={user.id}
          isPlatformAdmin
          canGrantFullAccess
          writable
        />
      </div>
    </div>
  );
}
