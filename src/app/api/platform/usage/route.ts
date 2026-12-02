import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSessionUser, isPlatformAdmin } from "@/lib/org/access";
import { getPlatformUsage, parseUsageMonth } from "@/lib/org/usage";

/** One month's usage per organization as CSV, for invoicing. */
export async function GET(request: Request) {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!(await isPlatformAdmin(user.id))) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const month = parseUsageMonth(new URL(request.url).searchParams.get("month") ?? undefined);
    const [{ data: orgs }, rows] = await Promise.all([
      createAdminClient().from("organizations").select("id, name, slug, status, monthly_credit_allowance").order("name"),
      getPlatformUsage(month.from, month.to),
    ]);
    const byOrg = new Map(rows.map((r) => [r.organization_id, r]));

    const lines = [
      ["organization", "slug", "status", "month", "monthly_allowance", "runs", "credits_used", "top_ups", "adjustments"],
      ...(orgs ?? []).map((o) => {
        const r = byOrg.get(o.id);
        return [
          o.name,
          o.slug,
          o.status,
          month.key,
          o.monthly_credit_allowance,
          r?.runs ?? 0,
          r?.credits ?? 0,
          r?.top_ups ?? 0,
          r?.adjustments ?? 0,
        ];
      }),
    ];

    const csv = lines.map((cols) => cols.map(csvCell).join(",")).join("\r\n") + "\r\n";
    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="goke-org-usage-${month.key}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    console.error("platform usage CSV error:", e);
    return NextResponse.json({ error: "Couldn't build the report." }, { status: 500 });
  }
}

function csvCell(value: string | number) {
  if (typeof value === "number") return String(value);
  // Stop spreadsheets treating text as a formula
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
