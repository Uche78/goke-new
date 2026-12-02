import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { CreditTool } from "@/lib/credits";

export const TOOL_LABELS: Record<CreditTool, string> = {
  career_analysis: "Career analysis",
  career_plan_1mo: "Career plan (1 month)",
  career_plan_3mo: "Career plan (3 months)",
  career_plan_6mo: "Career plan (6 months)",
  resume_optimization: "Resume optimizer",
  interview_prep: "Interview prep",
};

export const toolLabel = (tool: string | null) =>
  tool ? (TOOL_LABELS[tool as CreditTool] ?? tool.replace(/_/g, " ")) : "—";

// ─── Months (calendar months in UTC, matching the credit reset) ───────────────

export interface UsageMonth {
  /** "2026-12" */
  key: string;
  label: string;
  from: Date;
  to: Date;
  isCurrent: boolean;
}

function monthFromParts(year: number, monthIndex: number): UsageMonth {
  const from = new Date(Date.UTC(year, monthIndex, 1));
  const to = new Date(Date.UTC(year, monthIndex + 1, 1));
  const now = new Date();
  return {
    key: `${from.getUTCFullYear()}-${String(from.getUTCMonth() + 1).padStart(2, "0")}`,
    label: from.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" }),
    from,
    to,
    isCurrent: now >= from && now < to,
  };
}

/** Parses ?month=YYYY-MM. Falls back to the current month; never returns a future month. */
export function parseUsageMonth(param: string | undefined): UsageMonth {
  const now = new Date();
  const current = monthFromParts(now.getUTCFullYear(), now.getUTCMonth());
  const m = /^(\d{4})-(\d{2})$/.exec(param ?? "");
  if (!m) return current;
  const month = Number(m[2]) - 1;
  if (month < 0 || month > 11) return current;
  const parsed = monthFromParts(Number(m[1]), month);
  return parsed.from > current.from ? current : parsed;
}

/** The last `count` months, newest first, ending with the current month. */
export function recentMonths(count: number): UsageMonth[] {
  const now = new Date();
  return Array.from({ length: count }, (_, i) => monthFromParts(now.getUTCFullYear(), now.getUTCMonth() - i));
}

// ─── Queries ──────────────────────────────────────────────────────────────────

export interface UsageRow {
  actor_id: string | null;
  tool: string | null;
  credits: number;
  runs: number;
}

/** Credits and runs in a period for one org, by person and tool. Refunds are netted off. */
export async function getOrgUsageBreakdown(orgId: string, month: UsageMonth): Promise<UsageRow[]> {
  const { data, error } = await createAdminClient().rpc("org_usage_breakdown", {
    p_org: orgId,
    p_from: month.from.toISOString(),
    p_to: month.to.toISOString(),
  });
  if (error) {
    console.error("org_usage_breakdown failed:", error);
    return [];
  }
  return ((data ?? []) as UsageRow[]).map((r) => ({ ...r, credits: Number(r.credits), runs: Number(r.runs) }));
}

export interface PlatformUsageRow {
  organization_id: string;
  month: string;
  credits: number;
  runs: number;
  top_ups: number;
  adjustments: number;
}

export async function getPlatformUsage(from: Date, to: Date): Promise<PlatformUsageRow[]> {
  const { data, error } = await createAdminClient().rpc("platform_usage_by_month", {
    p_from: from.toISOString(),
    p_to: to.toISOString(),
  });
  if (error) {
    console.error("platform_usage_by_month failed:", error);
    return [];
  }
  return ((data ?? []) as PlatformUsageRow[]).map((r) => ({
    ...r,
    credits: Number(r.credits),
    runs: Number(r.runs),
    top_ups: Number(r.top_ups),
    adjustments: Number(r.adjustments),
  }));
}

/** Display names (profile name, else email) for a set of user ids. */
export async function getUserNames(ids: (string | null)[]): Promise<Map<string, string>> {
  const unique = Array.from(new Set(ids.filter((id): id is string => !!id)));
  const names = new Map<string, string>();
  if (!unique.length) return names;

  const db = createAdminClient();
  const { data: profiles } = await db.from("profiles").select("id, first_name, last_name").in("id", unique);
  for (const p of profiles ?? []) {
    const name = [p.first_name, p.last_name].filter(Boolean).join(" ");
    if (name) names.set(p.id, name);
  }

  const missing = unique.filter((id) => !names.has(id));
  const users = await Promise.all(missing.map((id) => db.auth.admin.getUserById(id)));
  for (const u of users) {
    if (u.data.user) names.set(u.data.user.id, u.data.user.email ?? "Unknown user");
  }
  return names;
}
