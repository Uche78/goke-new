"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { canManageMembers, getOrgAccessById, getSessionUser, isOrgWritable, isPlatformAdmin } from "@/lib/org/access";
import { friendlyDbError, type ActionResult } from "@/lib/org/errors";

// ─── Helpers ──────────────────────────────────────────────────────────────────

async function assertPlatformAdmin() {
  const user = await getSessionUser();
  if (!user || !(await isPlatformAdmin(user.id))) return null;
  return user;
}

const FORBIDDEN = { ok: false as const, error: "You don't have permission to do that." };

/** Platform admins, and owners of an active org, can change the org's branding. */
async function assertCanEditBranding(orgId: string) {
  const user = await getSessionUser();
  if (!user || !z.uuid().safeParse(orgId).success) return null;
  const access = await getOrgAccessById(orgId, user.id);
  if (!access || !canManageMembers(access) || !isOrgWritable(access)) return null;
  return user;
}

function firstOfNextMonthUtc() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString();
}

const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2, "Slug must be at least 2 characters")
  .max(60)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use lowercase letters, numbers and single hyphens");

const brandColorSchema = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, "Use a hex colour like #2a5144")
  .nullable();

const orgSettingsSchema = z.object({
  name: z.string().trim().min(2, "Name is too short").max(120),
  slug: slugSchema,
  brandColor: brandColorSchema,
  adminSeatLimit: z.number().int().min(1).max(1000),
  clientsPerAdminLimit: z.number().int().min(1).max(1000),
  monthlyCreditAllowance: z.number().int().min(0).max(10_000_000),
});

export type OrgSettingsInput = z.infer<typeof orgSettingsSchema>;

// ─── Create ───────────────────────────────────────────────────────────────────

export async function createOrganization(input: OrgSettingsInput): Promise<ActionResult<{ id: string }>> {
  const user = await assertPlatformAdmin();
  if (!user) return FORBIDDEN;

  const parsed = orgSettingsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const v = parsed.data;

  const admin = createAdminClient();
  const { data: org, error } = await admin
    .from("organizations")
    .insert({
      name: v.name,
      slug: v.slug,
      brand_color: v.brandColor,
      admin_seat_limit: v.adminSeatLimit,
      clients_per_admin_limit: v.clientsPerAdminLimit,
      monthly_credit_allowance: v.monthlyCreditAllowance,
      credit_balance: v.monthlyCreditAllowance,
      credits_reset_at: firstOfNextMonthUtc(),
    })
    .select("id")
    .single();

  if (error || !org) {
    if (error?.code === "23505") return { ok: false, error: "That slug is already taken." };
    return { ok: false, error: friendlyDbError(error, "Couldn't create the organization.") };
  }

  await admin.from("org_credit_ledger").insert({
    organization_id: org.id,
    amount: v.monthlyCreditAllowance,
    balance_after: v.monthlyCreditAllowance,
    type: "monthly_reset",
    actor_id: user.id,
    note: "Initial monthly allowance",
  });

  revalidatePath("/platform");
  return { ok: true, data: { id: org.id } };
}

// ─── Update settings ──────────────────────────────────────────────────────────

const updateSchema = orgSettingsSchema.extend({
  status: z.enum(["active", "suspended"]),
});

export type OrgUpdateInput = z.infer<typeof updateSchema>;

export async function updateOrganization(orgId: string, input: OrgUpdateInput): Promise<ActionResult> {
  const user = await assertPlatformAdmin();
  if (!user) return FORBIDDEN;

  const parsed = updateSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const v = parsed.data;

  const admin = createAdminClient();

  const { count: adminCount } = await admin
    .from("organization_members")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", orgId)
    .eq("role", "admin");

  if ((adminCount ?? 0) > v.adminSeatLimit) {
    return {
      ok: false,
      error: `This organization already has ${adminCount} admins. Remove some before lowering the seat limit below that.`,
    };
  }

  const { data: before } = await admin.from("organizations").select("slug").eq("id", orgId).single();

  const { error } = await admin
    .from("organizations")
    .update({
      name: v.name,
      slug: v.slug,
      brand_color: v.brandColor,
      admin_seat_limit: v.adminSeatLimit,
      clients_per_admin_limit: v.clientsPerAdminLimit,
      monthly_credit_allowance: v.monthlyCreditAllowance,
      status: v.status,
    })
    .eq("id", orgId);

  if (error) {
    if (error.code === "23505") return { ok: false, error: "That slug is already taken." };
    return { ok: false, error: friendlyDbError(error, "Couldn't save the organization.") };
  }

  revalidatePath("/platform");
  revalidatePath(`/platform/orgs/${orgId}`);
  if (before?.slug) revalidatePath(`/org/${before.slug}`, "layout");
  revalidatePath(`/org/${v.slug}`, "layout");
  return { ok: true, data: null };
}

// ─── Logo ─────────────────────────────────────────────────────────────────────

const LOGO_TYPES: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};
const MAX_LOGO_BYTES = 1024 * 1024;

export async function uploadOrgLogo(orgId: string, formData: FormData): Promise<ActionResult<{ url: string }>> {
  const user = await assertCanEditBranding(orgId);
  if (!user) return FORBIDDEN;

  const file = formData.get("logo");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Choose an image to upload." };
  const ext = LOGO_TYPES[file.type];
  if (!ext) return { ok: false, error: "Logo must be a PNG, JPG or WebP image." };
  if (file.size > MAX_LOGO_BYTES) return { ok: false, error: "Logo must be 1 MB or smaller." };

  const admin = createAdminClient();
  const path = `${orgId}/logo-${Date.now()}.${ext}`;
  const { error: uploadError } = await admin.storage
    .from("org-logos")
    .upload(path, Buffer.from(await file.arrayBuffer()), { contentType: file.type, upsert: false });

  if (uploadError) {
    console.error("Logo upload error:", uploadError);
    return { ok: false, error: "Couldn't upload the logo." };
  }

  const {
    data: { publicUrl },
  } = admin.storage.from("org-logos").getPublicUrl(path);

  const { data: org, error } = await admin
    .from("organizations")
    .update({ logo_url: publicUrl })
    .eq("id", orgId)
    .select("slug")
    .single();

  if (error) return { ok: false, error: friendlyDbError(error, "Couldn't save the logo.") };

  // Remove previous logos for this org (best effort)
  const { data: files } = await admin.storage.from("org-logos").list(orgId);
  const stale = (files ?? []).map((f) => `${orgId}/${f.name}`).filter((p) => p !== path);
  if (stale.length) await admin.storage.from("org-logos").remove(stale);

  revalidatePath(`/platform/orgs/${orgId}`);
  if (org?.slug) revalidatePath(`/org/${org.slug}`, "layout");
  revalidatePath("/platform");
  return { ok: true, data: { url: publicUrl } };
}

export async function removeOrgLogo(orgId: string): Promise<ActionResult> {
  const user = await assertCanEditBranding(orgId);
  if (!user) return FORBIDDEN;

  const admin = createAdminClient();
  const { data: org, error } = await admin
    .from("organizations")
    .update({ logo_url: null })
    .eq("id", orgId)
    .select("slug")
    .single();
  if (error) return { ok: false, error: friendlyDbError(error, "Couldn't remove the logo.") };

  const { data: files } = await admin.storage.from("org-logos").list(orgId);
  if (files?.length) await admin.storage.from("org-logos").remove(files.map((f) => `${orgId}/${f.name}`));

  revalidatePath(`/platform/orgs/${orgId}`);
  if (org?.slug) revalidatePath(`/org/${org.slug}`, "layout");
  revalidatePath("/platform");
  return { ok: true, data: null };
}

// ─── Credits ──────────────────────────────────────────────────────────────────

const adjustSchema = z.object({
  amount: z
    .number()
    .int("Use a whole number")
    .refine((n) => n !== 0, "Amount can't be zero")
    .refine((n) => Math.abs(n) <= 10_000_000, "Amount is too large"),
  note: z.string().trim().max(300).optional(),
});

export async function adjustOrgCredits(
  orgId: string,
  input: { amount: number; note?: string }
): Promise<ActionResult<{ balance: number }>> {
  const user = await assertPlatformAdmin();
  if (!user) return FORBIDDEN;

  const parsed = adjustSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const { amount, note } = parsed.data;

  const { data, error } = await createAdminClient().rpc("org_adjust_credits", {
    p_org: orgId,
    p_amount: amount,
    p_type: amount > 0 ? "top_up" : "adjustment",
    p_actor: user.id,
    p_note: note || null,
  });

  if (error) return { ok: false, error: friendlyDbError(error, "Couldn't adjust credits.") };

  revalidatePath(`/platform/orgs/${orgId}`);
  revalidatePath("/platform");
  return { ok: true, data: { balance: data as number } };
}

// ─── Branding (owners and platform admins) ────────────────────────────────────

const brandingSchema = z.object({
  name: z.string().trim().min(2, "Name is too short").max(120),
  brandColor: brandColorSchema,
});

/** Name and colour only. Slug, limits and credits stay with Goke. */
export async function updateOrgBranding(
  orgId: string,
  input: { name: string; brandColor: string | null }
): Promise<ActionResult> {
  const user = await assertCanEditBranding(orgId);
  if (!user) return FORBIDDEN;

  const parsed = brandingSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };

  const { data: org, error } = await createAdminClient()
    .from("organizations")
    .update({ name: parsed.data.name, brand_color: parsed.data.brandColor })
    .eq("id", orgId)
    .select("slug")
    .single();
  if (error) return { ok: false, error: friendlyDbError(error, "Couldn't save the changes.") };

  revalidatePath("/platform");
  revalidatePath(`/platform/orgs/${orgId}`);
  if (org?.slug) revalidatePath(`/org/${org.slug}`, "layout");
  return { ok: true, data: null };
}
