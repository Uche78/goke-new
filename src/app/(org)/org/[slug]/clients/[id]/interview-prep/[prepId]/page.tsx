import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { format } from "date-fns";
import { createAdminClient } from "@/lib/supabase/admin";
import { clientDisplayName, requireClientPage } from "@/lib/org/clients";
import { ClientToolHeader } from "@/components/org/client-tool-header";
import { QuestionsAccordion } from "@/components/interview-prep/questions-accordion";
import { ButtonLink } from "@/components/ui/button-link";
import type { InterviewQuestionsResult } from "@/types/ai";

export const metadata: Metadata = { title: "Interview prep" };

export default async function ClientInterviewPrepPage({
  params,
}: {
  params: Promise<{ slug: string; id: string; prepId: string }>;
}) {
  const { slug, id, prepId } = await params;
  const { client, canRun } = await requireClientPage(slug, id);
  if (!/^[0-9a-f-]{36}$/i.test(prepId)) notFound();

  const { data: prep } = await createAdminClient()
    .from("interview_preps")
    .select("id, job_title, company, questions_json, created_at")
    .eq("id", prepId)
    .eq("client_id", client.id)
    .maybeSingle();
  if (!prep) notFound();

  const questions = prep.questions_json as InterviewQuestionsResult;
  const total = Object.values(questions ?? {}).flat().length;

  return (
    <div className="max-w-3xl mx-auto space-y-8">
      <ClientToolHeader
        slug={slug}
        client={client}
        clientName={clientDisplayName(client)}
        title="Interview questions"
        subtitle={
          <>
            {[prep.job_title, prep.company].filter(Boolean).join(" — ")} ·{" "}
            {format(new Date(prep.created_at), "MMM d, yyyy")}
          </>
        }
        action={
          canRun && (
            <ButtonLink href={`/org/${slug}/clients/${client.id}/interview-prep/new`} variant="outline" size="sm">
              New prep
            </ButtonLink>
          )
        }
      />
      <p className="text-muted-foreground">
        {total} questions across 7 categories. Expand each section to practice with {client.first_name}.
      </p>
      <QuestionsAccordion questions={questions} />
    </div>
  );
}
