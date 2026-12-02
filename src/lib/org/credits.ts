import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { CREDIT_COSTS, type CreditTool } from "@/lib/credits";
import type { Organization } from "@/types/database";

export type OrgSpendResult =
  | { ok: true; cost: number; balance: number }
  | { ok: false; reason: "insufficient_credits"; required: number; balance: number }
  | { ok: false; reason: "error" };

/**
 * Deducts a tool's cost from the org pool (resetting the pool first if the
 * month has rolled over). Atomic: concurrent runs can't overspend.
 */
export async function spendOrgCredits(
  org: Pick<Organization, "id">,
  tool: CreditTool,
  clientId: string,
  actorId: string
): Promise<OrgSpendResult> {
  const cost = CREDIT_COSTS[tool];
  const db = createAdminClient();
  const { data, error } = await db.rpc("org_use_credits", {
    p_org: org.id,
    p_amount: cost,
    p_tool: tool,
    p_client: clientId,
    p_actor: actorId,
  });

  if (!error) return { ok: true, cost, balance: data as number };

  if (error.message?.includes("insufficient_org_credits")) {
    const { data: fresh } = await db.from("organizations").select("credit_balance").eq("id", org.id).single();
    return { ok: false, reason: "insufficient_credits", required: cost, balance: fresh?.credit_balance ?? 0 };
  }

  console.error("org_use_credits failed:", error);
  return { ok: false, reason: "error" };
}

/** Gives a failed run's credits back. Never throws: a failed refund is logged. */
export async function refundOrgCredits(orgId: string, tool: CreditTool, clientId: string, actorId: string) {
  const { error } = await createAdminClient().rpc("org_refund_credits", {
    p_org: orgId,
    p_amount: CREDIT_COSTS[tool],
    p_tool: tool,
    p_client: clientId,
    p_actor: actorId,
  });
  if (error) console.error("org_refund_credits failed:", { orgId, tool, clientId, error });
}

/**
 * The org's current balance and next reset date, applying the monthly reset
 * if it's due. Only calls the database when the reset date has passed.
 */
export async function getOrgCredits(
  org: Pick<Organization, "id" | "credit_balance" | "credits_reset_at">
): Promise<{ balance: number; resetAt: string | null }> {
  const current = { balance: org.credit_balance, resetAt: org.credits_reset_at };
  if (org.credits_reset_at && new Date(org.credits_reset_at) > new Date()) return current;

  const db = createAdminClient();
  const { error } = await db.rpc("org_refresh_credits", { p_org: org.id });
  if (error) {
    console.error("org_refresh_credits failed:", error);
    return current;
  }
  const { data } = await db.from("organizations").select("credit_balance, credits_reset_at").eq("id", org.id).single();
  return data ? { balance: data.credit_balance, resetAt: data.credits_reset_at } : current;
}
