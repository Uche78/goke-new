import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSessionUser } from "@/lib/org/access";
import { getClientAccess, getClientResume } from "@/lib/org/clients";
import { getClientResumeText } from "@/lib/org/client-tools";
import { generateOptimizedResumeText } from "@/lib/ai/generate";
import type { ResumeOptimizationResult } from "@/types/ai";

export const maxDuration = 120;

/** Writes out the client's full optimized resume as a .txt download. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string; optId: string }> }) {
  try {
    const { id, optId } = await params;
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const ca = await getClientAccess(id, user.id);
    if (!ca || !/^[0-9a-f-]{36}$/i.test(optId)) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const { data: optimization } = await createAdminClient()
      .from("resume_optimizations")
      .select("job_title, result_json")
      .eq("id", optId)
      .eq("client_id", id)
      .maybeSingle();
    if (!optimization) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const [resume, originalResumeText] = await Promise.all([getClientResume(id), getClientResumeText(id)]);

    const text = await generateOptimizedResumeText({
      originalResumeText: originalResumeText ?? "",
      result: optimization.result_json as ResumeOptimizationResult,
      jobTitle: optimization.job_title,
    });
    if (!text) return NextResponse.json({ error: "Couldn't write the resume. Please try again." }, { status: 500 });

    const base = (resume?.file_name ?? "resume").replace(/\.(pdf|docx)$/i, "").replace(/[^\w.-]+/g, "_");
    return new Response(text, {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Disposition": `attachment; filename="optimized_${base}.txt"`,
      },
    });
  } catch (e) {
    console.error("org optimized resume download error:", e);
    return NextResponse.json({ error: "Download failed. Please try again." }, { status: 500 });
  }
}
