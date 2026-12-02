import type { Metadata } from "next";
import { clientDisplayName, getClientResume, requireClientPage } from "@/lib/org/clients";
import { getOrgCredits } from "@/lib/org/credits";
import { CREDIT_COSTS } from "@/lib/credits";
import { ClientToolHeader, ToolUnavailable } from "@/components/org/client-tool-header";
import { ClientInterviewPrepForm } from "@/components/org/client-tool-forms";

export const metadata: Metadata = { title: "New interview prep" };

export default async function NewClientInterviewPrepPage({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const { client, access, blockedReason } = await requireClientPage(slug, id);
  const [resume, credits] = await Promise.all([getClientResume(client.id), getOrgCredits(access.org)]);
  const reason = blockedReason ?? (resume ? null : "no_resume");

  return (
    <div className="max-w-3xl mx-auto space-y-8">
      <ClientToolHeader
        slug={slug}
        client={client}
        clientName={clientDisplayName(client)}
        title="New interview prep"
        subtitle="Practice questions for a specific job, based on the client's resume."
      />
      {reason ? (
        <ToolUnavailable slug={slug} clientId={client.id} reason={reason} />
      ) : (
        <ClientInterviewPrepForm
          clientId={client.id}
          slug={slug}
          firstName={client.first_name}
          defaultJobTitle={client.target_role}
          cost={CREDIT_COSTS.interview_prep}
          balance={credits.balance}
        />
      )}
    </div>
  );
}
