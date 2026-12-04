import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { anthropic, AI_MODEL } from "@/lib/ai/client";
import { checkAndDeductCredits, refundCharge, type CreditTool } from "@/lib/credits";
import { buildCareerPlanPrompt } from "@/lib/ai/prompts/career-plan";
import { z } from "zod";
import type { CareerAnalysisResult } from "@/types/ai";

export const maxDuration = 120;

const bodySchema = z.object({
  analysisId: z.uuid(),
  pathIndex: z.int().min(0).max(2),
  timeframe: z.enum(["1mo", "3mo", "6mo"]),
});

function parsePlan(text: string): Record<string, unknown> {
  try {
    return JSON.parse(text.replace(/\u0000/g, ""));
  } catch {
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error("No JSON found in career plan response");
    return JSON.parse(jsonMatch[0].replace(/\\u0000/g, "").replace(/\u0000/g, ""));
  }
}

/**
 * Order matters (GQ-011/012): cache → the analysis must exist, belong to the
 * user and contain the chosen path → THEN charge → AI → save. Anything that
 * fails after the charge refunds it.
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

    const { analysisId, pathIndex, timeframe } = parsed.data;

    // Cached plans are free
    const { data: existing } = await supabase
      .from("career_plans")
      .select("id, plan_json, completed_tasks")
      .eq("user_id", user.id)
      .eq("analysis_id", analysisId)
      .eq("path_index", pathIndex)
      .eq("timeframe", timeframe)
      .limit(1)
      .maybeSingle();

    if (existing) {
      return NextResponse.json({
        id: existing.id,
        plan: existing.plan_json,
        completedTasks: existing.completed_tasks ?? [],
      });
    }

    // The analysis must be the user's and contain the chosen path — before charging
    const { data: analysis } = await supabase
      .from("career_analyses")
      .select("analysis_json, resume_text, country")
      .eq("id", analysisId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (!analysis) {
      return NextResponse.json({ error: "Analysis not found" }, { status: 404 });
    }

    const path = (analysis.analysis_json as CareerAnalysisResult | null)?.paths?.[pathIndex];
    if (!path) {
      return NextResponse.json({ error: "Career path not found" }, { status: 404 });
    }

    const toolKey = `career_plan_${timeframe}` as CreditTool;
    const adminSupabase = createAdminClient();
    const creditResult = await checkAndDeductCredits(user.id, toolKey, adminSupabase);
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

      const response = await anthropic.messages.create({
        model: AI_MODEL,
        max_tokens: 4096,
        temperature: 0.3,
        messages: [
          {
            role: "user",
            content: buildCareerPlanPrompt({
              firstName: profile?.first_name ?? "there",
              pathName: path.name,
              pathReasoning: path.reasoning,
              timeframe,
              country: analysis.country,
              resumeSummary: (analysis.resume_text ?? "").slice(0, 2000),
            }),
          },
        ],
      });

      const text = response.content[0]?.type === "text" ? response.content[0].text : "";
      if (!text) throw new Error("Empty response from AI");

      const planJson = parsePlan(text);
      const milestones = planJson.milestones as unknown[] | undefined;
      if (!milestones?.length) throw new Error("Plan has no milestones");

      const { data: inserted, error: insertErr } = await adminSupabase
        .from("career_plans")
        .insert({
          user_id: user.id,
          analysis_id: analysisId,
          path_index: pathIndex,
          timeframe,
          plan_json: planJson,
        })
        .select("id")
        .single();
      // Not saved means the next visit would charge again, so treat it as a failure.
      if (insertErr || !inserted) throw insertErr ?? new Error("career_plans insert returned no row");

      return NextResponse.json({ id: inserted.id, plan: planJson, completedTasks: [] });
    } catch (e) {
      console.error("career-plan failed after charging; refunding:", e);
      await refundCharge(user.id, toolKey, creditResult.usedFreeTier, adminSupabase);
      return NextResponse.json(
        { error: "We couldn't generate your career plan. You haven't been charged — please try again." },
        { status: 502 }
      );
    }
  } catch (e) {
    console.error("career-plan POST error:", e);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
