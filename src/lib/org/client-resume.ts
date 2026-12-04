import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { extractTextFromDocx, extractTextFromPDF } from "@/lib/pdf/parse-resume";
import { friendlyDbError } from "@/lib/org/errors";

// ─── Resume files ─────────────────────────────────────────────────────────────

export const RESUME_TYPES: Record<string, string> = {
  "application/pdf": "pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
};
export const MAX_RESUME_BYTES = 5 * 1024 * 1024;

export type ResumeFile = { file: File; buffer: ArrayBuffer; text: string; ext: string };

/** Validates and reads an uploaded resume. Returns null when no file was sent. */
export async function readResume(formData: FormData, field = "resume"): Promise<ResumeFile | null | { error: string }> {
  const file = formData.get(field);
  if (!(file instanceof File) || file.size === 0) return null;

  const ext = RESUME_TYPES[file.type];
  if (!ext) return { error: "Resume must be a PDF or DOCX file." };
  if (file.size > MAX_RESUME_BYTES) return { error: "Resume must be under 5 MB." };

  const buffer = await file.arrayBuffer();
  try {
    // the PDF parser may detach the buffer — parse a copy
    const copy = buffer.slice(0);
    const text = ext === "pdf" ? await extractTextFromPDF(copy) : await extractTextFromDocx(copy);
    return { file, buffer, text, ext };
  } catch {
    return { error: "Couldn't read that file. Make sure it's a valid PDF or DOCX." };
  }
}

/** Stores a client's resume, replacing any previous one. */
export async function saveClientResume(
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

