"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { canManageMembers, getOrgAccessById, getSessionUser, isOrgWritable } from "@/lib/org/access";
import { getClientAccess, type ClientAccess } from "@/lib/org/clients";
import { extractClientDetails, type ExtractedClientDetails } from "@/lib/org/extract-client-details";
import { clientFieldsToRow, readClientFields } from "@/lib/org/client-fields";
import { readResume, saveClientResume } from "@/lib/org/client-resume";
import { friendlyDbError, type ActionResult } from "@/lib/org/errors";

const FORBIDDEN = { ok: false as const, error: "You don't have permission to do that." };
const SUSPENDED = { ok: false as const, error: "This organization is suspended. Contact Goke to reactivate it." };

// ─── Helpers ──────────────────────────────────────────────────────────────────

async function loadClient(clientId: string): Promise<ClientAccess | null> {
  const user = await getSessionUser();
  if (!user) return null;
  return getClientAccess(clientId, user.id);
}

function revalidateClient(ca: Pick<ClientAccess, "access" | "client">) {
  const base = `/org/${ca.access.org.slug}`;
  revalidatePath(`${base}/clients`);
  revalidatePath(`${base}/clients/${ca.client.id}`);
  revalidatePath(base);
}

// ─── Pre-fill from resume ─────────────────────────────────────────────────────

/** Reads a resume and suggests intake-form values. Saves nothing. */
export async function prefillFromResume(
  orgId: string,
  formData: FormData
): Promise<ActionResult<ExtractedClientDetails | null>> {
  const user = await getSessionUser();
  if (!user) return FORBIDDEN;
  const access = await getOrgAccessById(orgId, user.id);
  if (!access) return FORBIDDEN;
  if (!isOrgWritable(access)) return SUSPENDED;

  const resume = await readResume(formData);
  if (!resume) return { ok: false, error: "Choose a resume to upload." };
  if ("error" in resume) return { ok: false, error: resume.error };
  if (resume.text.length < 50) return { ok: true, data: null }; // scanned image or empty file

  return { ok: true, data: await extractClientDetails(resume.text) };
}

// ─── Create ───────────────────────────────────────────────────────────────────

export async function createOrgClient(orgId: string, formData: FormData): Promise<ActionResult<{ id: string }>> {
  const user = await getSessionUser();
  if (!user) return FORBIDDEN;
  const access = await getOrgAccessById(orgId, user.id);
  if (!access) return FORBIDDEN;
  if (!isOrgWritable(access)) return SUSPENDED;

  const fields = readClientFields(formData);
  if (!fields.success) return { ok: false, error: fields.error.issues[0].message };

  // Admins add clients to themselves; owners, full-access admins and platform admins pick the admin
  let assignedAdminId: string;
  if (canManageMembers(access)) {
    const picked = formData.get("assignedAdminId");
    if (typeof picked === "string" && picked) assignedAdminId = picked;
    else if (access.role === "admin") assignedAdminId = user.id;
    else return { ok: false, error: "Choose which admin this client belongs to." };
  } else if (access.role === "admin") {
    assignedAdminId = user.id;
  } else {
    return FORBIDDEN;
  }

  const resume = await readResume(formData);
  if (resume && "error" in resume) return { ok: false, error: resume.error };

  const admin = createAdminClient();
  const { data: client, error } = await admin
    .from("clients")
    .insert({
      ...clientFieldsToRow(fields.data),
      organization_id: orgId,
      assigned_admin_id: assignedAdminId,
      created_by: user.id,
    })
    .select("id")
    .single();

  if (error || !client) {
    if (error?.message?.includes("client_limit_reached")) {
      const who = assignedAdminId === user.id ? "You already have" : "That admin already has";
      return {
        ok: false,
        error: `${who} ${access.org.clients_per_admin_limit} active clients. Archive a client to free up a spot.`,
      };
    }
    return { ok: false, error: friendlyDbError(error, "Couldn't add the client.") };
  }

  let warning: string | null = null;
  if (resume) warning = await saveClientResume(resume, client.id, orgId, user.id);

  revalidatePath(`/org/${access.org.slug}/clients`);
  revalidatePath(`/org/${access.org.slug}`);
  if (warning) return { ok: false, error: `Client added, but the resume wasn't saved: ${warning}` };
  return { ok: true, data: { id: client.id } };
}

// ─── Update ───────────────────────────────────────────────────────────────────

export async function updateOrgClient(clientId: string, formData: FormData): Promise<ActionResult> {
  const ca = await loadClient(clientId);
  if (!ca) return FORBIDDEN;
  if (!ca.writable) return SUSPENDED;

  const fields = readClientFields(formData);
  if (!fields.success) return { ok: false, error: fields.error.issues[0].message };

  const { error } = await createAdminClient().from("clients").update(clientFieldsToRow(fields.data)).eq("id", clientId);
  if (error) return { ok: false, error: friendlyDbError(error, "Couldn't save changes.") };

  revalidateClient(ca);
  return { ok: true, data: null };
}

export async function uploadOrgClientResume(clientId: string, formData: FormData): Promise<ActionResult> {
  const ca = await loadClient(clientId);
  if (!ca) return FORBIDDEN;
  if (!ca.writable) return SUSPENDED;

  const user = await getSessionUser();
  const resume = await readResume(formData);
  if (!resume) return { ok: false, error: "Choose a resume to upload." };
  if ("error" in resume) return { ok: false, error: resume.error };

  const err = await saveClientResume(resume, clientId, ca.client.organization_id, user!.id);
  if (err) return { ok: false, error: err };

  revalidateClient(ca);
  return { ok: true, data: null };
}

// ─── Archive / reactivate ─────────────────────────────────────────────────────

export async function setOrgClientStatus(clientId: string, status: "active" | "archived"): Promise<ActionResult> {
  const ca = await loadClient(clientId);
  if (!ca) return FORBIDDEN;
  if (!ca.writable) return SUSPENDED;
  if (ca.client.status === status) return { ok: true, data: null };

  const { error } = await createAdminClient().from("clients").update({ status }).eq("id", clientId);
  if (error) {
    if (error.message?.includes("client_limit_reached")) {
      return {
        ok: false,
        error: `The assigned admin already has ${ca.access.org.clients_per_admin_limit} active clients. Archive another client first${ca.isManager ? ", or reassign this one" : ""}.`,
      };
    }
    if (error.message?.includes("assigned_admin_not_member")) {
      return { ok: false, error: "This client's admin is no longer in the organization. Reassign the client first." };
    }
    return { ok: false, error: friendlyDbError(error, "Couldn't update the client.") };
  }

  revalidateClient(ca);
  return { ok: true, data: null };
}

// ─── Reassign (owners and platform admins) ────────────────────────────────────

export async function reassignOrgClient(clientId: string, newAdminId: string): Promise<ActionResult> {
  const ca = await loadClient(clientId);
  if (!ca) return FORBIDDEN;
  if (!ca.isManager) return FORBIDDEN;
  if (!ca.writable) return SUSPENDED;
  if (ca.client.assigned_admin_id === newAdminId) return { ok: true, data: null };

  const { error } = await createAdminClient()
    .from("clients")
    .update({ assigned_admin_id: newAdminId })
    .eq("id", clientId);
  if (error) {
    if (error.message?.includes("client_limit_reached")) {
      return { ok: false, error: `That admin already has ${ca.access.org.clients_per_admin_limit} active clients.` };
    }
    return { ok: false, error: friendlyDbError(error, "Couldn't reassign the client.") };
  }

  revalidateClient(ca);
  revalidatePath(`/org/${ca.access.org.slug}/admins`);
  return { ok: true, data: null };
}

/**
 * Moves several clients to one admin in a single update, so either all move
 * or none do. Checks the admin has room for the active ones first.
 */
export async function bulkReassignOrgClients(
  orgId: string,
  clientIds: string[],
  newAdminId: string
): Promise<ActionResult<{ moved: number }>> {
  const user = await getSessionUser();
  if (!user) return FORBIDDEN;
  const access = await getOrgAccessById(orgId, user.id);
  if (!access || !canManageMembers(access)) return FORBIDDEN;
  if (!isOrgWritable(access)) return SUSPENDED;

  const ids = Array.from(new Set(clientIds));
  if (!ids.length) return { ok: false, error: "Select at least one client." };
  if (ids.length > 200) return { ok: false, error: "Reassign up to 200 clients at a time." };
  if (!ids.every((id) => z.uuid().safeParse(id).success) || !z.uuid().safeParse(newAdminId).success) return FORBIDDEN;

  const db = createAdminClient();
  const [{ data: clients }, { data: member }, { count: adminActive }] = await Promise.all([
    db.from("clients").select("id, status, assigned_admin_id").eq("organization_id", orgId).in("id", ids),
    db
      .from("organization_members")
      .select("user_id")
      .eq("organization_id", orgId)
      .eq("user_id", newAdminId)
      .eq("role", "admin")
      .maybeSingle(),
    db
      .from("clients")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", orgId)
      .eq("assigned_admin_id", newAdminId)
      .eq("status", "active"),
  ]);
  if (!member) return { ok: false, error: "That person isn't an admin of this organization." };
  if (!clients || clients.length !== ids.length) {
    return { ok: false, error: "Some of those clients no longer exist. Refresh and try again." };
  }

  const moving = clients.filter((c) => c.assigned_admin_id !== newAdminId);
  if (!moving.length) return { ok: true, data: { moved: 0 } };

  const limit = access.org.clients_per_admin_limit;
  const incomingActive = moving.filter((c) => c.status === "active").length;
  const room = limit - (adminActive ?? 0);
  if (incomingActive > room) {
    return {
      ok: false,
      error: `That admin has room for ${Math.max(room, 0)} more active client${room === 1 ? "" : "s"}, but you selected ${incomingActive}. Archive some clients or pick fewer.`,
    };
  }

  const { error } = await db
    .from("clients")
    .update({ assigned_admin_id: newAdminId })
    .in(
      "id",
      moving.map((c) => c.id)
    );
  if (error) {
    if (error.message?.includes("client_limit_reached")) {
      return { ok: false, error: `That admin would go over ${limit} active clients. Refresh and try again.` };
    }
    return { ok: false, error: friendlyDbError(error, "Couldn't reassign those clients.") };
  }

  const base = `/org/${access.org.slug}`;
  revalidatePath(`${base}/clients`);
  revalidatePath(`${base}/admins`);
  revalidatePath(`${base}/usage`);
  revalidatePath(base);
  return { ok: true, data: { moved: moving.length } };
}

// ─── Career plan progress ─────────────────────────────────────────────────────

/** Marks a task in a client's career plan done or not done. taskKey is "milestone-action". */
export async function setClientPlanTask(planId: string, taskKey: string, done: boolean): Promise<ActionResult> {
  if (!z.uuid().safeParse(planId).success || !/^\d{1,2}-\d{1,2}$/.test(taskKey)) return FORBIDDEN;

  const db = createAdminClient();
  const { data: plan } = await db
    .from("career_plans")
    .select("client_id, completed_tasks")
    .eq("id", planId)
    .maybeSingle();
  if (!plan?.client_id) return FORBIDDEN;

  const ca = await loadClient(plan.client_id);
  if (!ca) return FORBIDDEN;
  if (!ca.writable) return SUSPENDED;

  const current: string[] = plan.completed_tasks ?? [];
  const next = done ? Array.from(new Set([...current, taskKey])) : current.filter((k) => k !== taskKey);
  const { error } = await db.from("career_plans").update({ completed_tasks: next }).eq("id", planId);
  if (error) return { ok: false, error: friendlyDbError(error, "Couldn't save that. Please try again.") };
  return { ok: true, data: null };
}
