import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { authorizeClientRun, getClientResumeText, runPaidClientTool } from "@/lib/org/client-tools";
import { generateCareerAnalysis } from "@/lib/ai/generate";

export const maxDuration = 120;

const bodySchema = z.object({
  stage: z.enum(["early", "mid", "late"]),
  subStage: z.string().min(1).max(50),
  country: z.string().min(2).max(100),
});

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const auth = await authorizeClientRun(id);
    if (!auth.ok) return auth.response;
    const { ctx } = auth;

    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
    const { stage, subStage, country } = parsed.data;

    const db = createAdminClient();
    const { data: existing } = await db
      .from("career_analyses")
      .select("id")
      .eq("client_id", ctx.client.id)
      .eq("stage", stage)
      .eq("sub_stage", subStage)
      .eq("country", country)
      .limit(1)
      .maybeSingle();
    if (existing) return NextResponse.json({ error: "duplicate", existingId: existing.id }, { status: 409 });

    const resumeText = await getClientResumeText(ctx.client.id);
    if (!resumeText || resumeText.length < 50) {
      return NextResponse.json(
        { error: "Upload a resume for this client first. We couldn't read any text from the current one." },
        { status: 400 }
      );
    }

    return runPaidClientTool(
      ctx,
      "career_analysis",
      async () => {
        const analysis = await generateCareerAnalysis({
          firstName: ctx.client.first_name,
          stage,
          subStage,
          country,
          resumeText,
        });
        const { data, error } = await db
          .from("career_analyses")
          .insert({
            user_id: ctx.userId,
            client_id: ctx.client.id,
            organization_id: ctx.org.id,
            stage,
            sub_stage: subStage,
            country,
            resume_text: resumeText.slice(0, 10000),
            analysis_json: analysis,
          })
          .select("id")
          .single();
        if (error || !data) throw new Error(`career_analyses insert failed: ${error?.message}`);
        return data.id as string;
      },
      (analysisId) => ({ analysisId })
    );
  } catch (e) {
    console.error("org career-analysis POST error:", e);
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
  }
}
