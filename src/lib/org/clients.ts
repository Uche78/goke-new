import "server-only";
import { cache } from "react";
import { notFound } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { canManageMembers, getOrgAccessById, isOrgWritable, requireOrgAccess, type OrgAccess } from "@/lib/org/access";
import type { Client, Resume } from "@/types/database";

export interface ClientAccess {
  client: Client;
  access: OrgAccess;
  /** Owner or platform admin: can see every client and reassign */
  isManager: boolean;
  /** Can edit, archive, upload — false when the org is suspended */
  writable: boolean;
}

/**
 * Loads a client and checks the user may work with it:
 * the assigned admin, an owner of the org, or a platform admin.
 */
export const getClientAccess = cache(async (clientId: string, userId: string): Promise<ClientAccess | null> => {
  if (!/^[0-9a-f-]{36}$/i.test(clientId)) return null;

  const { data: client } = await createAdminClient().from("clients").select("*").eq("id", clientId).maybeSingle();
  if (!client) return null;

  const access = await getOrgAccessById(client.organization_id, userId);
  if (!access) return null;

  const isManager = canManageMembers(access);
  const isAssignedAdmin = access.role === "admin" && client.assigned_admin_id === userId;
  if (!isManager && !isAssignedAdmin) return null;

  return { client: client as Client, access, isManager, writable: isOrgWritable(access) };
});

/** The client's current resume (latest upload), if any. */
export async function getClientResume(clientId: string): Promise<Resume | null> {
  const { data } = await createAdminClient()
    .from("resumes")
    .select("*")
    .eq("client_id", clientId)
    .order("uploaded_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data as Resume | null) ?? null;
}

/** Admins of an org with their active client counts — for assignment pickers. */
export async function getAdminsWithLoad(orgId: string) {
  const admin = createAdminClient();
  const [{ data: members }, { data: clients }] = await Promise.all([
    admin.from("organization_members").select("user_id").eq("organization_id", orgId).eq("role", "admin"),
    admin.from("clients").select("assigned_admin_id").eq("organization_id", orgId).eq("status", "active"),
  ]);

  const ids = (members ?? []).map((m) => m.user_id);
  if (!ids.length) return [];

  const [{ data: profiles }, users] = await Promise.all([
    admin.from("profiles").select("id, first_name, last_name").in("id", ids),
    Promise.all(ids.map((id) => admin.auth.admin.getUserById(id))),
  ]);

  const counts = new Map<string, number>();
  for (const c of clients ?? []) counts.set(c.assigned_admin_id, (counts.get(c.assigned_admin_id) ?? 0) + 1);
  const emailById = new Map(users.map((u) => [u.data.user?.id, u.data.user?.email ?? null]));

  return ids
    .map((id) => {
      const p = (profiles ?? []).find((x) => x.id === id);
      const name = [p?.first_name, p?.last_name].filter(Boolean).join(" ");
      return { userId: id, name: name || emailById.get(id) || "Unnamed admin", activeClients: counts.get(id) ?? 0 };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export type AdminWithLoad = Awaited<ReturnType<typeof getAdminsWithLoad>>[number];

export const clientDisplayName = (c: Pick<Client, "first_name" | "last_name">) =>
  [c.first_name, c.last_name].filter(Boolean).join(" ");

/**
 * For pages under /org/[slug]/clients/[id]: 404s unless the user can access
 * this client and it belongs to the org in the URL.
 */
export async function requireClientPage(slug: string, clientId: string) {
  const access = await requireOrgAccess(slug);
  const ca = await getClientAccess(clientId, access.userId);
  if (!ca || ca.client.organization_id !== access.org.id) notFound();
  /** Why tools can't run for this client, if they can't */
  const blockedReason: "suspended" | "archived" | null = !ca.writable
    ? "suspended"
    : ca.client.status !== "active"
      ? "archived"
      : null;
  return { ...ca, access, canRun: blockedReason === null, blockedReason };
}
