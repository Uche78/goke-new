import type { Metadata } from "next";
import Link from "next/link";
import { format, formatDistanceToNow } from "date-fns";
import { ArrowLeft, Download } from "lucide-react";
import { createAdminClient } from "@/lib/supabase/admin";
import { clientDisplayName, getAdminsWithLoad, getClientResume, requireClientPage } from "@/lib/org/clients";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ClientActions, ClientResumeUpload } from "@/components/org/client-actions";
import { ClientToolsPanel } from "@/components/org/client-tools-panel";

export const metadata: Metadata = { title: "Client" };

type ToolRow<K extends string> = { id: string; created_at: string } & Record<K, string | null>;

export default async function ClientDetailPage({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const { client, access, isManager, writable, blockedReason } = await requireClientPage(slug, id);
  const db = createAdminClient();
  const byClient = (table: string, columns: string) =>
    db.from(table).select(columns).eq("client_id", client.id).order("created_at", { ascending: false }).limit(50);

  const [resume, admins, analyses, plans, preps, optimizations] = await Promise.all([
    getClientResume(client.id),
    isManager ? getAdminsWithLoad(access.org.id) : Promise.resolve(undefined),
    byClient("career_analyses", "id, stage, country, created_at"),
    byClient("career_plans", "id, analysis_id"),
    byClient("interview_preps", "id, job_title, company, created_at"),
    byClient("resume_optimizations", "id, job_title, created_at"),
  ]);

  const name = clientDisplayName(client);
  const assignedAdmin = admins?.find((a) => a.userId === client.assigned_admin_id);

  const details: [string, string | null][] = [
    ["Email", client.email],
    ["Phone", client.phone],
    ["Country of origin", client.country_of_origin],
    ["Current location", client.current_location],
    ["Target role", client.target_role],
  ];

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <Link
        href={`/org/${slug}/clients${client.status === "archived" ? "?status=archived" : ""}`}
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft size={14} />
        Clients
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-2xl font-bold">{name}</h1>
            {client.status === "archived" && <Badge variant="secondary">Archived</Badge>}
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            {isManager && <>Assigned to {assignedAdmin?.name ?? "an admin who has left"} · </>}
            Added {formatDistanceToNow(new Date(client.created_at), { addSuffix: true })}
            {client.source === "intake" && " via intake form"}
            {client.source === "import" && " by CSV import"}
            {client.archived_at && <> · archived {format(new Date(client.archived_at), "MMM d, yyyy")}</>}
          </p>
        </div>
        {writable && (
          <ClientActions
            clientId={client.id}
            clientName={name}
            slug={slug}
            status={client.status}
            assignedAdminId={client.assigned_admin_id}
            admins={admins}
            clientLimit={access.org.clients_per_admin_limit}
          />
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Profile</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
              {details.map(([label, value]) => (
                <div key={label} className="contents">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className={value ? "" : "text-muted-foreground/60"}>{value || "Not provided"}</dd>
                </div>
              ))}
            </dl>
            {client.notes && (
              <div className="rounded-lg bg-muted/40 p-3 text-sm">
                <p className="text-xs font-medium text-muted-foreground mb-1">Notes</p>
                <p className="whitespace-pre-wrap">{client.notes}</p>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-base">Resume</CardTitle>
            {resume && (
              <a
                href={`/api/org/clients/${client.id}/resume`}
                className="inline-flex items-center gap-1.5 text-sm text-accent hover:underline"
              >
                <Download size={14} />
                Download
              </a>
            )}
          </CardHeader>
          <CardContent>
            {writable ? (
              <ClientResumeUpload
                clientId={client.id}
                existingFileName={resume?.file_name ?? null}
                existingUploadedAt={resume?.uploaded_at ?? null}
              />
            ) : resume ? (
              <p className="text-sm">{resume.file_name}</p>
            ) : (
              <p className="text-sm text-muted-foreground">No resume on file.</p>
            )}
          </CardContent>
        </Card>
      </div>

      <ClientToolsPanel
        slug={slug}
        clientId={client.id}
        blockedReason={blockedReason ?? (resume ? null : "no_resume")}
        analyses={(analyses.data ?? []) as unknown as ToolRow<"stage" | "country">[]}
        planAnalysisIds={((plans.data ?? []) as unknown as { analysis_id: string }[]).map((p) => p.analysis_id)}
        preps={(preps.data ?? []) as unknown as ToolRow<"job_title" | "company">[]}
        optimizations={(optimizations.data ?? []) as unknown as ToolRow<"job_title">[]}
      />
    </div>
  );
}
