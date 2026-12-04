import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { anthropic, AI_MODEL } from "@/lib/ai/client";
import { checkAndDeductCredits, refundCharge } from "@/lib/credits";
import { buildInterviewPrepPrompt } from "@/lib/ai/prompts/interview-prep";
import { loadResumeText } from "@/lib/pdf/load-resume";
import { z } from "zod";

// Up to 16k output tokens: real runs have taken ~156s.
export const maxDuration = 300;

const bodySchema = z.object({
  jobTitle: z.string().min(1).max(200),
  company: z.string().min(1).max(200),
  jobDescription: z.string().min(50).max(30_000),
  resumeText: z.string().max(100_000).optional(),
  resumeStoragePath: z.string().max(500).optional(),
});

/**
 * Order matters (GQ-010/012): validate and load everything the user could get
 * wrong, THEN charge, THEN do the paid work. Anything that fails after the
 * charge refunds it.
 */
export async function POST(request: Request) {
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
  const { jobTitle, company, jobDescription } = parsed.data;

  const resume = await loadResumeText(supabase, user.id, parsed.data);
  if (!resume.ok) return NextResponse.json({ error: resume.error }, { status: resume.status });

  const adminSupabase = createAdminClient();
  const creditResult = await checkAndDeductCredits(user.id, "interview_prep", adminSupabase);
  if (!creditResult.ok) {
    return NextResponse.json(
      { error: "insufficient_credits", required: creditResult.required, balance: creditResult.balance },
      { status: 402 }
    );
  }

  try {
    const response = await anthropic.messages.create({
      model: AI_MODEL,
      max_tokens: 16000,
      messages: [
        {
          role: "user",
          content: buildInterviewPrepPrompt({ jobDescription, resumeText: resume.text }),
        },
      ],
    });

    const text = response.content[0]?.type === "text" ? response.content[0].text : "";
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error("AI response contained no JSON");
    const questionsJson = JSON.parse(jsonMatch[0]) as Record<string, unknown>;

    const { data: record, error: insertError } = await supabase
      .from("interview_preps")
      .insert({
        user_id: user.id,
        job_title: jobTitle,
        company,
        job_description: jobDescription,
        questions_json: questionsJson,
      })
      .select("id")
      .single();
    if (insertError || !record) throw insertError ?? new Error("interview_preps insert returned no row");

    return NextResponse.json({ id: record.id, questions: questionsJson });
  } catch (e) {
    console.error("interview-prep failed after charging; refunding:", e);
    await refundCharge(user.id, "interview_prep", creditResult.usedFreeTier, adminSupabase);
    return NextResponse.json(
      { error: "We couldn't generate your interview prep. You haven't been charged — please try again." },
      { status: 502 }
    );
  }
}
