import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { OrgRole } from "@/types/database";

export interface MemberRow {
  id: string;
  userId: string;
  name: string | null;
  email: string | null;
  role: OrgRole;
  /** An admin with owner-level access */
  fullAccess: boolean;
  joinedAt: string;
  activeClients: number;
}

export interface InviteRow {
  id: string;
  email: string;
  name: string | null;
  role: OrgRole;
  expiresAt: string;
  expired: boolean;
}

export interface OrgMembersData {
  members: MemberRow[];
  invites: InviteRow[];
  adminCount: number;
  pendingAdminInvites: number;
}

/** Members (with names/emails), open invites and seat usage. Callers must check permissions first. */
export async function getOrgMembersData(orgId: string): Promise<OrgMembersData> {
  const admin = createAdminClient();

  const [{ data: members }, { data: invites }, { data: clients }] = await Promise.all([
    admin
      .from("organization_members")
      .select("id, user_id, role, full_access, created_at")
      .eq("organization_id", orgId)
      .order("created_at", { ascending: true }),
    admin
      .from("organization_invites")
      .select("id, email, first_name, last_name, role, expires_at")
      .eq("organization_id", orgId)
      .is("accepted_at", null)
      .is("revoked_at", null)
      .order("created_at", { ascending: false }),
    admin
      .from("clients")
      .select("assigned_admin_id")
      .eq("organization_id", orgId)
      .eq("status", "active"),
  ]);

  const userIds = (members ?? []).map((m) => m.user_id);
  const [{ data: profiles }, authUsers] = await Promise.all([
    userIds.length
      ? admin.from("profiles").select("id, first_name, last_name").in("id", userIds)
      : Promise.resolve({ data: [] as { id: string; first_name: string | null; last_name: string | null }[] }),
    Promise.all(userIds.map((id) => admin.auth.admin.getUserById(id))),
  ]);

  const nameById = new Map(
    (profiles ?? []).map((p) => [p.id, [p.first_name, p.last_name].filter(Boolean).join(" ") || null])
  );
  const emailById = new Map(authUsers.map((r) => [r.data.user?.id, r.data.user?.email ?? null]));
  const clientCounts = new Map<string, number>();
  for (const c of clients ?? []) {
    clientCounts.set(c.assigned_admin_id, (clientCounts.get(c.assigned_admin_id) ?? 0) + 1);
  }

  const now = Date.now();
  const inviteRows: InviteRow[] = (invites ?? []).map((i) => ({
    id: i.id,
    email: i.email,
    name: [i.first_name, i.last_name].filter(Boolean).join(" ") || null,
    role: i.role as OrgRole,
    expiresAt: i.expires_at,
    expired: new Date(i.expires_at).getTime() <= now,
  }));

  const memberRows: MemberRow[] = (members ?? []).map((m) => ({
    id: m.id,
    userId: m.user_id,
    name: nameById.get(m.user_id) ?? null,
    email: emailById.get(m.user_id) ?? null,
    role: m.role as OrgRole,
    fullAccess: m.role === "admin" && !!m.full_access,
    joinedAt: m.created_at,
    activeClients: clientCounts.get(m.user_id) ?? 0,
  }));

  return {
    members: memberRows,
    invites: inviteRows,
    adminCount: memberRows.filter((m) => m.role === "admin").length,
    pendingAdminInvites: inviteRows.filter((i) => i.role === "admin" && !i.expired).length,
  };
}
