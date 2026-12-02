import "server-only";
import { cache } from "react";
import { createAdminClient } from "@/lib/supabase/admin";
import { hashInviteToken } from "@/lib/org/invites";
import type { Organization } from "@/types/database";

export const INTAKE_TTL_OPTIONS = [3, 7, 14, 30] as const;
export const DEFAULT_INTAKE_TTL_DAYS = 14;

export interface IntakeLinkRow {
  id: string;
  organization_id: string;
  admin_id: string;
  recipient_name: string | null;
  recipient_email: string | null;
  expires_at: string;
  used_at: string | null;
  revoked_at: string | null;
  client_id: string | null;
  created_at: string;
}

export type IntakeLinkStatus = "pending" | "used" | "expired" | "revoked";

export function intakeLinkStatus(l: Pick<IntakeLinkRow, "used_at" | "revoked_at" | "expires_at">): IntakeLinkStatus {
  if (l.used_at) return "used";
  if (l.revoked_at) return "revoked";
  if (new Date(l.expires_at) <= new Date()) return "expired";
  return "pending";
}

export type IntakeLookup =
  | { state: "invalid" }
  | {
      state: "ok" | "used" | "expired" | "revoked" | "unavailable";
      link: IntakeLinkRow;
      org: Pick<Organization, "id" | "name" | "slug" | "logo_url" | "brand_color" | "status" | "clients_per_admin_limit">;
    };

/**
 * Resolves a public intake token. "unavailable" means the org is suspended,
 * the admin has left, or the admin has no room for another active client.
 */
export const lookupIntakeLink = cache(async (token: string): Promise<IntakeLookup> => {
  if (!token || token.length < 20 || token.length > 100) return { state: "invalid" };
  const db = createAdminClient();

  const { data: link } = await db
    .from("client_intake_links")
    .select("id, organization_id, admin_id, recipient_name, recipient_email, expires_at, used_at, revoked_at, client_id, created_at")
    .eq("token_hash", hashInviteToken(token))
    .maybeSingle();
  if (!link) return { state: "invalid" };

  const { data: org } = await db
    .from("organizations")
    .select("id, name, slug, logo_url, brand_color, status, clients_per_admin_limit")
    .eq("id", link.organization_id)
    .single();
  if (!org) return { state: "invalid" };

  const status = intakeLinkStatus(link);
  if (status !== "pending") return { state: status, link, org };
  if (org.status !== "active") return { state: "unavailable", link, org };

  const [{ data: member }, { count }] = await Promise.all([
    db
      .from("organization_members")
      .select("user_id")
      .eq("organization_id", org.id)
      .eq("user_id", link.admin_id)
      .eq("role", "admin")
      .maybeSingle(),
    db
      .from("clients")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", org.id)
      .eq("assigned_admin_id", link.admin_id)
      .eq("status", "active"),
  ]);
  if (!member || (count ?? 0) >= org.clients_per_admin_limit) return { state: "unavailable", link, org };

  return { state: "ok", link, org };
});
