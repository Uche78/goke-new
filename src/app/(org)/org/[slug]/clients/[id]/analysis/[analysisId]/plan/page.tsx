import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { clientDisplayName, requireClientPage } from "@/lib/org/clients";
import { getOrgCredits } from "@/lib/org/credits";
import { CREDIT_COSTS } from "@/lib/credits";
import { ClientToolHeader } from "@/components/org/client-tool-header";
import { ClientPlanBuilder, type ClientPlanSummary } from "@/components/org/client-plan-builder";
import type { CareerAnalysisResult, CareerPlanResult } from "@/types/ai";

export const metadata: Metadata = { title: "Career plans" };

export default async function ClientPlanPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; id: string; analysisId: string }>;
  searchParams: Promise<{ path?: string }>;
}) {
  const [{ slug, id, analysisId }, { path }] = await Promise.all([params, searchParams]);
  const { client, access, canRun, writable } = await requireClientPage(slug, id);
  if (!/^[0-9a-f-]{36}$/i.test(analysisId)) notFound();

  const db = createAdminClient();
  const [{ data: analysis }, { data: plans }, credits] = await Promise.all([
    db
      .from("career_analyses")
      .select("id, country, analysis_json")
      .eq("id", analysisId)
      .eq("client_id", client.id)
      .maybeSingle(),
    db
      .from("career_plans")
      .select("id, path_index, timeframe, plan_json, completed_tasks")
      .eq("analysis_id", analysisId)
      .eq("client_id", client.id),
    getOrgCredits(access.org),
  ]);
  if (!analysis) notFound();

  const paths = ((analysis.analysis_json as CareerAnalysisResult).paths ?? []).map((p) => ({ name: p.name }));
  const summaries: ClientPlanSummary[] = (plans ?? []).map((p) => ({
    id: p.id,
    pathIndex: p.path_index,
    timeframe: p.timeframe,
    plan: p.plan_json as CareerPlanResult,
    completedTasks: p.completed_tasks ?? [],
  }));
  const requestedPath = Number.parseInt(path ?? "0", 10);

  return (
    <div className="max-w-4xl mx-auto space-y-8">
      <ClientToolHeader
        slug={slug}
        client={client}
        clientName={clientDisplayName(client)}
        title="Career plans"
        subtitle={
          <>
            Action plans for the paths in{" "}
            <Link
              href={`/org/${slug}/clients/${client.id}/analysis/${analysis.id}`}
              className="text-accent hover:underline"
            >
              this career analysis
            </Link>{" "}
            ({analysis.country}).
          </>
        }
      />
      {paths.length === 0 ? (
        <p className="text-sm text-muted-foreground">This analysis has no career paths to plan for.</p>
      ) : (
        <ClientPlanBuilder
          clientId={client.id}
          firstName={client.first_name}
          analysisId={analysis.id}
          paths={paths}
          plans={summaries}
          defaultPathIndex={Number.isFinite(requestedPath) && requestedPath >= 0 ? requestedPath : 0}
          canRun={canRun}
          canEdit={writable}
          costs={{
            "1mo": CREDIT_COSTS.career_plan_1mo,
            "3mo": CREDIT_COSTS.career_plan_3mo,
            "6mo": CREDIT_COSTS.career_plan_6mo,
          }}
          balance={credits.balance}
        />
      )}
    </div>
  );
}
