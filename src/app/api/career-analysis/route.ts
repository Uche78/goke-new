import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { anthropic, AI_MODEL, MAX_TOKENS } from "@/lib/ai/client";
import { checkAndDeductCredits, refundCharge } from "@/lib/credits";
import { buildCareerAnalysisPrompt } from "@/lib/ai/prompts/career-analysis";
import { loadResumeText } from "@/lib/pdf/load-resume";
import { z } from "zod";

const bodySchema = z.object({
  resumeStoragePath: z.string().max(500).optional(),
  resumeText: z.string().max(100_000).optional(),
  stage: z.enum(["early", "mid", "late"]),
  subStage: z.string().min(1).max(100),
  country: z.string().min(1).max(100),
});

export const maxDuration = 120;

function parseAnalysis(fullText: string): Record<string, unknown> {
  try {
    return JSON.parse(fullText.replace(/\u0000/g, ""));
  } catch {
    // Fallback: extract the JSON object (handles markdown fences)
    const jsonMatch = fullText.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error("No JSON found in career analysis response");
    return JSON.parse(jsonMatch[0].replace(/\\u0000/g, "").replace(/\u0000/g, ""));
  }
}

/**
 * Order matters (GQ-012): validate → load resume → duplicate check → charge →
 * AI → save. Anything that fails after the charge refunds it.
 */
export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const json = await request.json().catch(() => null);
    const parsed = bodySchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid input" }, { status: 400 });
    }

    const { stage, subStage, country } = parsed.data;

    // Only the resume the user chose (no fallback to their latest upload)
    const resume = await loadResumeText(supabase, user.id, parsed.data, { fallbackToLatest: false });
    if (!resume.ok) return NextResponse.json({ error: resume.error }, { status: resume.status });
    const resumeText = resume.text;

    // Check for duplicate: same stage + sub_stage + country
    const { data: existing } = await supabase
      .from("career_analyses")
      .select("id")
      .eq("user_id", user.id)
      .eq("stage", stage)
      .eq("sub_stage", subStage)
      .eq("country", country)
      .limit(1)
      .maybeSingle();

    if (existing) {
      return NextResponse.json({ error: "duplicate", existingId: existing.id }, { status: 409 });
    }

    const adminSupabase = createAdminClient();
    const creditResult = await checkAndDeductCredits(user.id, "career_analysis", adminSupabase);
    if (!creditResult.ok) {
      return NextResponse.json(
        { error: "insufficient_credits", required: creditResult.required, balance: creditResult.balance },
        { status: 402 }
      );
    }

    try {
      const { data: profile } = await supabase
        .from("profiles")
        .select("first_name")
        .eq("id", user.id)
        .single();

      // Non-streaming — the results page is server-rendered anyway
      const analysisResponse = await anthropic.messages.create({
        model: AI_MODEL,
        max_tokens: MAX_TOKENS,
        temperature: 0.4,
        messages: [
          {
            role: "user",
            content: buildCareerAnalysisPrompt({
              firstName: profile?.first_name ?? "there",
              stage,
              subStage,
              country,
              resumeData: resumeText.slice(0, 3000),
            }),
          },
        ],
      });

      const fullText = analysisResponse.content[0]?.type === "text" ? analysisResponse.content[0].text : "";
      const analysisJson = parseAnalysis(fullText);
      // The results page and career plans need at least one path
      const paths = analysisJson.paths;
      if (!Array.isArray(paths) || paths.length === 0) throw new Error("Analysis has no career paths");

      const { data: analysis, error: dbErr } = await adminSupabase
        .from("career_analyses")
        .insert({
          user_id: user.id,
          stage,
          sub_stage: subStage,
          country,
          resume_text: resumeText.replace(/\u0000/g, "").slice(0, 10000),
          analysis_json: analysisJson,
        })
        .select("id")
        .single();
      if (dbErr || !analysis) throw dbErr ?? new Error("career_analyses insert returned no row");

      return NextResponse.json({ analysisId: analysis.id });
    } catch (e) {
      console.error("career-analysis failed after charging; refunding:", e);
      await refundCharge(user.id, "career_analysis", creditResult.usedFreeTier, adminSupabase);
      return NextResponse.json(
        { error: "We couldn't generate your career analysis. You haven't been charged — please try again." },
        { status: 502 }
      );
    }
  } catch (e) {
    console.error("career-analysis POST error:", e);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
