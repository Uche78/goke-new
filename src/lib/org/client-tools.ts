import "server-only";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSessionUser } from "@/lib/org/access";
import { getClientAccess, getClientResume } from "@/lib/org/clients";
import { refundOrgCredits, spendOrgCredits } from "@/lib/org/credits";
import { GenerationError } from "@/lib/ai/generate";
import { extractTextFromDocx, extractTextFromPDF } from "@/lib/pdf/parse-resume";
import type { CreditTool } from "@/lib/credits";
import type { Client, Organization } from "@/types/database";

export interface ClientRunContext {
  userId: string;
  client: Client;
  org: Organization;
}

type Authorized = { ok: true; ctx: ClientRunContext } | { ok: false; response: NextResponse };

const fail = (error: string, status: number): Authorized => ({
  ok: false,
  response: NextResponse.json({ error }, { status }),
});

/**
 * Checks the signed-in user may run a tool for this client:
 * they can access the client, the org isn't suspended, and the client is active.
 */
export async function authorizeClientRun(clientId: string): Promise<Authorized> {
  const user = await getSessionUser();
  if (!user) return fail("Unauthorized", 401);

  const ca = await getClientAccess(clientId, user.id);
  if (!ca) return fail("Client not found", 404);
  if (!ca.writable) return fail("This organization is suspended. Contact Goke to restore access.", 403);
  if (ca.client.status !== "active") return fail("Reactivate this client before running tools.", 409);

  return { ok: true, ctx: { userId: user.id, client: ca.client, org: ca.access.org } };
}

/** Text of the client's current resume, or null if there's none or it can't be read. */
export async function getClientResumeText(clientId: string): Promise<string | null> {
  const resume = await getClientResume(clientId);
  if (!resume) return null;

  const { data, error } = await createAdminClient().storage.from("resumes").download(resume.storage_path);
  if (error || !data) {
    console.error("Client resume download failed:", { clientId, error });
    return null;
  }

  try {
    const buffer = await data.arrayBuffer();
    const text = resume.storage_path.toLowerCase().endsWith(".docx")
      ? await extractTextFromDocx(buffer)
      : await extractTextFromPDF(buffer);
    return text.replace(/\u0000/g, "").trim() || null;
  } catch (e) {
    console.error("Client resume text extraction failed:", { clientId, e });
    return null;
  }
}

/**
 * Charges the org pool for a tool, runs it, and refunds if it fails.
 * Returns the JSON response for the route.
 */
export async function runPaidClientTool<T>(
  ctx: ClientRunContext,
  tool: CreditTool,
  run: () => Promise<T>,
  respond: (result: T) => Record<string, unknown>
): Promise<NextResponse> {
  const spend = await spendOrgCredits(ctx.org, tool, ctx.client.id, ctx.userId);
  if (!spend.ok) {
    if (spend.reason === "insufficient_credits") {
      return NextResponse.json(
        { error: "insufficient_credits", required: spend.required, balance: spend.balance },
        { status: 402 }
      );
    }
    return NextResponse.json({ error: "Couldn't check your organization's credits. Please try again." }, { status: 500 });
  }

  try {
    const result = await run();
    return NextResponse.json(respond(result));
  } catch (e) {
    await refundOrgCredits(ctx.org.id, tool, ctx.client.id, ctx.userId);
    console.error(`Org client tool ${tool} failed:`, e);
    const reason = e instanceof GenerationError ? e.message : "Something went wrong. Please try again.";
    return NextResponse.json({ error: `${reason} No credits were used.` }, { status: 500 });
  }
}
