import "server-only";
import { cache } from "react";
import { createAdminClient } from "@/lib/supabase/admin";
import { hashInviteToken } from "@/lib/org/invites";
import type { Organization, OrganizationInvite } from "@/types/database";

export type InviteLookup =
  | { state: "valid"; invite: OrganizationInvite; org: Organization }
  | { state: "invalid" | "expired" | "revoked" | "accepted" | "suspended"; org?: Organization };

export const lookupInvite = cache(async (token: string): Promise<InviteLookup> => {
  if (!token || token.length > 100) return { state: "invalid" };

  const { data } = await createAdminClient()
    .from("organization_invites")
    .select("*, organizations(*)")
    .eq("token_hash", hashInviteToken(token))
    .maybeSingle();

  if (!data) return { state: "invalid" };
  const { organizations: org, ...invite } = data as OrganizationInvite & { organizations: Organization };

  if (invite.accepted_at) return { state: "accepted", org };
  if (invite.revoked_at) return { state: "revoked", org };
  if (new Date(invite.expires_at) <= new Date()) return { state: "expired", org };
  if (org.status !== "active") return { state: "suspended", org };
  return { state: "valid", invite, org };
});
