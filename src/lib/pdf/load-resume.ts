import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { extractResumeText } from "@/lib/pdf/parse-resume";

export type LoadedResume =
  | { ok: true; text: string }
  | { ok: false; status: number; error: string };

const MIN_RESUME_CHARS = 50;

/**
 * Resolve the resume text a paid tool will use, BEFORE any credits are taken.
 *
 * Order: pasted text → the given storage path → (optionally) the user's latest
 * upload. Downloads use the caller's own session, so storage RLS limits them
 * to the user's own folder. Stored files are read by content (PDF or DOCX),
 * whatever their name.
 */
export async function loadResumeText(
  supabase: SupabaseClient,
  userId: string,
  input: { resumeText?: string; resumeStoragePath?: string },
  { fallbackToLatest = true }: { fallbackToLatest?: boolean } = {}
): Promise<LoadedResume> {
  let text = input.resumeText?.trim() ?? "";

  if (!text) {
    let path = input.resumeStoragePath ?? null;
    if (!path && fallbackToLatest) {
      const { data } = await supabase
        .from("resumes")
        .select("storage_path")
        .eq("user_id", userId)
        .order("uploaded_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      path = data?.storage_path ?? null;
    }

    if (path) {
      const { data: file, error } = await supabase.storage.from("resumes").download(path);
      if (error || !file) {
        return { ok: false, status: 400, error: "Could not access your resume file. Please upload it again." };
      }
      try {
        text = await extractResumeText(await file.arrayBuffer());
      } catch {
        return {
          ok: false,
          status: 400,
          error: "We couldn't read your resume file. Please upload it again as a PDF or DOCX.",
        };
      }
    }
  }

  if (text.length < MIN_RESUME_CHARS) {
    return { ok: false, status: 400, error: "No resume content available. Please upload or paste your resume." };
  }
  return { ok: true, text };
}
