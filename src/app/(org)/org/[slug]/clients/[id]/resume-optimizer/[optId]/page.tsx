import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { format } from "date-fns";
import { createAdminClient } from "@/lib/supabase/admin";
import { clientDisplayName, requireClientPage } from "@/lib/org/clients";
import { ClientToolHeader } from "@/components/org/client-tool-header";
import { OptimizationResults } from "@/components/resume-optimizer/optimization-results";
import { DownloadResumeButton } from "@/components/resume-optimizer/download-resume-button";
import type { ResumeOptimizationResult } from "@/types/ai";

export const metadata: Metadata = { title: "Resume optimization" };

export default async function ClientOptimizationPage({
  params,
}: {
  params: Promise<{ slug: string; id: string; optId: string }>;
}) {
  const { slug, id, optId } = await params;
  const { client } = await requireClientPage(slug, id);
  if (!/^[0-9a-f-]{36}$/i.test(optId)) notFound();

  const { data: optimization } = await createAdminClient()
    .from("resume_optimizations")
    .select("id, job_title, result_json, created_at")
    .eq("id", optId)
    .eq("client_id", client.id)
    .maybeSingle();
  if (!optimization) notFound();

  return (
    <div className="max-w-3xl mx-auto space-y-8">
      <ClientToolHeader
        slug={slug}
        client={client}
        clientName={clientDisplayName(client)}
        title="Optimization results"
        subtitle={
          <>
            {optimization.job_title} · {format(new Date(optimization.created_at), "MMM d, yyyy")}
          </>
        }
        action={
          <DownloadResumeButton
            optimizationId={optimization.id}
            href={`/api/org/clients/${client.id}/optimizations/${optimization.id}/download`}
          />
        }
      />
      <OptimizationResults result={optimization.result_json as ResumeOptimizationResult} />
    </div>
  );
}
