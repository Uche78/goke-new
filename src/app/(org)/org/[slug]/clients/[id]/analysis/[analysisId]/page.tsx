import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { format } from "date-fns";
import { createAdminClient } from "@/lib/supabase/admin";
import { clientDisplayName, requireClientPage } from "@/lib/org/clients";
import { ClientToolHeader } from "@/components/org/client-tool-header";
import { AnalysisResults } from "@/components/career-analysis/analysis-results";
import { ButtonLink } from "@/components/ui/button-link";
import { Badge } from "@/components/ui/badge";
import type { CareerAnalysisResult } from "@/types/ai";

export const metadata: Metadata = { title: "Career analysis" };

const STAGE_LABELS: Record<string, string> = { early: "Early stage", mid: "Mid stage", late: "Late stage" };

export default async function ClientAnalysisPage({
  params,
}: {
  params: Promise<{ slug: string; id: string; analysisId: string }>;
}) {
  const { slug, id, analysisId } = await params;
  const { client } = await requireClientPage(slug, id);
  if (!/^[0-9a-f-]{36}$/i.test(analysisId)) notFound();

  const { data: analysis } = await createAdminClient()
    .from("career_analyses")
    .select("id, stage, sub_stage, country, analysis_json, created_at")
    .eq("id", analysisId)
    .eq("client_id", client.id)
    .maybeSingle();
  if (!analysis) notFound();

  const base = `/org/${slug}/clients/${client.id}/analysis/${analysis.id}`;

  return (
    <div className="max-w-3xl mx-auto space-y-8">
      <ClientToolHeader
        slug={slug}
        client={client}
        clientName={clientDisplayName(client)}
        title="Career analysis"
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            {STAGE_LABELS[analysis.stage] ?? analysis.stage}
            {analysis.sub_stage && (
              <Badge variant="secondary" className="text-xs capitalize">
                {analysis.sub_stage}
              </Badge>
            )}
            <span>· {analysis.country}</span>
            <span>· {format(new Date(analysis.created_at), "MMM d, yyyy")}</span>
          </span>
        }
        action={
          <ButtonLink href={`${base}/plan`} size="sm">
            Career plans
          </ButtonLink>
        }
      />
      <AnalysisResults
        result={analysis.analysis_json as CareerAnalysisResult}
        analysisId={analysis.id}
        country={analysis.country}
        planHref={(i) => `${base}/plan?path=${i}`}
      />
    </div>
  );
}
