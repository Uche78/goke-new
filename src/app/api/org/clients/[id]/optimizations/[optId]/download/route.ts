import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSessionUser } from "@/lib/org/access";
import { getClientAccess, getClientResume } from "@/lib/org/clients";
import { getClientResumeText } from "@/lib/org/client-tools";
import {
  OPTIMIZATION_DOWNLOAD_COLUMNS,
  getOrCreateOptimizedResume,
  optimizedResumeResponse,
  type OptimizationForDownload,
} from "@/lib/optimized-resume";

export const maxDuration = 120;

/** Writes out the client's full optimized resume as a .txt download (generated once, then cached). */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string; optId: string }> }) {
  try {
    const { id, optId } = await params;
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const ca = await getClientAccess(id, user.id);
    if (!ca || !/^[0-9a-f-]{36}$/i.test(optId)) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const { data: optimization } = await createAdminClient()
      .from("resume_optimizations")
      .select(OPTIMIZATION_DOWNLOAD_COLUMNS)
      .eq("id", optId)
      .eq("client_id", id)
      .maybeSingle<OptimizationForDownload>();
    if (!optimization) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const [resume, result] = await Promise.all([
      getClientResume(id),
      getOrCreateOptimizedResume(optimization, {
        rateLimitKey: `resume-download:user:${user.id}`,
        loadFallbackResumeText: () => getClientResumeText(id),
      }),
    ]);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });

    return optimizedResumeResponse(result.text, resume?.file_name);
  } catch (e) {
    console.error("org optimized resume download error:", e);
    return NextResponse.json({ error: "Download failed. Please try again." }, { status: 500 });
  }
}
