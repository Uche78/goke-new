"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { canManageMembers, getOrgAccessById, getSessionUser, isOrgWritable } from "@/lib/org/access";
import { generateInviteToken, getSiteOrigin } from "@/lib/org/invites";
import { DEFAULT_INTAKE_TTL_DAYS, INTAKE_TTL_OPTIONS, lookupIntakeLink } from "@/lib/org/intake";
import { clientFieldsToRow, readClientFields } from "@/lib/org/client-fields";
import { readResume, saveClientResume } from "@/lib/org/client-resume";
import { escapeHtml, sendOrgEmail } from "@/lib/org/email";
import { hashedClientIp, rateLimit } from "@/lib/rate-limit";
import { friendlyDbError, type ActionResult } from "@/lib/org/errors";

const FORBIDDEN = { ok: false as const, error: "You don't have permission to do that." };
const SUSPENDED = { ok: false as const, error: "This organization is suspended. Contact Goke to reactivate it." };

// ─── Create (admins for themselves; owners for any admin) ─────────────────────

const createSchema = z.object({
  recipientName: z.string().trim().max(120).optional().transform((v) => v || null),
  recipientEmail: z
    .string()
    .trim()
    .toLowerCase()
    .max(200)
    .optional()
    .transform((v) => v || null)
    .refine((v) => v === null || z.email().safeParse(v).success, "Enter a valid email"),
  expiresInDays: z.coerce
    .number()
    .refine((n) => (INTAKE_TTL_OPTIONS as readonly number[]).includes(n), "Choose how long the link lasts")
    .default(DEFAULT_INTAKE_TTL_DAYS),
  adminId: z.string().optional(),
});

export async function createIntakeLink(
  orgId: string,
  input: { recipientName?: string; recipientEmail?: string; expiresInDays?: number; adminId?: string }
): Promise<ActionResult<{ url: string; emailed: boolean | null }>> {
  const user = await getSessionUser();
  if (!user) return FORBIDDEN;
  const access = await getOrgAccessById(orgId, user.id);
  if (!access) return FORBIDDEN;
  if (!isOrgWritable(access)) return SUSPENDED;

  const parsed = createSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const v = parsed.data;

  let adminId: string;
  if (canManageMembers(access)) {
    if (v.adminId) adminId = v.adminId;
    else if (access.role === "admin") adminId = user.id;
    else return { ok: false, error: "Choose which admin new clients will belong to." };
  } else if (access.role === "admin") adminId = user.id;
  else return FORBIDDEN;

  const db = createAdminClient();
  const { data: member } = await db
    .from("organization_members")
    .select("user_id")
    .eq("organization_id", orgId)
    .eq("user_id", adminId)
    .eq("role", "admin")
    .maybeSingle();
  if (!member) return { ok: false, error: "That person isn't an admin of this organization." };

  const { token, tokenHash } = generateInviteToken();
  const expiresAt = new Date(Date.now() + v.expiresInDays * 24 * 60 * 60 * 1000);
  const { error } = await db.from("client_intake_links").insert({
    organization_id: orgId,
    admin_id: adminId,
    token_hash: tokenHash,
    recipient_name: v.recipientName,
    recipient_email: v.recipientEmail,
    expires_at: expiresAt.toISOString(),
    created_by: user.id,
  });
  if (error) return { ok: false, error: friendlyDbError(error, "Couldn't create the link.") };

  const url = `${await getSiteOrigin()}/intake/${token}`;

  let emailed: boolean | null = null;
  if (v.recipientEmail) {
    // Replies go to the admin the client will work with
    const replyTo =
      adminId === user.id ? user.email : (await db.auth.admin.getUserById(adminId)).data.user?.email ?? user.email;
    const org = access.org;
    emailed = await sendOrgEmail({
      to: v.recipientEmail,
      org,
      subject: `${org.name} has invited you to share your details`,
      paragraphs: [
        v.recipientName ? `Hi ${escapeHtml(v.recipientName)},` : "Hi,",
        `<strong>${escapeHtml(org.name)}</strong> would like to help you with your job search. Please fill in a short form with your details and, if you have one, your resume.`,
        "It takes about five minutes. You don't need to create an account.",
      ],
      button: { label: "Fill in the form", url },
      replyTo,
      footnote: `This link can be used once and expires on ${expiresAt.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}.`,
    });
  }

  revalidatePath(`/org/${access.org.slug}/intake`);
  return { ok: true, data: { url, emailed } };
}

export async function revokeIntakeLink(linkId: string): Promise<ActionResult> {
  const user = await getSessionUser();
  if (!user || !z.uuid().safeParse(linkId).success) return FORBIDDEN;

  const db = createAdminClient();
  const { data: link } = await db
    .from("client_intake_links")
    .select("id, organization_id, admin_id, used_at, revoked_at")
    .eq("id", linkId)
    .maybeSingle();
  if (!link) return FORBIDDEN;

  const access = await getOrgAccessById(link.organization_id, user.id);
  if (!access) return FORBIDDEN;
  if (!canManageMembers(access) && !(access.role === "admin" && link.admin_id === user.id)) return FORBIDDEN;
  if (link.used_at) return { ok: false, error: "That link has already been used." };
  if (link.revoked_at) return { ok: true, data: null };

  const { error } = await db
    .from("client_intake_links")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", linkId)
    .is("used_at", null);
  if (error) return { ok: false, error: friendlyDbError(error, "Couldn't cancel the link.") };

  revalidatePath(`/org/${access.org.slug}/intake`);
  return { ok: true, data: null };
}

// ─── Public submission (no account) ───────────────────────────────────────────

const UNAVAILABLE = "This organization isn't accepting new clients through this link right now. Please contact them directly.";

export async function submitIntake(token: string, formData: FormData): Promise<ActionResult<{ orgName: string }>> {
  // Bots fill every field; people never see this one
  const honeypot = formData.get("website");
  if (typeof honeypot === "string" && honeypot.trim() !== "") {
    return { ok: true, data: { orgName: "" } };
  }

  const ip = await hashedClientIp();
  const [ipOk, tokenOk] = await Promise.all([
    rateLimit(`intake:ip:${ip}`, 60 * 60, 20),
    rateLimit(`intake:token:${token.slice(0, 64)}`, 60 * 60, 10),
  ]);
  if (!ipOk || !tokenOk) return { ok: false, error: "Too many attempts. Please wait a while and try again." };

  if (formData.get("consent") !== "on") {
    return { ok: false, error: "Please confirm you agree to share your details." };
  }

  const lookup = await lookupIntakeLink(token);
  if (lookup.state === "invalid") return { ok: false, error: "This link isn't valid. Ask for a new one." };
  if (lookup.state === "used") return { ok: false, error: "This link has already been used." };
  if (lookup.state === "expired" || lookup.state === "revoked") {
    return { ok: false, error: "This link has expired. Ask for a new one." };
  }
  if (lookup.state === "unavailable") return { ok: false, error: UNAVAILABLE };
  const { link, org } = lookup;

  // The public form has no notes field
  formData.delete("notes");
  const fields = readClientFields(formData);
  if (!fields.success) return { ok: false, error: fields.error.issues[0].message };

  const resume = await readResume(formData);
  if (resume && "error" in resume) return { ok: false, error: resume.error };

  const db = createAdminClient();

  // Claim the link first so it can only be used once, even with two submits at once
  const { data: claimed } = await db
    .from("client_intake_links")
    .update({ used_at: new Date().toISOString() })
    .eq("id", link.id)
    .is("used_at", null)
    .is("revoked_at", null)
    .gt("expires_at", new Date().toISOString())
    .select("id")
    .maybeSingle();
  if (!claimed) return { ok: false, error: "This link has already been used." };

  const release = () => db.from("client_intake_links").update({ used_at: null }).eq("id", link.id);

  const { data: client, error } = await db
    .from("clients")
    .insert({
      ...clientFieldsToRow(fields.data),
      notes: null,
      organization_id: org.id,
      assigned_admin_id: link.admin_id,
      created_by: null,
      source: "intake",
    })
    .select("id")
    .single();
  if (error || !client) {
    await release();
    if (error?.message?.includes("client_limit_reached") || error?.message?.includes("assigned_admin_not_member")) {
      return { ok: false, error: UNAVAILABLE };
    }
    console.error("Intake client insert failed:", error);
    return { ok: false, error: "Something went wrong saving your details. Please try again." };
  }

  await db.from("client_intake_links").update({ client_id: client.id }).eq("id", link.id);

  let resumeProblem: string | null = null;
  if (resume) resumeProblem = await saveClientResume(resume, client.id, org.id, link.admin_id);
  if (resumeProblem) console.error("Intake resume save failed:", { clientId: client.id, resumeProblem });

  // Let the admin know (best effort)
  const { data: adminUser } = await db.auth.admin.getUserById(link.admin_id);
  if (adminUser.user?.email) {
    const name = [fields.data.firstName, fields.data.lastName].filter(Boolean).join(" ");
    const url = `${await getSiteOrigin()}/org/${org.slug}/clients/${client.id}`;
    await sendOrgEmail({
      to: adminUser.user.email,
      org,
      subject: `${name} filled in your intake form`,
      paragraphs: [
        `<strong>${escapeHtml(name)}</strong> has filled in your intake form and is now in your client list.`,
        resume
          ? resumeProblem
            ? "They uploaded a resume, but it couldn't be saved. Please ask them for it again."
            : "Their resume is attached to their profile."
          : "They didn't upload a resume. You'll need one before running tools for them.",
      ],
      button: { label: "Open their profile", url },
    });
  }

  revalidatePath(`/org/${org.slug}/clients`);
  revalidatePath(`/org/${org.slug}/intake`);
  revalidatePath(`/org/${org.slug}`);
  return { ok: true, data: { orgName: org.name } };
}
