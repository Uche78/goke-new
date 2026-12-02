"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { canManageMembers, getOrgAccessById, getSessionUser, isOrgWritable } from "@/lib/org/access";
import { getClientAccess, type ClientAccess } from "@/lib/org/clients";
import { extractClientDetails, type ExtractedClientDetails } from "@/lib/org/extract-client-details";
import { extractTextFromDocx, extractTextFromPDF } from "@/lib/pdf/parse-resume";
import { friendlyDbError, type ActionResult } from "@/lib/org/errors";

const FORBIDDEN = { ok: false as const, error: "You don't have permission to do that." };
const SUSPENDED = { ok: false as const, error: "This organization is suspended. Contact Goke to reactivate it." };

// ─── Validation ───────────────────────────────────────────────────────────────

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => v || null);

const clientFieldsSchema = z.object({
  firstName: z.string().trim().min(1, "First name is required").max(80),
  lastName: optionalText(80),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(200)
    .optional()
    .transform((v) => v || null)
    .refine((v) => v === null || z.email().safeParse(v).success, "Enter a valid email"),
  phone: optionalText(40),
  countryOfOrigin: optionalText(80),
  currentLocation: optionalText(120),
  targetRole: optionalText(120),
  notes: optionalText(2000),
});

function readFields(formData: FormData) {
  const get = (k: string) => {
    const v = formData.get(k);
    return typeof v === "string" ? v : undefined;
  };
  return clientFieldsSchema.safeParse({
    firstName: get("firstName") ?? "",
    lastName: get("lastName"),
    email: get("email"),
    phone: get("phone"),
    countryOfOrigin: get("countryOfOrigin"),
    currentLocation: get("currentLocation"),
    targetRole: get("targetRole"),
    notes: get("notes"),
  });
}

const toRow = (v: z.infer<typeof clientFieldsSchema>) => ({
  first_name: v.firstName,
  last_name: v.lastName,
  email: v.email,
  phone: v.phone,
  country_of_origin: v.countryOfOrigin,
  current_location: v.currentLocation,
  target_role: v.targetRole,
  notes: v.notes,
});

// ─── Resume files ─────────────────────────────────────────────────────────────

const RESUME_TYPES: Record<string, string> = {
  "application/pdf": "pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
};
const MAX_RESUME_BYTES = 5 * 1024 * 1024;

type ResumeFile = { file: File; buffer: ArrayBuffer; text: string; ext: string };

/** Validates and reads an uploaded resume. Returns null when no file was sent. */
async function readResume(formData: FormData): Promise<ResumeFile | null | { error: string }> {
  const file = formData.get("resume");
  if (!(file instanceof File) || file.size === 0) return null;

  const ext = RESUME_TYPES[file.type];
  if (!ext) return { error: "Resume must be a PDF or DOCX file." };
  if (file.size > MAX_RESUME_BYTES) return { error: "Resume must be under 5 MB." };

  const buffer = await file.arrayBuffer();
  try {
    // pdf-parse may detach the buffer — parse a copy
    const copy = buffer.slice(0);
    const text = ext === "pdf" ? await extractTextFromPDF(copy) : await extractTextFromDocx(copy);
    return { file, buffer, text, ext };
  } catch {
    return { error: "Couldn't read that file. Make sure it's a valid PDF or DOCX." };
  }
}

/** Stores a client's resume, replacing any previous one. */
async function saveClientResume(
  resume: ResumeFile,
  clientId: string,
  orgId: string,
  actorId: string
): Promise<string | null> {
  const admin = createAdminClient();
  const storagePath = `org/${orgId}/clients/${clientId}/${crypto.randomUUID()}.${resume.ext}`;

  const { error: uploadError } = await admin.storage
    .from("resumes")
    .upload(storagePath, resume.buffer, { contentType: resume.file.type, upsert: false });
  if (uploadError) {
    console.error("Client resume upload error:", uploadError);
    return "Couldn't store the resume. Please try again.";
  }

  const { data: previous } = await admin.from("resumes").select("id, storage_path").eq("client_id", clientId);

  const { error: dbError } = await admin.from("resumes").insert({
    user_id: actorId,
    client_id: clientId,
    organization_id: orgId,
    file_url: "", // files are served through short-lived signed URLs on demand
    file_name: resume.file.name.slice(0, 200),
    storage_path: storagePath,
  });
  if (dbError) {
    await admin.storage.from("resumes").remove([storagePath]);
    return friendlyDbError(dbError, "Couldn't save the resume.");
  }

  if (previous?.length) {
    await admin.storage.from("resumes").remove(previous.map((r) => r.storage_path));
    await admin.from("resumes").delete().in("id", previous.map((r) => r.id));
  }
  return null;
}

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

  const fields = readFields(formData);
  if (!fields.success) return { ok: false, error: fields.error.issues[0].message };

  // Admins add clients to themselves; owners and platform admins pick the admin
  let assignedAdminId: string;
  if (access.role === "admin") {
    assignedAdminId = user.id;
  } else if (canManageMembers(access)) {
    const picked = formData.get("assignedAdminId");
    if (typeof picked !== "string" || !picked) return { ok: false, error: "Choose which admin this client belongs to." };
    assignedAdminId = picked;
  } else {
    return FORBIDDEN;
  }

  const resume = await readResume(formData);
  if (resume && "error" in resume) return { ok: false, error: resume.error };

  const admin = createAdminClient();
  const { data: client, error } = await admin
    .from("clients")
    .insert({
      ...toRow(fields.data),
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

  const fields = readFields(formData);
  if (!fields.success) return { ok: false, error: fields.error.issues[0].message };

  const { error } = await createAdminClient().from("clients").update(toRow(fields.data)).eq("id", clientId);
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
