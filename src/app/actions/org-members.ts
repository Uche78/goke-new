"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  canGrantFullAccess,
  canInviteRole,
  canManageMembers,
  getOrgAccessById,
  getSessionUser,
  isOrgWritable,
  type OrgAccess,
} from "@/lib/org/access";
import {
  generateInviteToken,
  getSiteOrigin,
  inviteExpiry,
  sendInviteEmail,
} from "@/lib/org/invites";
import { friendlyDbError, type ActionResult } from "@/lib/org/errors";
import type { OrganizationInvite, OrgRole } from "@/types/database";

const FORBIDDEN = { ok: false as const, error: "You don't have permission to do that." };
const SUSPENDED = { ok: false as const, error: "This organization is suspended. Contact Goke to reactivate it." };

async function getAccess(orgId: string): Promise<OrgAccess | null> {
  const user = await getSessionUser();
  if (!user) return null;
  return getOrgAccessById(orgId, user.id);
}

function revalidateMemberPages(access: OrgAccess) {
  revalidatePath(`/org/${access.org.slug}/admins`);
  revalidatePath(`/org/${access.org.slug}`);
  revalidatePath(`/platform/orgs/${access.org.id}`);
  revalidatePath("/platform");
}

async function inviterName(userId: string) {
  const { data } = await createAdminClient()
    .from("profiles")
    .select("first_name, last_name")
    .eq("id", userId)
    .maybeSingle();
  const name = [data?.first_name, data?.last_name].filter(Boolean).join(" ");
  return name || null;
}

/** Admins + open (unexpired) admin invites — what counts toward seats when inviting. */
async function seatsCommitted(orgId: string, excludeInviteId?: string) {
  const admin = createAdminClient();
  let invites = admin
    .from("organization_invites")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", orgId)
    .eq("role", "admin")
    .is("accepted_at", null)
    .is("revoked_at", null)
    .gt("expires_at", new Date().toISOString());
  if (excludeInviteId) invites = invites.neq("id", excludeInviteId);

  const [{ count: members }, { count: pending }] = await Promise.all([
    admin
      .from("organization_members")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", orgId)
      .eq("role", "admin"),
    invites,
  ]);
  return (members ?? 0) + (pending ?? 0);
}

// ─── Invite ───────────────────────────────────────────────────────────────────

const inviteSchema = z.object({
  email: z.email("Enter a valid email").trim().toLowerCase(),
  firstName: z.string().trim().max(80).optional(),
  lastName: z.string().trim().max(80).optional(),
  role: z.enum(["owner", "admin"]),
});

export type InviteInput = z.infer<typeof inviteSchema>;
export type InviteResult = ActionResult<{ inviteUrl: string; emailSent: boolean }>;

export async function inviteMember(orgId: string, input: InviteInput): Promise<InviteResult> {
  const access = await getAccess(orgId);
  if (!access) return FORBIDDEN;

  const parsed = inviteSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const v = parsed.data;

  if (!canInviteRole(access, v.role)) return FORBIDDEN;
  if (!isOrgWritable(access)) return SUSPENDED;

  const admin = createAdminClient();

  // Already a member?
  const { data: existingUserId } = await admin.rpc("get_user_id_by_email", { p_email: v.email });
  if (existingUserId) {
    const { data: member } = await admin
      .from("organization_members")
      .select("role")
      .eq("organization_id", orgId)
      .eq("user_id", existingUserId)
      .maybeSingle();
    if (member) return { ok: false, error: `${v.email} is already a member of this organization.` };
  }

  // Replace any open invite for this email
  const { data: openInvite } = await admin
    .from("organization_invites")
    .select("id")
    .eq("organization_id", orgId)
    .eq("email", v.email)
    .is("accepted_at", null)
    .is("revoked_at", null)
    .maybeSingle();

  if (v.role === "admin") {
    const committed = await seatsCommitted(orgId, openInvite?.id);
    if (committed >= access.org.admin_seat_limit) {
      return {
        ok: false,
        error: `All ${access.org.admin_seat_limit} admin seats are used or have pending invites. Remove an admin or revoke an invite first.`,
      };
    }
  }

  if (openInvite) {
    await admin
      .from("organization_invites")
      .update({ revoked_at: new Date().toISOString() })
      .eq("id", openInvite.id);
  }

  const { token, tokenHash } = generateInviteToken();
  const { error } = await admin.from("organization_invites").insert({
    organization_id: orgId,
    email: v.email,
    first_name: v.firstName || null,
    last_name: v.lastName || null,
    role: v.role,
    token_hash: tokenHash,
    invited_by: access.userId,
    expires_at: inviteExpiry(),
  });
  if (error) return { ok: false, error: friendlyDbError(error, "Couldn't create the invite.") };

  const inviteUrl = `${await getSiteOrigin()}/invite/${token}`;
  const emailSent = await sendInviteEmail({
    to: v.email,
    firstName: v.firstName || null,
    role: v.role,
    org: access.org,
    inviteUrl,
    inviterName: await inviterName(access.userId),
    // Members' replies go to them; invites from Goke staff carry no personal reply-to
    replyTo: access.role ? (await getSessionUser())?.email : null,
  });

  revalidateMemberPages(access);
  return { ok: true, data: { inviteUrl, emailSent } };
}

// ─── Resend / revoke ──────────────────────────────────────────────────────────

async function loadInvite(inviteId: string) {
  const { data } = await createAdminClient()
    .from("organization_invites")
    .select("*")
    .eq("id", inviteId)
    .maybeSingle();
  return data as OrganizationInvite | null;
}

export async function resendInvite(inviteId: string): Promise<InviteResult> {
  const invite = await loadInvite(inviteId);
  if (!invite || invite.accepted_at || invite.revoked_at) {
    return { ok: false, error: "This invite is no longer open." };
  }

  const access = await getAccess(invite.organization_id);
  if (!access || !canInviteRole(access, invite.role)) return FORBIDDEN;
  if (!isOrgWritable(access)) return SUSPENDED;

  // An expired admin invite stops holding a seat, so re-check before reviving it
  if (invite.role === "admin" && new Date(invite.expires_at) <= new Date()) {
    const committed = await seatsCommitted(invite.organization_id, invite.id);
    if (committed >= access.org.admin_seat_limit) {
      return { ok: false, error: "All admin seats are used or have pending invites." };
    }
  }

  // New token invalidates the old link
  const { token, tokenHash } = generateInviteToken();
  const { error } = await createAdminClient()
    .from("organization_invites")
    .update({ token_hash: tokenHash, expires_at: inviteExpiry() })
    .eq("id", invite.id);
  if (error) return { ok: false, error: friendlyDbError(error, "Couldn't resend the invite.") };

  const inviteUrl = `${await getSiteOrigin()}/invite/${token}`;
  const emailSent = await sendInviteEmail({
    to: invite.email,
    firstName: invite.first_name,
    role: invite.role,
    org: access.org,
    inviteUrl,
    inviterName: await inviterName(access.userId),
    // Members' replies go to them; invites from Goke staff carry no personal reply-to
    replyTo: access.role ? (await getSessionUser())?.email : null,
  });

  revalidateMemberPages(access);
  return { ok: true, data: { inviteUrl, emailSent } };
}

export async function revokeInvite(inviteId: string): Promise<ActionResult> {
  const invite = await loadInvite(inviteId);
  if (!invite || invite.accepted_at || invite.revoked_at) {
    return { ok: false, error: "This invite is no longer open." };
  }

  const access = await getAccess(invite.organization_id);
  if (!access || !canInviteRole(access, invite.role)) return FORBIDDEN;

  const { error } = await createAdminClient()
    .from("organization_invites")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", invite.id)
    .is("accepted_at", null);
  if (error) return { ok: false, error: friendlyDbError(error, "Couldn't revoke the invite.") };

  revalidateMemberPages(access);
  return { ok: true, data: null };
}

// ─── Remove member ────────────────────────────────────────────────────────────

export async function removeMember(memberId: string): Promise<ActionResult> {
  const admin = createAdminClient();
  const { data: member } = await admin
    .from("organization_members")
    .select("id, organization_id, user_id, role, full_access")
    .eq("id", memberId)
    .maybeSingle();
  if (!member) return { ok: false, error: "That member no longer exists." };

  const access = await getAccess(member.organization_id);
  if (!access || !canManageMembers(access)) return FORBIDDEN;

  // Owners can remove admins; only platform admins can remove owners;
  // a full-access admin can't remove another full-access admin
  if ((member.role as OrgRole) === "owner" && !access.isPlatformAdmin) return FORBIDDEN;
  if (member.full_access && !canGrantFullAccess(access)) return FORBIDDEN;
  if (member.user_id === access.userId && !access.isPlatformAdmin) {
    return { ok: false, error: "You can't remove yourself." };
  }

  const { error } = await admin.from("organization_members").delete().eq("id", member.id);
  if (error) return { ok: false, error: friendlyDbError(error, "Couldn't remove this member.") };

  revalidateMemberPages(access);
  return { ok: true, data: null };
}

// ─── Full access (owner-level access for one admin) ──────────────────────────

export async function setMemberFullAccess(memberId: string, fullAccess: boolean): Promise<ActionResult> {
  if (!z.uuid().safeParse(memberId).success) return FORBIDDEN;
  const admin = createAdminClient();
  const { data: member } = await admin
    .from("organization_members")
    .select("id, organization_id, user_id, role, full_access")
    .eq("id", memberId)
    .maybeSingle();
  if (!member) return { ok: false, error: "That member no longer exists." };

  const access = await getAccess(member.organization_id);
  if (!access || !canGrantFullAccess(access)) return FORBIDDEN;
  if (!isOrgWritable(access)) return SUSPENDED;
  if ((member.role as OrgRole) !== "admin") return { ok: false, error: "Only admins can be given full access." };
  if (member.full_access === fullAccess) return { ok: true, data: null };

  if (fullAccess) {
    const { data: current } = await admin
      .from("organization_members")
      .select("id")
      .eq("organization_id", member.organization_id)
      .eq("full_access", true)
      .maybeSingle();
    if (current) {
      return { ok: false, error: "Only one admin can have full access. Turn it off for the current admin first." };
    }
  }

  const { error } = await admin.from("organization_members").update({ full_access: fullAccess }).eq("id", member.id);
  if (error) {
    if (error.code === "23505") {
      return { ok: false, error: "Only one admin can have full access. Turn it off for the current admin first." };
    }
    return { ok: false, error: friendlyDbError(error, "Couldn't update this admin's access.") };
  }

  revalidateMemberPages(access);
  return { ok: true, data: null };
}
