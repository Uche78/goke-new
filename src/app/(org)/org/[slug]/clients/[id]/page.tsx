import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { format, formatDistanceToNow } from "date-fns";
import { ArrowLeft, Download, FileText, Map as MapIcon, MessageSquare, TrendingUp, type LucideIcon } from "lucide-react";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireOrgAccess } from "@/lib/org/access";
import { clientDisplayName, getAdminsWithLoad, getClientAccess, getClientResume } from "@/lib/org/clients";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ClientActions, ClientResumeUpload } from "@/components/org/client-actions";

export const metadata: Metadata = { title: "Client" };

export default async function ClientDetailPage({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const access = await requireOrgAccess(slug);
  const ca = await getClientAccess(id, access.userId);
  if (!ca || ca.client.organization_id !== access.org.id) notFound();

  const { client, isManager, writable } = ca;
  const db = createAdminClient();
  const countFor = (table: string) =>
    db.from(table).select("id", { count: "exact", head: true }).eq("client_id", client.id);

  const [resume, admins, analyses, plans, optimizations, preps] = await Promise.all([
    getClientResume(client.id),
    isManager ? getAdminsWithLoad(access.org.id) : Promise.resolve(undefined),
    countFor("career_analyses"),
    countFor("career_plans"),
    countFor("resume_optimizations"),
    countFor("interview_preps"),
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

  const tools: { icon: LucideIcon; label: string; count: number }[] = [
    { icon: TrendingUp, label: "Career analyses", count: analyses.count ?? 0 },
    { icon: MapIcon, label: "Career plans", count: plans.count ?? 0 },
    { icon: FileText, label: "Optimized resumes", count: optimizations.count ?? 0 },
    { icon: MessageSquare, label: "Interview preps", count: preps.count ?? 0 },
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

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Results</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {tools.map(({ icon: Icon, label, count }) => (
              <div key={label} className="rounded-lg border border-border p-4">
                <Icon size={20} strokeWidth={1.5} className="text-accent mb-2" />
                <p className="text-2xl font-semibold">{count}</p>
                <p className="text-sm text-muted-foreground">{label}</p>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
