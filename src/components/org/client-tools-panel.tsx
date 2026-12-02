import Link from "next/link";
import { format } from "date-fns";
import { ChevronRight, FileText, Map as MapIcon, MessageSquare, TrendingUp, type LucideIcon } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ButtonLink } from "@/components/ui/button-link";
import { CREDIT_COSTS } from "@/lib/credits";

type Row<K extends string> = { id: string; created_at: string } & Record<K, string | null>;

interface Props {
  slug: string;
  clientId: string;
  /** Why tools can't run, if they can't */
  blockedReason: "suspended" | "archived" | "no_resume" | null;
  analyses: Row<"stage" | "country">[];
  /** analysis_id of each of the client's career plans */
  planAnalysisIds: string[];
  preps: Row<"job_title" | "company">[];
  optimizations: Row<"job_title">[];
}

const STAGE_LABELS: Record<string, string> = { early: "Early stage", mid: "Mid stage", late: "Late stage" };

const BLOCKED_TEXT = {
  suspended: "Tools are unavailable while the organization is suspended.",
  archived: "Reactivate this client to run tools. Past results stay available below.",
  no_resume: "Upload a resume above to run tools for this client.",
};

/** The client's tool results, with a way to run each tool. */
export function ClientToolsPanel({ slug, clientId, blockedReason, analyses, planAnalysisIds, preps, optimizations }: Props) {
  const base = `/org/${slug}/clients/${clientId}`;
  const plansPerAnalysis = planAnalysisIds.reduce<Record<string, number>>((acc, id) => {
    acc[id] = (acc[id] ?? 0) + 1;
    return acc;
  }, {});
  const canRun = blockedReason === null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">Tools and results</h2>
        {!canRun && <p className="text-sm text-muted-foreground">{BLOCKED_TEXT[blockedReason]}</p>}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <ToolCard
          icon={TrendingUp}
          title="Career analysis"
          description="Career paths that fit their background, with a market view for their country."
          cost={CREDIT_COSTS.career_analysis}
          newHref={canRun ? `${base}/analysis/new` : null}
          empty="No analyses yet."
          items={analyses.map((a) => ({
            href: `${base}/analysis/${a.id}`,
            title: `${STAGE_LABELS[a.stage ?? ""] ?? a.stage} · ${a.country}`,
            meta: plansPerAnalysis[a.id]
              ? `${plansPerAnalysis[a.id]} plan${plansPerAnalysis[a.id] === 1 ? "" : "s"}`
              : undefined,
            date: a.created_at,
          }))}
        />

        <ToolCard
          icon={MapIcon}
          title="Career plans"
          description="Step-by-step plans for a path from an analysis, over 1, 3 or 6 months."
          cost={`${CREDIT_COSTS.career_plan_1mo}–${CREDIT_COSTS.career_plan_6mo}`}
          newHref={null}
          empty={analyses.length ? "No plans yet. Open an analysis to build one." : "Run a career analysis first."}
          items={analyses
            .filter((a) => plansPerAnalysis[a.id])
            .map((a) => ({
              href: `${base}/analysis/${a.id}/plan`,
              title: `Plans for ${STAGE_LABELS[a.stage ?? ""]?.toLowerCase() ?? a.stage} · ${a.country}`,
              meta: `${plansPerAnalysis[a.id]} plan${plansPerAnalysis[a.id] === 1 ? "" : "s"}`,
              date: a.created_at,
            }))}
        />

        <ToolCard
          icon={FileText}
          title="Resume optimizer"
          description="Tailors their resume to a job posting, with a downloadable rewrite."
          cost={CREDIT_COSTS.resume_optimization}
          newHref={canRun ? `${base}/resume-optimizer/new` : null}
          empty="No optimizations yet."
          items={optimizations.map((o) => ({
            href: `${base}/resume-optimizer/${o.id}`,
            title: o.job_title ?? "Untitled job",
            date: o.created_at,
          }))}
        />

        <ToolCard
          icon={MessageSquare}
          title="Interview prep"
          description="Likely interview questions for a specific job, with tips for answering."
          cost={CREDIT_COSTS.interview_prep}
          newHref={canRun ? `${base}/interview-prep/new` : null}
          empty="No interview preps yet."
          items={preps.map((p) => ({
            href: `${base}/interview-prep/${p.id}`,
            title: [p.job_title, p.company].filter(Boolean).join(" — ") || "Untitled job",
            date: p.created_at,
          }))}
        />
      </div>
    </div>
  );
}

function ToolCard({
  icon: Icon,
  title,
  description,
  cost,
  newHref,
  empty,
  items,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  cost: number | string;
  newHref: string | null;
  empty: string;
  items: { href: string; title: string; meta?: string; date: string }[];
}) {
  return (
    <Card>
      <CardHeader className="space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <Icon size={20} strokeWidth={1.5} className="text-accent" />
            <CardTitle className="text-base">{title}</CardTitle>
          </div>
          {newHref && (
            <ButtonLink href={newHref} size="sm">
              Run
            </ButtonLink>
          )}
        </div>
        <p className="text-sm text-muted-foreground">
          {description} <span className="whitespace-nowrap">{cost} credits.</span>
        </p>
      </CardHeader>
      <CardContent>
        {items.length === 0 ? (
          <p className="text-sm text-muted-foreground/70">{empty}</p>
        ) : (
          <ul className="-mx-2 max-h-72 overflow-y-auto">
            {items.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  className="flex items-center justify-between gap-3 rounded-lg px-2 py-2 text-sm hover:bg-muted/50"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{item.title}</span>
                    <span className="text-xs text-muted-foreground">
                      {format(new Date(item.date), "MMM d, yyyy")}
                      {item.meta && <> · {item.meta}</>}
                    </span>
                  </span>
                  <ChevronRight size={16} className="shrink-0 text-muted-foreground" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
