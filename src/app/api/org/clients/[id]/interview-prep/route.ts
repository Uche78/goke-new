import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { authorizeClientRun, getClientResumeText, runPaidClientTool } from "@/lib/org/client-tools";
import { generateInterviewPrep } from "@/lib/ai/generate";

export const maxDuration = 120;

const bodySchema = z.object({
  jobTitle: z.string().trim().min(1).max(200),
  company: z.string().trim().min(1).max(200),
  jobDescription: z.string().trim().min(50).max(20000),
});

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const auth = await authorizeClientRun(id);
    if (!auth.ok) return auth.response;
    const { ctx } = auth;

    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
    const { jobTitle, company, jobDescription } = parsed.data;

    const resumeText = await getClientResumeText(ctx.client.id);
    if (!resumeText || resumeText.length < 50) {
      return NextResponse.json(
        { error: "Upload a resume for this client first. We couldn't read any text from the current one." },
        { status: 400 }
      );
    }

    return runPaidClientTool(
      ctx,
      "interview_prep",
      async () => {
        const questions = await generateInterviewPrep({ jobDescription, resumeText });
        const { data, error } = await createAdminClient()
          .from("interview_preps")
          .insert({
            user_id: ctx.userId,
            client_id: ctx.client.id,
            organization_id: ctx.org.id,
            job_title: jobTitle,
            company,
            job_description: jobDescription,
            questions_json: questions,
          })
          .select("id")
          .single();
        if (error || !data) throw new Error(`interview_preps insert failed: ${error?.message}`);
        return data.id as string;
      },
      (prepId) => ({ prepId })
    );
  } catch (e) {
    console.error("org interview-prep POST error:", e);
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
  }
}
