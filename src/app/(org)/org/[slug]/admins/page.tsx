import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { canGrantFullAccess, canManageMembers, isOrgWritable, requireOrgAccess } from "@/lib/org/access";
import { getOrgMembersData } from "@/lib/org/members";
import { MembersPanel } from "@/components/org/members-panel";

export const metadata: Metadata = { title: "Admins" };

export default async function OrgAdminsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const access = await requireOrgAccess(slug);
  if (!canManageMembers(access)) notFound();

  const data = await getOrgMembersData(access.org.id);

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Admins</h1>
        <p className="text-muted-foreground mt-1">
          Invite the people who will work with your clients. Each admin can manage up to{" "}
          {access.org.clients_per_admin_limit} active clients.
        </p>
      </div>
      <MembersPanel
        orgId={access.org.id}
        members={data.members}
        invites={data.invites}
        seatLimit={access.org.admin_seat_limit}
        adminCount={data.adminCount}
        pendingAdminInvites={data.pendingAdminInvites}
        currentUserId={access.userId}
        isPlatformAdmin={access.isPlatformAdmin}
        canGrantFullAccess={canGrantFullAccess(access)}
        writable={isOrgWritable(access)}
      />
    </div>
  );
}
