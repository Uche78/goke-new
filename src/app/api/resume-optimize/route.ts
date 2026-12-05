import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { anthropic, AI_MODEL, MAX_TOKENS } from "@/lib/ai/client";
import { checkAndDeductCredits, refundCharge } from "@/lib/credits";
import { buildResumeOptimizerPrompt } from "@/lib/ai/prompts/resume-optimizer";
import { loadResumeText } from "@/lib/pdf/load-resume";
import { z } from "zod";

export const maxDuration = 300;

const bodySchema = z.object({
  jobTitle: z.string().min(2).max(200),
  jobDescription: z.string().min(50).max(30_000),
  resumeText: z.string().max(100_000).optional(),
  resumeStoragePath: z.string().max(500).optional(),
});

const FAILED_MESSAGE = "We couldn't optimize your resume. You haven't been charged — please try again.";

/**
 * Streams the optimization as it is generated. Refund policy (GQ-012):
 *  - validation / resume problems: rejected before charging
 *  - the AI call fails to start: refund, normal JSON error
 *  - the AI stream breaks mid-way, or saving fails: refund
 *  - the stream completes but its JSON can't be parsed: NO refund — the text
 *    was already delivered, so refunding would let a crafted job description
 *    turn the tool into free, unparseable AI output
 *  - the browser disconnects: keep generating and save it, no refund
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
  const { jobTitle, jobDescription } = parsed.data;

  const resume = await loadResumeText(supabase, user.id, parsed.data);
  if (!resume.ok) return NextResponse.json({ error: resume.error }, { status: resume.status });

  const adminSupabase = createAdminClient();
  const creditResult = await checkAndDeductCredits(user.id, "resume_optimization", adminSupabase);
  if (!creditResult.ok) {
    return NextResponse.json(
      { error: "insufficient_credits", required: creditResult.required, balance: creditResult.balance },
      { status: 402 }
    );
  }
  const refund = () => refundCharge(user.id, "resume_optimization", creditResult.usedFreeTier, adminSupabase);

  // Start the AI stream and wait for its first event, so a failure to start
  // (bad key, overload, rate limit) becomes a clean JSON error + refund.
  let events: AsyncIterator<unknown>;
  let first: IteratorResult<unknown>;
  try {
    const aiStream = anthropic.messages.stream({
      model: AI_MODEL,
      max_tokens: MAX_TOKENS,
      temperature: 0.3,
      messages: [
        {
          role: "user",
          content: buildResumeOptimizerPrompt({ jobTitle, jobDescription, resumeText: resume.text }),
        },
      ],
    });
    events = aiStream[Symbol.asyncIterator]();
    first = await events.next();
  } catch (e) {
    console.error("resume-optimize: AI stream failed to start; refunding:", e);
    await refund();
    return NextResponse.json({ error: FAILED_MESSAGE }, { status: 502 });
  }

  const encoder = new TextEncoder();
  const readable = new ReadableStream({
    async start(controller) {
      // Writes to a browser that has gone away must not count as an AI failure.
      let clientGone = false;
      const send = (s: string) => {
        if (clientGone) return;
        try {
          controller.enqueue(encoder.encode(s));
        } catch {
          clientGone = true;
        }
      };

      let fullText = "";
      const handle = (event: unknown) => {
        const e = event as { type?: string; delta?: { type?: string; text?: string } };
        if (e.type === "content_block_delta" && e.delta?.type === "text_delta" && e.delta.text) {
          fullText += e.delta.text;
          send(e.delta.text);
        }
      };

      try {
        let step = first;
        while (!step.done) {
          handle(step.value);
          step = await events.next();
        }
      } catch (e) {
        console.error("resume-optimize: AI stream broke mid-way; refunding:", e);
        await refund();
        send(`\n\n__ERROR__${JSON.stringify({ error: FAILED_MESSAGE })}`);
        if (!clientGone) controller.close();
        return;
      }

      let resultJson: Record<string, unknown> | null = null;
      try {
        const jsonMatch = fullText.match(/\{[\s\S]*\}/);
        if (jsonMatch) resultJson = JSON.parse(jsonMatch[0]);
      } catch {
        resultJson = null;
      }

      if (!resultJson) {
        console.warn("resume-optimize: completed output was not valid JSON; not saved, not refunded");
      } else {
        const { data: record, error: insertError } = await supabase
          .from("resume_optimizations")
          .insert({
            user_id: user.id,
            job_title: jobTitle,
            job_description: jobDescription,
            result_json: resultJson,
            // The download builds the full resume from this (GQ-013)
            source_resume_text: resume.text.replace(/\u0000/g, "").slice(0, 20000),
          })
          .select("id")
          .single();

        if (insertError || !record) {
          console.error("resume-optimize: save failed; refunding:", insertError);
          await refund();
          send(`\n\n__ERROR__${JSON.stringify({ error: FAILED_MESSAGE })}`);
        } else {
          send(`\n\n__RECORD_ID__${JSON.stringify({ id: record.id })}`);
        }
      }

      if (!clientGone) controller.close();
    },
  });

  return new Response(readable, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Transfer-Encoding": "chunked",
    },
  });
}
