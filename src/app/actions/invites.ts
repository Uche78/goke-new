"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSessionUser } from "@/lib/org/access";
import { lookupInvite } from "@/lib/org/invite-lookup";
import { friendlyDbError, type ActionResult } from "@/lib/org/errors";
import type { OrgRole } from "@/types/database";

export async function acceptInvite(token: string): Promise<ActionResult<{ slug: string }>> {
  const user = await getSessionUser();
  if (!user) return { ok: false, error: "Please sign in to accept this invitation." };

  const lookup = await lookupInvite(token);
  if (lookup.state !== "valid") {
    return { ok: false, error: "This invitation is no longer valid. Ask for a new one." };
  }
  const { invite, org } = lookup;

  if ((user.email ?? "").toLowerCase() !== invite.email) {
    return { ok: false, error: `This invitation was sent to ${invite.email}. Sign in with that email to accept it.` };
  }

  const admin = createAdminClient();

  // Claim the invite first so it can only be used once, even with double clicks
  const { data: claimed } = await admin
    .from("organization_invites")
    .update({ accepted_at: new Date().toISOString(), accepted_by: user.id })
    .eq("id", invite.id)
    .is("accepted_at", null)
    .is("revoked_at", null)
    .select("id")
    .maybeSingle();
  if (!claimed) return { ok: false, error: "This invitation has already been used." };

  const releaseClaim = () =>
    admin.from("organization_invites").update({ accepted_at: null, accepted_by: null }).eq("id", invite.id);

  const { data: existing } = await admin
    .from("organization_members")
    .select("id, role")
    .eq("organization_id", org.id)
    .eq("user_id", user.id)
    .maybeSingle();

  let error = null;
  if (!existing) {
    ({ error } = await admin
      .from("organization_members")
      .insert({ organization_id: org.id, user_id: user.id, role: invite.role }));
  } else if ((existing.role as OrgRole) === "admin" && invite.role === "owner") {
    // Upgrade only — never downgrade an owner through an admin invite
    ({ error } = await admin.from("organization_members").update({ role: "owner", full_access: false }).eq("id", existing.id));
  }

  if (error) {
    await releaseClaim();
    return { ok: false, error: friendlyDbError(error, "Couldn't accept the invitation.") };
  }

  // Fill in the name from the invite if the profile has none yet
  if (invite.first_name || invite.last_name) {
    const { data: profile } = await admin
      .from("profiles")
      .select("first_name, last_name")
      .eq("id", user.id)
      .maybeSingle();
    if (profile && !profile.first_name && !profile.last_name) {
      await admin
        .from("profiles")
        .update({ first_name: invite.first_name, last_name: invite.last_name })
        .eq("id", user.id);
    }
  }

  revalidatePath(`/org/${org.slug}`, "layout");
  revalidatePath(`/platform/orgs/${org.id}`);
  return { ok: true, data: { slug: org.slug } };
}
