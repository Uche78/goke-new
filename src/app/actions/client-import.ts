"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { canManageMembers, getOrgAccessById, getSessionUser, isOrgWritable, type OrgAccess } from "@/lib/org/access";
import { clientFieldsSchema, clientFieldsToRow, type ClientFields } from "@/lib/org/client-fields";
import { MAX_IMPORT_ROWS, type RawImportRow } from "@/lib/org/csv-import";
import { friendlyDbError, type ActionResult } from "@/lib/org/errors";

export interface ImportRowResult {
  line: number;
  name: string;
  email: string | null;
  /** Why the row will be skipped; null when it will be imported */
  error: string | null;
}

export interface ImportPreview {
  rows: ImportRowResult[];
  validCount: number;
  /** Free active-client slots the target admin has */
  room: number;
  limit: number;
  adminName: string | null;
}

const FIELD_LABELS: Record<string, string> = {
  firstName: "First name",
  lastName: "Last name",
  email: "Email",
  phone: "Phone",
  countryOfOrigin: "Country of origin",
  currentLocation: "Current location",
  targetRole: "Target role",
  notes: "Notes",
};

type Analysis = ImportPreview & { valid: ClientFields[]; access: OrgAccess; adminId: string; userId: string };

/** Validates rows, finds duplicates (in the file and in the org) and checks the admin's capacity. */
async function analyzeImport(
  orgId: string,
  rawRows: RawImportRow[],
  assignedAdminId: string | null
): Promise<{ ok: true; analysis: Analysis } | { ok: false; error: string }> {
  const user = await getSessionUser();
  if (!user) return { ok: false, error: "You don't have permission to do that." };
  const access = await getOrgAccessById(orgId, user.id);
  if (!access) return { ok: false, error: "You don't have permission to do that." };
  if (!isOrgWritable(access)) return { ok: false, error: "This organization is suspended. Contact Goke to reactivate it." };

  if (!Array.isArray(rawRows) || rawRows.length === 0) return { ok: false, error: "There are no rows to import." };
  if (rawRows.length > MAX_IMPORT_ROWS) return { ok: false, error: `Import up to ${MAX_IMPORT_ROWS} clients at a time.` };

  // Admins import to themselves; owners, full-access admins and platform admins pick the admin
  let adminId: string;
  if (canManageMembers(access)) {
    if (assignedAdminId) adminId = assignedAdminId;
    else if (access.role === "admin") adminId = user.id;
    else return { ok: false, error: "Choose which admin these clients belong to." };
  } else if (access.role === "admin") adminId = user.id;
  else return { ok: false, error: "You don't have permission to do that." };

  const db = createAdminClient();
  const emails = rawRows
    .map((r) => (typeof r.email === "string" ? r.email.trim().toLowerCase() : ""))
    .filter((e) => e.length <= 200 && /^[^\s@",()]+@[^\s@",()]+$/.test(e));

  const [{ data: member }, { count: active }, existing] = await Promise.all([
    db
      .from("organization_members")
      .select("user_id")
      .eq("organization_id", orgId)
      .eq("user_id", adminId)
      .eq("role", "admin")
      .maybeSingle(),
    db
      .from("clients")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", orgId)
      .eq("assigned_admin_id", adminId)
      .eq("status", "active"),
    emails.length
      ? db.from("clients").select("email").eq("organization_id", orgId).in("email", Array.from(new Set(emails)))
      : Promise.resolve({ data: [] as { email: string }[] }),
  ]);
  if (!member) return { ok: false, error: "That person isn't an admin of this organization." };

  const { data: profile } = await db.from("profiles").select("first_name, last_name").eq("id", adminId).maybeSingle();
  const adminName = [profile?.first_name, profile?.last_name].filter(Boolean).join(" ") || null;

  const existingEmails = new Set((existing.data ?? []).map((c) => (c.email ?? "").toLowerCase()));
  const seenInFile = new Set<string>();
  const rows: ImportRowResult[] = [];
  const valid: ClientFields[] = [];

  for (const raw of rawRows) {
    const line = Number(raw.line) || 0;
    const parsed = clientFieldsSchema.safeParse({
      firstName: raw.firstName ?? "",
      lastName: raw.lastName,
      email: raw.email,
      phone: raw.phone,
      countryOfOrigin: raw.countryOfOrigin,
      currentLocation: raw.currentLocation,
      targetRole: raw.targetRole,
      notes: raw.notes,
    });
    const name = [raw.firstName, raw.lastName].filter(Boolean).join(" ").trim().slice(0, 120) || "(no name)";

    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const field = FIELD_LABELS[String(issue.path[0])] ?? String(issue.path[0]);
      rows.push({ line, name, email: raw.email || null, error: issue.code === "too_big" ? `${field} is too long` : issue.message });
      continue;
    }
    const email = parsed.data.email;
    if (email && existingEmails.has(email)) {
      rows.push({ line, name, email, error: "Already a client in your organization" });
      continue;
    }
    if (email && seenInFile.has(email)) {
      rows.push({ line, name, email, error: "Same email as an earlier row" });
      continue;
    }
    if (email) seenInFile.add(email);
    rows.push({ line, name, email, error: null });
    valid.push(parsed.data);
  }

  const limit = access.org.clients_per_admin_limit;
  return {
    ok: true,
    analysis: {
      rows,
      valid,
      validCount: valid.length,
      room: Math.max(limit - (active ?? 0), 0),
      limit,
      adminName,
      access,
      adminId,
      userId: user.id,
    },
  };
}

/** Checks an import without saving anything. */
export async function previewClientImport(
  orgId: string,
  rows: RawImportRow[],
  assignedAdminId: string | null
): Promise<ActionResult<ImportPreview>> {
  const result = await analyzeImport(orgId, rows, assignedAdminId);
  if (!result.ok) return result;
  const { rows: out, validCount, room, limit, adminName } = result.analysis;
  return { ok: true, data: { rows: out, validCount, room, limit, adminName } };
}

/**
 * Saves the valid rows in one insert: all of them are added or none are.
 * Rows with errors are skipped. Refuses if the admin doesn't have room.
 */
export async function importOrgClients(
  orgId: string,
  rows: RawImportRow[],
  assignedAdminId: string | null
): Promise<ActionResult<{ imported: number; skipped: number }>> {
  const result = await analyzeImport(orgId, rows, assignedAdminId);
  if (!result.ok) return result;
  const a = result.analysis;

  if (a.validCount === 0) return { ok: false, error: "None of the rows can be imported. Fix the errors and try again." };
  if (a.validCount > a.room) {
    return {
      ok: false,
      error: `${a.adminName ?? "That admin"} has room for ${a.room} more active client${a.room === 1 ? "" : "s"}, but the file has ${a.validCount}. Archive clients or split the file.`,
    };
  }

  const { error } = await createAdminClient()
    .from("clients")
    .insert(
      a.valid.map((v) => ({
        ...clientFieldsToRow(v),
        organization_id: orgId,
        assigned_admin_id: a.adminId,
        created_by: a.userId,
        source: "import",
      }))
    );
  if (error) {
    if (error.message?.includes("client_limit_reached")) {
      return { ok: false, error: "The admin ran out of room while importing. Nothing was saved. Refresh and try again." };
    }
    return { ok: false, error: friendlyDbError(error, "Couldn't import the clients. Nothing was saved.") };
  }

  const base = `/org/${a.access.org.slug}`;
  revalidatePath(`${base}/clients`);
  revalidatePath(base);
  return { ok: true, data: { imported: a.validCount, skipped: a.rows.length - a.validCount } };
}
