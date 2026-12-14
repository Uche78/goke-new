import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { format, formatDistanceToNow } from "date-fns";
import { createAdminClient } from "@/lib/supabase/admin";
import { canManageMembers, isOrgWritable, requireOrgAccess } from "@/lib/org/access";
import { clientDisplayName, getAdminsWithLoad } from "@/lib/org/clients";
import { DEFAULT_INTAKE_TTL_DAYS, INTAKE_TTL_OPTIONS, intakeLinkStatus, type IntakeLinkRow } from "@/lib/org/intake";
import { getUserNames } from "@/lib/org/usage";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { CreateIntakeLink, RevokeIntakeButton } from "@/components/org/intake-links-panel";

export const metadata: Metadata = { title: "Intake links" };

const STATUS_BADGE = {
  pending: { label: "Waiting", variant: "secondary" },
  used: { label: "Completed", variant: "default" },
  expired: { label: "Expired", variant: "outline" },
  revoked: { label: "Cancelled", variant: "outline" },
} as const;

export default async function IntakeLinksPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const access = await requireOrgAccess(slug);
  const isManager = canManageMembers(access);
  if (!isManager && access.role !== "admin") notFound();
  const { org } = access;
  const writable = isOrgWritable(access);

  const db = createAdminClient();
  let query = db
    .from("client_intake_links")
    .select("id, organization_id, admin_id, recipient_name, recipient_email, expires_at, used_at, revoked_at, client_id, created_at")
    .eq("organization_id", org.id)
    .order("created_at", { ascending: false })
    .limit(100);
  if (!isManager) query = query.eq("admin_id", access.userId);

  const [{ data }, admins] = await Promise.all([query, isManager ? getAdminsWithLoad(org.id) : Promise.resolve(null)]);
  const links = (data ?? []) as IntakeLinkRow[];

  const clientIds = links.map((l) => l.client_id).filter((id): id is string => !!id);
  const [{ data: clients }, adminNames] = await Promise.all([
    clientIds.length
      ? db.from("clients").select("id, first_name, last_name").in("id", clientIds)
      : Promise.resolve({ data: [] as { id: string; first_name: string; last_name: string | null }[] }),
    isManager ? getUserNames(links.map((l) => l.admin_id)) : Promise.resolve(new Map<string, string>()),
  ]);
  const clientName = new Map((clients ?? []).map((c) => [c.id, clientDisplayName(c)]));

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Intake links</h1>
        <p className="text-muted-foreground mt-1">
          Let new clients add their own details and resume through a private form carrying {org.name}&apos;s branding.
        </p>
      </div>

      {writable ? (
        isManager && admins?.length === 0 ? (
          <p className="text-sm text-muted-foreground">Invite an admin first. Clients from intake links go to an admin.</p>
        ) : (
          <CreateIntakeLink
            orgId={org.id}
            admins={admins}
            clientLimit={org.clients_per_admin_limit}
            defaultAdminId={access.role === "admin" ? access.userId : undefined}
            ttlOptions={INTAKE_TTL_OPTIONS}
            defaultTtl={DEFAULT_INTAKE_TTL_DAYS}
          />
        )
      ) : (
        <p className="text-sm text-muted-foreground">This organization is suspended, so new links can&apos;t be created.</p>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{isManager ? "All links" : "Your links"}</CardTitle>
        </CardHeader>
        <CardContent>
          {links.length === 0 ? (
            <p className="text-sm text-muted-foreground">No links yet.</p>
          ) : (
            <ul className="divide-y divide-border">
              {links.map((l) => {
                const status = intakeLinkStatus(l);
                const badge = STATUS_BADGE[status];
                return (
                  <li key={l.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                    <div className="min-w-0 space-y-0.5">
                      <p className="font-medium">
                        {l.recipient_name || l.recipient_email || "Unnamed link"}
                        {l.recipient_name && l.recipient_email && (
                          <span className="font-normal text-muted-foreground"> · {l.recipient_email}</span>
                        )}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Created {formatDistanceToNow(new Date(l.created_at), { addSuffix: true })}
                        {isManager && <> · for {adminNames.get(l.admin_id) ?? "a former admin"}</>}
                        {status === "pending" && <> · expires {format(new Date(l.expires_at), "MMM d")}</>}
                        {status === "used" && l.used_at && <> · completed {format(new Date(l.used_at), "MMM d")}</>}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {status === "used" && l.client_id && clientName.has(l.client_id) && (
                        <Link href={`/org/${slug}/clients/${l.client_id}`} className="text-accent hover:underline">
                          {clientName.get(l.client_id)}
                        </Link>
                      )}
                      <Badge variant={badge.variant}>{badge.label}</Badge>
                      {status === "pending" && writable && <RevokeIntakeButton linkId={l.id} />}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
