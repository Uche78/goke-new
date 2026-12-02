import type { Metadata } from "next";
import Link from "next/link";
import { Download } from "lucide-react";
import { createAdminClient } from "@/lib/supabase/admin";
import { requirePlatformAdmin } from "@/lib/org/access";
import { getPlatformUsage, parseUsageMonth, recentMonths } from "@/lib/org/usage";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export const metadata: Metadata = { title: "Usage" };

const TREND_MONTHS = 6;

export default async function PlatformUsagePage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  await requirePlatformAdmin();
  const { month: monthParam } = await searchParams;
  const month = parseUsageMonth(monthParam);
  const trend = recentMonths(TREND_MONTHS).reverse();

  const [{ data: orgs }, monthRows, trendRows] = await Promise.all([
    createAdminClient()
      .from("organizations")
      .select("id, name, slug, status, monthly_credit_allowance")
      .order("name"),
    getPlatformUsage(month.from, month.to),
    getPlatformUsage(trend[0].from, trend[trend.length - 1].to),
  ]);

  const byOrg = new Map(monthRows.map((r) => [r.organization_id, r]));
  const trendKey = (orgId: string, monthKey: string) => `${orgId}:${monthKey}`;
  const trendMap = new Map(trendRows.map((r) => [trendKey(r.organization_id, r.month.slice(0, 7)), r.credits]));

  const totals = monthRows.reduce(
    (t, r) => ({ credits: t.credits + r.credits, runs: t.runs + r.runs, topUps: t.topUps + r.top_ups }),
    { credits: 0, runs: 0, topUps: 0 }
  );

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Usage</h1>
          <p className="text-muted-foreground mt-1">
            Credits each organization used per month, net of refunds. Use this for invoicing.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <form action="/platform/usage" className="flex items-center gap-2">
            <select
              name="month"
              defaultValue={month.key}
              className="h-9 rounded-lg border border-input bg-transparent px-3 text-sm"
              aria-label="Month"
            >
              {recentMonths(12).map((m) => (
                <option key={m.key} value={m.key}>
                  {m.label}
                </option>
              ))}
            </select>
            <button type="submit" className="h-9 rounded-lg border border-input px-3 text-sm hover:bg-muted">
              Show
            </button>
          </form>
          <a
            href={`/api/platform/usage?month=${month.key}`}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-input px-3 text-sm hover:bg-muted"
          >
            <Download size={14} />
            CSV
          </a>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            {month.label}
            {month.isCurrent && <span className="ml-2 text-sm font-normal text-muted-foreground">(month to date)</span>}
          </CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {!orgs?.length ? (
            <p className="text-sm text-muted-foreground">No organizations yet.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="py-2 pr-4 font-medium">Organization</th>
                  <th className="py-2 pr-4 font-medium text-right">Allowance</th>
                  <th className="py-2 pr-4 font-medium text-right">Runs</th>
                  <th className="py-2 pr-4 font-medium text-right">Credits used</th>
                  <th className="py-2 pr-4 font-medium text-right">% of allowance</th>
                  <th className="py-2 font-medium text-right">Top-ups</th>
                </tr>
              </thead>
              <tbody>
                {orgs.map((o) => {
                  const r = byOrg.get(o.id);
                  const used = r?.credits ?? 0;
                  const pct = o.monthly_credit_allowance > 0 ? Math.round((used / o.monthly_credit_allowance) * 100) : 0;
                  return (
                    <tr key={o.id} className="border-b border-border/60 last:border-0">
                      <td className="py-2.5 pr-4">
                        <Link href={`/platform/orgs/${o.id}`} className="hover:underline">
                          {o.name}
                        </Link>
                        {o.status === "suspended" && (
                          <Badge variant="destructive" className="ml-2">
                            Suspended
                          </Badge>
                        )}
                      </td>
                      <td className="py-2.5 pr-4 text-right tabular-nums text-muted-foreground">
                        {o.monthly_credit_allowance.toLocaleString()}
                      </td>
                      <td className="py-2.5 pr-4 text-right tabular-nums">{(r?.runs ?? 0).toLocaleString()}</td>
                      <td className="py-2.5 pr-4 text-right tabular-nums font-medium">{used.toLocaleString()}</td>
                      <td className="py-2.5 pr-4 text-right tabular-nums">{pct}%</td>
                      <td className="py-2.5 text-right tabular-nums">
                        {r?.top_ups ? `+${r.top_ups.toLocaleString()}` : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t border-border font-medium">
                  <td className="py-2.5 pr-4">Total</td>
                  <td />
                  <td className="py-2.5 pr-4 text-right tabular-nums">{totals.runs.toLocaleString()}</td>
                  <td className="py-2.5 pr-4 text-right tabular-nums">{totals.credits.toLocaleString()}</td>
                  <td />
                  <td className="py-2.5 text-right tabular-nums">
                    {totals.topUps ? `+${totals.topUps.toLocaleString()}` : "—"}
                  </td>
                </tr>
              </tfoot>
            </table>
          )}
        </CardContent>
      </Card>

      {!!orgs?.length && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Credits used, last {TREND_MONTHS} months</CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="py-2 pr-4 font-medium">Organization</th>
                  {trend.map((m) => (
                    <th key={m.key} className="py-2 pr-4 font-medium text-right whitespace-nowrap">
                      <Link href={`/platform/usage?month=${m.key}`} className="hover:underline">
                        {m.from.toLocaleDateString("en-US", { month: "short", year: "2-digit", timeZone: "UTC" })}
                      </Link>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {orgs.map((o) => (
                  <tr key={o.id} className="border-b border-border/60 last:border-0">
                    <td className="py-2.5 pr-4">{o.name}</td>
                    {trend.map((m) => {
                      const v = trendMap.get(trendKey(o.id, m.key)) ?? 0;
                      return (
                        <td
                          key={m.key}
                          className={`py-2.5 pr-4 text-right tabular-nums ${v ? "" : "text-muted-foreground/50"}`}
                        >
                          {v.toLocaleString()}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
