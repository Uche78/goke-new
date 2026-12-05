import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { generateOptimizedResumeText } from "@/lib/ai/generate";
import { rateLimit } from "@/lib/rate-limit";
import type { ResumeOptimizationResult } from "@/types/ai";

/** The columns the download routes need from resume_optimizations. */
export const OPTIMIZATION_DOWNLOAD_COLUMNS =
  "id, job_title, result_json, source_resume_text, optimized_resume_text";

export interface OptimizationForDownload {
  id: string;
  job_title: string;
  result_json: unknown;
  source_resume_text: string | null;
  optimized_resume_text: string | null;
}

export type OptimizedResumeResult =
  | { ok: true; text: string; cached: boolean }
  | { ok: false; status: number; error: string };

// Only generating costs an AI call; serving a cached copy is unlimited.
const GENERATIONS_PER_HOUR = 10;

/**
 * Returns the full downloadable resume for an optimization (GQ-013/014).
 *
 * The first download generates it with the AI — from the resume text the
 * optimization was based on, falling back to `loadFallbackResumeText` for rows
 * created before that was stored — and saves it. Every later download serves
 * the saved copy with no AI call. Generation is rate limited per `rateLimitKey`.
 */
export async function getOrCreateOptimizedResume(
  optimization: OptimizationForDownload,
  {
    rateLimitKey,
    loadFallbackResumeText,
  }: { rateLimitKey: string; loadFallbackResumeText: () => Promise<string | null> }
): Promise<OptimizedResumeResult> {
  if (optimization.optimized_resume_text) {
    return { ok: true, text: optimization.optimized_resume_text, cached: true };
  }

  const result = optimization.result_json as ResumeOptimizationResult | null;
  if (!Array.isArray(result?.optimized_sections) || result.optimized_sections.length === 0) {
    return {
      ok: false,
      status: 422,
      error: "This optimization has no content to download. Please run the optimization again.",
    };
  }

  if (!(await rateLimit(rateLimitKey, 60 * 60, GENERATIONS_PER_HOUR))) {
    return {
      ok: false,
      status: 429,
      error: "Too many downloads generated in the last hour. Please try again later.",
    };
  }

  const originalResumeText = optimization.source_resume_text ?? (await loadFallbackResumeText()) ?? "";

  let text = "";
  try {
    text = await generateOptimizedResumeText({
      originalResumeText,
      result,
      jobTitle: optimization.job_title,
    });
  } catch (e) {
    console.error(`optimized resume generation failed for ${optimization.id}:`, e);
  }
  if (!text) {
    return { ok: false, status: 502, error: "We couldn't write your resume just now. Please try again." };
  }

  // Save it; if two downloads raced, the first saved copy wins for later downloads.
  const { error } = await createAdminClient()
    .from("resume_optimizations")
    .update({ optimized_resume_text: text, optimized_resume_generated_at: new Date().toISOString() })
    .eq("id", optimization.id)
    .is("optimized_resume_text", null);
  if (error) console.error(`could not cache optimized resume ${optimization.id}:`, error);

  return { ok: true, text, cached: false };
}

/** "optimized_<original name>.txt", safe to put in a Content-Disposition header. */
export function optimizedResumeFileName(originalFileName: string | null | undefined): string {
  const base = (originalFileName ?? "resume")
    .replace(/\.(pdf|docx)$/i, "")
    .replace(/[^\w.-]+/g, "_")
    .slice(0, 100);
  return `optimized_${base || "resume"}.txt`;
}

export function optimizedResumeResponse(text: string, originalFileName: string | null | undefined): Response {
  return new Response(text, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Content-Disposition": `attachment; filename="${optimizedResumeFileName(originalFileName)}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
