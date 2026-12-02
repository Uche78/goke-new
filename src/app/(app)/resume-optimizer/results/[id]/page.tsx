import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ButtonLink } from "@/components/ui/button-link";
import { DownloadResumeButton } from "@/components/resume-optimizer/download-resume-button";
import { OptimizationResults } from "@/components/resume-optimizer/optimization-results";
import type { ResumeOptimizationResult } from "@/types/ai";

export const metadata: Metadata = { title: "Resume Optimization Results" };

interface Props { params: Promise<{ id: string }> }

export default async function ResumeOptimizerResultsPage({ params }: Props) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) notFound();

  const { data } = await supabase
    .from("resume_optimizations")
    .select("*")
    .eq("id", id)
    .eq("user_id", user.id)
    .single();

  if (!data) notFound();

  const result = data.result_json as ResumeOptimizationResult;

  return (
    <div className="max-w-3xl mx-auto space-y-8">
      <div className="space-y-2">
        <ButtonLink href="/resume-optimizer" variant="ghost" size="sm" className="-ml-2 text-muted-foreground">
          ← All Optimizations
        </ButtonLink>
        <div className="flex items-center justify-between flex-wrap gap-3">
          <h1 className="text-2xl font-bold">Optimization Results</h1>
          <div className="flex items-center gap-2">
            <DownloadResumeButton optimizationId={id} />
            <ButtonLink href="/resume-optimizer/new" variant="outline" size="sm">New Optimization</ButtonLink>
          </div>
        </div>
      </div>

      <OptimizationResults result={result} />
    </div>
  );
}
