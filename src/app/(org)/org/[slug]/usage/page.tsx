import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { format } from "date-fns";
import { Activity, ChevronLeft, ChevronRight, Coins, Wallet, type LucideIcon } from "lucide-react";
import { createAdminClient } from "@/lib/supabase/admin";
import { canManageMembers, requireOrgAccess } from "@/lib/org/access";
import { clientDisplayName } from "@/lib/org/clients";
import { getOrgCredits } from "@/lib/org/credits";
import { getOrgUsageBreakdown, getUserNames, parseUsageMonth, recentMonths, toolLabel, TOOL_LABELS } from "@/lib/org/usage";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button-link";
import { cn } from "@/lib/utils";
import type { CreditTool } from "@/lib/credits";

export const metadata: Metadata = { title: "Usage" };

const HISTORY_PAGE_SIZE = 50;

const TYPE_LABELS: Record<string, string> = {
  usage: "Used",
  refund: "Refund",
  monthly_reset: "Monthly reset",
  top_up: "Top-up",
  adjustment: "Adjustment",
};

type SearchParams = { month?: string; page?: string };

export default async function OrgUsagePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const access = await requireOrgAccess(slug);
  if (!canManageMembers(access)) notFound();
  const { org } = access;

  const month = parseUsageMonth(sp.month);
  const page = Math.max(1, Number(sp.page) || 1);
  const db = createAdminClient();

  const [breakdown, credits, { data: members }, { data: clients }, history, { data: platformAdmins }] = await Promise.all([
    getOrgUsageBreakdown(org.id, month),
    getOrgCredits(org),
    db.from("organization_members").select("user_id, role").eq("organization_id", org.id),
    db.from("clients").select("assigned_admin_id, status").eq("organization_id", org.id),
    db
      .from("org_credit_ledger")
      .select("id, amount, balance_after, type, tool, client_id, actor_id, note, created_at", { count: "exact" })
      .eq("organization_id", org.id)
      .gte("created_at", month.from.toISOString())
      .lt("created_at", month.to.toISOString())
      .order("created_at", { ascending: false })
      .range((page - 1) * HISTORY_PAGE_SIZE, page * HISTORY_PAGE_SIZE - 1),
    db.from("platform_admins").select("user_id"),
  ]);
  const gokeStaff = new Set((platformAdmins ?? []).map((p) => p.user_id as string));

  const historyRows = history.data ?? [];
  const clientIds = Array.from(new Set(historyRows.map((r) => r.client_id).filter((id): id is string => !!id)));
  const [names, { data: historyClients }] = await Promise.all([
    getUserNames([
      ...(members ?? []).map((m) => m.user_id),
      ...breakdown.map((r) => r.actor_id),
      ...historyRows.map((r) => r.actor_id),
    ]),
    clientIds.length
      ? db.from("clients").select("id, first_name, last_name").in("id", clientIds)
      : Promise.resolve({ data: [] as { id: string; first_name: string; last_name: string | null }[] }),
  ]);
  const clientName = new Map((historyClients ?? []).map((c) => [c.id, clientDisplayName(c)]));
  const roleById = new Map((members ?? []).map((m) => [m.user_id, m.role as string]));

  // ── Totals ──
  const totalCredits = breakdown.reduce((s, r) => s + r.credits, 0);
  const totalRuns = breakdown.reduce((s, r) => s + r.runs, 0);

  // ── By person: every admin (even with no usage), plus anyone else who ran tools ──
  const clientCounts = new Map<string, { active: number; archived: number }>();
  for (const c of clients ?? []) {
    const entry = clientCounts.get(c.assigned_admin_id) ?? { active: 0, archived: 0 };
    if (c.status === "active") entry.active++;
    else entry.archived++;
    clientCounts.set(c.assigned_admin_id, entry);
  }
  const byPerson = new Map<string, { credits: number; runs: number }>();
  for (const r of breakdown) {
    const key = r.actor_id ?? "unknown";
    const entry = byPerson.get(key) ?? { credits: 0, runs: 0 };
    entry.credits += r.credits;
    entry.runs += r.runs;
    byPerson.set(key, entry);
  }
  const adminIds = (members ?? []).filter((m) => m.role === "admin").map((m) => m.user_id);
  const personIds = Array.from(new Set([...adminIds, ...byPerson.keys()]));
  const people = personIds
    .map((id) => ({
      id,
      name: id === "unknown" ? "Removed user" : (names.get(id) ?? "Removed user"),
      role: roleById.get(id) ?? (gokeStaff.has(id) ? "goke" : "former"),
      clients: clientCounts.get(id) ?? { active: 0, archived: 0 },
      ...(byPerson.get(id) ?? { credits: 0, runs: 0 }),
    }))
    .sort((a, b) => b.credits - a.credits || a.name.localeCompare(b.name));

  // ── By tool ──
  const byTool = new Map<string, { credits: number; runs: number }>();
  for (const r of breakdown) {
    const key = r.tool ?? "unknown";
    const entry = byTool.get(key) ?? { credits: 0, runs: 0 };
    entry.credits += r.credits;
    entry.runs += r.runs;
    byTool.set(key, entry);
  }
  const tools = (Object.keys(TOOL_LABELS) as CreditTool[])
    .map((tool) => ({ tool, ...(byTool.get(tool) ?? { credits: 0, runs: 0 }) }))
    .concat(
      Array.from(byTool.entries())
        .filter(([tool]) => !(tool in TOOL_LABELS))
        .map(([tool, v]) => ({ tool: tool as CreditTool, ...v }))
    );

  const historyTotal = history.count ?? 0;
  const historyPages = Math.max(1, Math.ceil(historyTotal / HISTORY_PAGE_SIZE));
  const pageHref = (p: number) => `/org/${slug}/usage?month=${month.key}${p > 1 ? `&page=${p}` : ""}`;

  return (
    <div className="max-w-5xl mx-auto space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Usage</h1>
          <p className="text-muted-foreground mt-1">
            Credits your team has used, by admin and by tool. Failed runs are refunded and not counted.
          </p>
        </div>
        <form action={`/org/${slug}/usage`} className="flex items-center gap-2">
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
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Stat icon={Coins} label={`Credits used in ${month.label}`} value={totalCredits.toLocaleString()} />
        <Stat icon={Activity} label="Tool runs" value={totalRuns.toLocaleString()} />
        {month.isCurrent ? (
          <Stat
            icon={Wallet}
            label="Credits remaining"
            value={credits.balance.toLocaleString()}
            hint={`of ${org.monthly_credit_allowance.toLocaleString()}${
              credits.resetAt ? ` · resets ${format(new Date(credits.resetAt), "MMM d")}` : ""
            }`}
          />
        ) : (
          <Stat icon={Wallet} label="Monthly allowance" value={org.monthly_credit_allowance.toLocaleString()} />
        )}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">By admin</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {people.length === 0 ? (
            <p className="text-sm text-muted-foreground">No admins yet.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="py-2 pr-4 font-medium">Name</th>
                  <th className="py-2 pr-4 font-medium text-right">Active clients</th>
                  <th className="py-2 pr-4 font-medium text-right">Archived</th>
                  <th className="py-2 pr-4 font-medium text-right">Runs</th>
                  <th className="py-2 font-medium text-right">Credits</th>
                </tr>
              </thead>
              <tbody>
                {people.map((p) => (
                  <tr key={p.id} className="border-b border-border/60 last:border-0">
                    <td className="py-2.5 pr-4">
                      <Link
                        href={`/org/${slug}/clients?admin=${p.id}`}
                        className={cn("hover:underline", p.role !== "admin" && "pointer-events-none")}
                      >
                        {p.name}
                      </Link>
                      {p.role === "owner" && <Badge variant="secondary" className="ml-2">Owner</Badge>}
                      {p.role === "goke" && <Badge variant="secondary" className="ml-2">Goke</Badge>}
                      {p.role === "former" && <Badge variant="outline" className="ml-2">Former member</Badge>}
                    </td>
                    <td className="py-2.5 pr-4 text-right tabular-nums">
                      {p.role === "admin" ? `${p.clients.active} / ${org.clients_per_admin_limit}` : "—"}
                    </td>
                    <td className="py-2.5 pr-4 text-right tabular-nums">{p.role === "admin" ? p.clients.archived : "—"}</td>
                    <td className="py-2.5 pr-4 text-right tabular-nums">{p.runs.toLocaleString()}</td>
                    <td className="py-2.5 text-right tabular-nums font-medium">{p.credits.toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">By tool</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted-foreground">
                <th className="py-2 pr-4 font-medium">Tool</th>
                <th className="py-2 pr-4 font-medium text-right">Runs</th>
                <th className="py-2 font-medium text-right">Credits</th>
              </tr>
            </thead>
            <tbody>
              {tools.map((t) => (
                <tr key={t.tool} className="border-b border-border/60 last:border-0">
                  <td className="py-2.5 pr-4">{toolLabel(t.tool)}</td>
                  <td className="py-2.5 pr-4 text-right tabular-nums">{t.runs.toLocaleString()}</td>
                  <td className="py-2.5 text-right tabular-nums font-medium">{t.credits.toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Credit history · {month.label}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 overflow-x-auto">
          {historyRows.length === 0 ? (
            <p className="text-sm text-muted-foreground">No credit activity this month.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="py-2 pr-4 font-medium">When</th>
                  <th className="py-2 pr-4 font-medium">What</th>
                  <th className="py-2 pr-4 font-medium">Client</th>
                  <th className="py-2 pr-4 font-medium">By</th>
                  <th className="py-2 pr-4 font-medium text-right">Credits</th>
                  <th className="py-2 font-medium text-right">Balance</th>
                </tr>
              </thead>
              <tbody>
                {historyRows.map((r) => (
                  <tr key={r.id} className="border-b border-border/60 last:border-0 align-top">
                    <td className="py-2.5 pr-4 whitespace-nowrap text-muted-foreground">
                      {format(new Date(r.created_at), "MMM d, h:mm a")}
                    </td>
                    <td className="py-2.5 pr-4">
                      {TYPE_LABELS[r.type] ?? r.type}
                      {r.tool && <span className="text-muted-foreground"> · {toolLabel(r.tool)}</span>}
                      {r.note && r.type !== "monthly_reset" && (
                        <span className="block text-xs text-muted-foreground">{r.note}</span>
                      )}
                    </td>
                    <td className="py-2.5 pr-4">
                      {r.client_id && clientName.has(r.client_id) ? (
                        <Link href={`/org/${slug}/clients/${r.client_id}`} className="hover:underline">
                          {clientName.get(r.client_id)}
                        </Link>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="py-2.5 pr-4">{r.actor_id ? (names.get(r.actor_id) ?? "Removed user") : "Goke"}</td>
                    <td
                      className={cn(
                        "py-2.5 pr-4 text-right tabular-nums font-medium",
                        r.amount > 0 ? "text-green-700" : ""
                      )}
                    >
                      {r.amount > 0 ? "+" : ""}
                      {r.amount.toLocaleString()}
                    </td>
                    <td className="py-2.5 text-right tabular-nums text-muted-foreground">
                      {r.balance_after.toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {historyPages > 1 && (
            <div className="flex items-center justify-between text-sm">
              <span className="text-muted-foreground">
                Page {page} of {historyPages} · {historyTotal} entries
              </span>
              <div className="flex gap-2">
                {page > 1 && (
                  <ButtonLink href={pageHref(page - 1)} variant="outline" size="sm">
                    <ChevronLeft size={14} /> Newer
                  </ButtonLink>
                )}
                {page < historyPages && (
                  <ButtonLink href={pageHref(page + 1)} variant="outline" size="sm">
                    Older <ChevronRight size={14} />
                  </ButtonLink>
                )}
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function Stat({ icon: Icon, label, value, hint }: { icon: LucideIcon; label: string; value: string; hint?: string }) {
  return (
    <Card>
      <CardContent className="space-y-2 py-5">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Icon size={16} className="text-accent" />
          {label}
        </div>
        <p className="text-2xl font-semibold tabular-nums">{value}</p>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  );
}
