import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { extractResumeText } from "@/lib/pdf/parse-resume";
import {
  OPTIMIZATION_DOWNLOAD_COLUMNS,
  getOrCreateOptimizedResume,
  optimizedResumeResponse,
  type OptimizationForDownload,
} from "@/lib/optimized-resume";

export const maxDuration = 120;

/** Downloads the user's full optimized resume as .txt (generated once, then cached). */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const { data: optimization } = await supabase
      .from("resume_optimizations")
      .select(OPTIMIZATION_DOWNLOAD_COLUMNS)
      .eq("id", id)
      .eq("user_id", user.id)
      .maybeSingle<OptimizationForDownload>();
    if (!optimization) return NextResponse.json({ error: "Not found" }, { status: 404 });

    // Used for the file name, and as the source text for older optimizations
    // created before the source resume text was stored with them.
    const { data: latestResume } = await supabase
      .from("resumes")
      .select("storage_path, file_name")
      .eq("user_id", user.id)
      .order("uploaded_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    const result = await getOrCreateOptimizedResume(optimization, {
      rateLimitKey: `resume-download:user:${user.id}`,
      loadFallbackResumeText: async () => {
        if (!latestResume?.storage_path) return null;
        const { data: file } = await supabase.storage.from("resumes").download(latestResume.storage_path);
        if (!file) return null;
        try {
          return await extractResumeText(await file.arrayBuffer());
        } catch (e) {
          console.error("download-optimized-resume: could not read original resume:", e);
          return null;
        }
      },
    });
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });

    return optimizedResumeResponse(result.text, latestResume?.file_name);
  } catch (e) {
    console.error("download-optimized-resume error:", e);
    return NextResponse.json({ error: "Download failed. Please try again." }, { status: 500 });
  }
}
