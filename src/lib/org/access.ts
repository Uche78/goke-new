import "server-only";
import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Organization, OrgRole } from "@/types/database";

// ─── Session ──────────────────────────────────────────────────────────────────

export const getSessionUser = cache(async () => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user;
});

export async function requireUser(returnTo: string) {
  const user = await getSessionUser();
  if (!user) redirect(`/login?redirectTo=${encodeURIComponent(returnTo)}`);
  return user;
}

// ─── Platform admin ───────────────────────────────────────────────────────────

export const isPlatformAdmin = cache(async (userId: string) => {
  const { data } = await createAdminClient()
    .from("platform_admins")
    .select("user_id")
    .eq("user_id", userId)
    .maybeSingle();
  return !!data;
});

/** For pages: 404s for anyone who isn't a platform admin. */
export async function requirePlatformAdmin(returnTo = "/platform") {
  const user = await requireUser(returnTo);
  if (!(await isPlatformAdmin(user.id))) notFound();
  return user;
}

// ─── Organization access ──────────────────────────────────────────────────────

export interface OrgAccess {
  org: Organization;
  userId: string;
  /** The user's membership role, or null for a platform admin who isn't a member. */
  role: OrgRole | null;
  /** An admin the owner has given owner-level access */
  fullAccess: boolean;
  isPlatformAdmin: boolean;
}

export interface MembershipSummary {
  role: OrgRole;
  org: Pick<Organization, "id" | "name" | "slug" | "logo_url" | "status">;
}

export const getUserMemberships = cache(async (userId: string): Promise<MembershipSummary[]> => {
  const { data } = await createAdminClient()
    .from("organization_members")
    .select("role, organizations(id, name, slug, logo_url, status)")
    .eq("user_id", userId)
    .order("created_at", { ascending: true });

  return (data ?? [])
    .filter((m) => m.organizations)
    .map((m) => ({
      role: m.role as OrgRole,
      org: m.organizations as unknown as MembershipSummary["org"],
    }));
});

async function resolveAccess(org: Organization | null, userId: string): Promise<OrgAccess | null> {
  if (!org) return null;

  const [{ data: member }, platform] = await Promise.all([
    createAdminClient()
      .from("organization_members")
      .select("role, full_access")
      .eq("organization_id", org.id)
      .eq("user_id", userId)
      .maybeSingle(),
    isPlatformAdmin(userId),
  ]);

  const role = (member?.role as OrgRole | undefined) ?? null;
  if (!role && !platform) return null;
  return { org, userId, role, fullAccess: role === "admin" && !!member?.full_access, isPlatformAdmin: platform };
}

export const getOrgAccessBySlug = cache(async (slug: string, userId: string) => {
  const { data } = await createAdminClient()
    .from("organizations")
    .select("*")
    .eq("slug", slug)
    .maybeSingle();
  return resolveAccess(data as Organization | null, userId);
});

export const getOrgAccessById = cache(async (orgId: string, userId: string) => {
  const { data } = await createAdminClient()
    .from("organizations")
    .select("*")
    .eq("id", orgId)
    .maybeSingle();
  return resolveAccess(data as Organization | null, userId);
});

/** For pages under /org/[slug]: 404s unless the user belongs to the org (or is a platform admin). */
export async function requireOrgAccess(slug: string) {
  const user = await requireUser(`/org/${slug}`);
  const access = await getOrgAccessBySlug(slug, user.id);
  if (!access) notFound();
  return access;
}

// ─── Permission rules ─────────────────────────────────────────────────────────

/**
 * Owner-level access: all clients, all admins, usage, intake links and branding.
 * Owners, full-access admins and platform admins.
 */
export const canManageMembers = (a: OrgAccess) => a.role === "owner" || a.fullAccess || a.isPlatformAdmin;

/** Granting full access, and removing a full-access admin, stays with the owner and platform admins. */
export const canGrantFullAccess = (a: OrgAccess) => a.role === "owner" || a.isPlatformAdmin;

/** Owners invite admins; only platform admins invite owners. */
export const canInviteRole = (a: OrgAccess, role: OrgRole) =>
  role === "admin" ? canManageMembers(a) : a.isPlatformAdmin;

/** Suspended orgs are read-only for their own members. */
export const isOrgWritable = (a: OrgAccess) => a.org.status === "active" || a.isPlatformAdmin;
